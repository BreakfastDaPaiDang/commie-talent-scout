"""Text-only outbound transport with rate limiting and risk circuit breaking.

No credentials, chats, target IDs, or message previews are written to disk.
"""
import contextlib
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import random
import re
import secrets
import tempfile
import threading
import time
import psutil

MIN_SEND_INTERVAL = 3.0
SEND_JITTER = 1.5
TARGET_PER_MINUTE = 4
GLOBAL_PER_MINUTE = 5
GLOBAL_PER_10MIN = 15
GLOBAL_PER_HOUR = 40
GLOBAL_PER_DAY = 120
DISTINCT_TARGETS_10MIN = 6
DISTINCT_TARGETS_HOUR = 15
DEDUPE_SECONDS = 120
UNKNOWN_TARGET_COOLDOWN = 180
MUTED_TARGET_COOLDOWN = 180
FAIL_WINDOW_SECONDS = 600
FAIL_STREAK_LIMIT = 2
FAIL_CIRCUIT_SECONDS = 600
FAIL_1200_CIRCUIT_SECONDS = 900
RISK_CIRCUIT_SECONDS = 1800
INFLIGHT_TTL = 90
MAX_COOLDOWN_SECONDS = 7200

_HEX16_RE = re.compile(r"^[0-9a-f]{16}$")
_HEX24_RE = re.compile(r"^[0-9a-f]{24}$")
_HEX32_RE = re.compile(r"^[0-9a-f]{32}$")
_READ_REASONS = {"", "risk", "error_streak"}
_SEND_REASONS = {"", "risk", "read_risk", "send_1200", "timeout", "error"}
_TARGET_REASONS = {"unknown", "muted", "risk"}

_ACCOUNT_RISK_CN = (
    "风控", "冻结", "封禁", "封号", "被踢下线", "强制下线", "验证码",
    "安全风险", "安全限制", "安全检测", "安全提醒", "账号异常", "帐号异常",
    "账号受限", "帐号受限", "账号限制", "帐号限制", "功能受限",
)
_SOFT_RISK_CN = (
    "频控", "操作频繁", "发送频繁", "请求频繁", "过于频繁", "频率过高",
    "频率限制", "发言受限", "发送受限",
)
_MUTE_CN = ("禁言", "全员禁言")
_ACCOUNT_RISK_RE = re.compile(
    r"\b(risk|ban|banned|freeze|frozen|kicked out|force offline|captcha|security verif\w*)\b"
)
_SOFT_RISK_RE = re.compile(
    r"\b(rate[- ]?limit(?:ed|ing)?|too fast|too many requests?|spam|account restrict\w*)\b"
)
_MUTE_RE = re.compile(r"\b(mute|muted|shutup|shut up)\b")


class SendError(Exception):
    pass


class SendFailure(SendError):
    """Structured outbound failure for circuit breaking without leaking raw text."""
    def __init__(self, message, *, kind="error", retcode=None):
        super().__init__(message)
        self.kind = kind
        self.retcode = retcode


def _format_wait(seconds):
    sec = max(1, int(math.ceil(seconds)))
    if sec < 60:
        return f"{sec} 秒"
    return f"{math.ceil(sec / 60)} 分钟"


def _classify_failure(retcode, *texts):
    detail = " ".join(str(t) for t in texts if t).lower()
    if any(k in detail for k in _ACCOUNT_RISK_CN) or _ACCOUNT_RISK_RE.search(detail):
        return "risk"
    if any(k in detail for k in _MUTE_CN) or _MUTE_RE.search(detail):
        return "muted"
    if any(k in detail for k in _SOFT_RISK_CN) or _SOFT_RISK_RE.search(detail):
        return "risk"
    if retcode == 1200:
        return "send_1200"
    return "error"


def _is_reparse(path):
    try:
        for anc in (path, *path.parents):
            if len(anc.parts) <= 1:
                continue
            if anc.is_symlink():
                return True
            is_junc = getattr(anc, "is_junction", None)
            if callable(is_junc) and is_junc():
                return True
    except OSError:
        return True
    return False


def _empty_state():
    return {
        "v": 1,
        "salt": secrets.token_hex(16),
        "reads": [],
        "read_fail_times": [],
        "read_circuit_until": 0.0,
        "read_circuit_reason": "",
        "read_inflight": {},
        "sends": [],
        "send_fail_times": [],
        "send_circuit_until": 0.0,
        "send_circuit_reason": "",
        "send_inflight": {},
        "target_cooldowns": {},
        "recent_digests": {},
    }


def _safe_float(val):
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return None
    try:
        f = float(val)
    except OverflowError:
        return None
    return f if math.isfinite(f) else None


def _clamp_until(val, now, limit=MAX_COOLDOWN_SECONDS):
    ts = _safe_float(val)
    if ts is None or ts <= now:
        return 0.0
    return min(ts, now + limit)


def _prune_state(raw, now):
    data = _empty_state()
    if not isinstance(raw, dict):
        return data

    salt = raw.get("salt")
    if isinstance(salt, str) and _HEX32_RE.fullmatch(salt):
        data["salt"] = salt

    reads = []
    if isinstance(raw.get("reads"), list):
        for item in raw["reads"][-500:]:
            ts = _safe_float(item)
            if ts is not None and now - 3600 <= ts <= now + 5:
                reads.append(ts)
    data["reads"] = reads

    read_fails = []
    if isinstance(raw.get("read_fail_times"), list):
        for item in raw["read_fail_times"][-50:]:
            ts = _safe_float(item)
            if ts is not None and now - FAIL_WINDOW_SECONDS <= ts <= now + 5:
                read_fails.append(ts)
    data["read_fail_times"] = read_fails

    data["read_circuit_until"] = _clamp_until(raw.get("read_circuit_until"), now)
    r_reason = raw.get("read_circuit_reason")
    if data["read_circuit_until"] > 0.0 and isinstance(r_reason, str) and r_reason in _READ_REASONS:
        data["read_circuit_reason"] = r_reason

    read_inflight = {}
    if isinstance(raw.get("read_inflight"), dict):
        for k, val in list(raw["read_inflight"].items())[:50]:
            if isinstance(k, str) and _HEX16_RE.fullmatch(k) and isinstance(val, (list, tuple)) and len(val) == 2:
                ts = _safe_float(val[0])
                exp = _clamp_until(val[1], now, INFLIGHT_TTL + 15)
                if ts is not None and now - 120 <= ts <= now + 5 and exp > now:
                    read_inflight[k] = [ts, exp]
    data["read_inflight"] = read_inflight

    sends = []
    if isinstance(raw.get("sends"), list):
        for item in raw["sends"][-500:]:
            if isinstance(item, (list, tuple)) and len(item) == 2:
                ts = _safe_float(item[0])
                if ts is not None and isinstance(item[1], str) and _HEX16_RE.fullmatch(item[1]):
                    if now - 86400 <= ts <= now + 5:
                        sends.append([ts, item[1]])
    data["sends"] = sends

    send_fails = []
    if isinstance(raw.get("send_fail_times"), list):
        for item in raw["send_fail_times"][-50:]:
            ts = _safe_float(item)
            if ts is not None and now - FAIL_WINDOW_SECONDS <= ts <= now + 5:
                send_fails.append(ts)
    data["send_fail_times"] = send_fails

    data["send_circuit_until"] = _clamp_until(raw.get("send_circuit_until"), now)
    s_reason = raw.get("send_circuit_reason")
    if data["send_circuit_until"] > 0.0 and isinstance(s_reason, str) and s_reason in _SEND_REASONS:
        data["send_circuit_reason"] = s_reason

    send_inflight = {}
    if isinstance(raw.get("send_inflight"), dict):
        for k, val in list(raw["send_inflight"].items())[:50]:
            if (isinstance(k, str) and _HEX16_RE.fullmatch(k)
                    and isinstance(val, (list, tuple)) and len(val) == 4):
                ts = _safe_float(val[0])
                exp = _clamp_until(val[1], now, INFLIGHT_TTL + 15)
                if (ts is not None and now - 120 <= ts <= now + 5 and exp > now
                        and isinstance(val[2], str) and _HEX16_RE.fullmatch(val[2])
                        and isinstance(val[3], str) and _HEX24_RE.fullmatch(val[3])):
                    send_inflight[k] = [ts, exp, val[2], val[3]]
    data["send_inflight"] = send_inflight

    cooldowns = {}
    if isinstance(raw.get("target_cooldowns"), dict):
        for k, val in list(raw["target_cooldowns"].items())[:200]:
            if (isinstance(k, str) and _HEX16_RE.fullmatch(k)
                    and isinstance(val, (list, tuple)) and len(val) == 2
                    and isinstance(val[1], str) and val[1] in _TARGET_REASONS):
                until = _clamp_until(val[0], now)
                if until > now:
                    cooldowns[k] = [until, val[1]]
    data["target_cooldowns"] = cooldowns

    digests = {}
    if isinstance(raw.get("recent_digests"), dict):
        for k, val in list(raw["recent_digests"].items())[:200]:
            if isinstance(k, str) and _HEX24_RE.fullmatch(k):
                until = _clamp_until(val, now)
                if until > now:
                    digests[k] = until
    data["recent_digests"] = digests
    return data


def _merge_strict(disk_data, mem_data, now):
    """Merge disk and dirty memory state conservatively so limits/circuits never weaken."""
    a = _prune_state(disk_data, now)
    b = _prune_state(mem_data, now)
    merged = _empty_state()
    merged["salt"] = b["salt"]
    merged["reads"] = sorted({*a["reads"], *b["reads"]})[-500:]
    merged["read_fail_times"] = sorted({*a["read_fail_times"], *b["read_fail_times"]})[-50:]
    if b["read_circuit_until"] >= a["read_circuit_until"]:
        merged["read_circuit_until"] = b["read_circuit_until"]
        merged["read_circuit_reason"] = b["read_circuit_reason"]
    else:
        merged["read_circuit_until"] = a["read_circuit_until"]
        merged["read_circuit_reason"] = a["read_circuit_reason"]
    merged["read_inflight"] = {**a["read_inflight"], **b["read_inflight"]}

    send_set = {(ts, t) for ts, t in a["sends"]} | {(ts, t) for ts, t in b["sends"]}
    merged["sends"] = [[ts, t] for ts, t in sorted(send_set)][-500:]
    merged["send_fail_times"] = sorted({*a["send_fail_times"], *b["send_fail_times"]})[-50:]
    if b["send_circuit_until"] >= a["send_circuit_until"]:
        merged["send_circuit_until"] = b["send_circuit_until"]
        merged["send_circuit_reason"] = b["send_circuit_reason"]
    else:
        merged["send_circuit_until"] = a["send_circuit_until"]
        merged["send_circuit_reason"] = a["send_circuit_reason"]
    merged["send_inflight"] = {**a["send_inflight"], **b["send_inflight"]}

    cooldowns = dict(a["target_cooldowns"])
    for k, val in b["target_cooldowns"].items():
        if k not in cooldowns or val[0] > cooldowns[k][0]:
            cooldowns[k] = val
    merged["target_cooldowns"] = cooldowns

    digests = dict(a["recent_digests"])
    for k, until in b["recent_digests"].items():
        if until > digests.get(k, 0.0):
            digests[k] = until
    merged["recent_digests"] = digests
    return _prune_state(merged, now)


class GuardStore:
    """Thread-safe and optional cross-process store with salted hashes only."""
    def __init__(self, path=None):
        self.path = Path(path) if path is not None else None
        self._lock = threading.Lock()
        self._mem = _empty_state()
        self._dirty = False

    def _inspect_path(self):
        if self.path is None or not self.path.is_absolute():
            return "mem", None
        try:
            parent = self.path.parent
            if _is_reparse(parent) or _is_reparse(self.path):
                return "unsafe", None
            lock_path = self.path.with_name(self.path.name + ".lock")
            if _is_reparse(lock_path):
                return "unsafe", None
            if not parent.is_dir():
                return "unavailable", None
        except OSError:
            return "unsafe", None
        return "disk", self.path

    @contextlib.contextmanager
    def _file_lock(self, disk_path):
        lock_path = disk_path.with_name(disk_path.name + ".lock")
        if _is_reparse(disk_path.parent) or _is_reparse(lock_path) or _is_reparse(disk_path):
            raise OSError("Unsafe guard path")
        f = lock_path.open("a+b")
        locked = False
        try:
            f.seek(0, os.SEEK_END)
            if f.tell() == 0:
                f.write(b"0")
                f.flush()
            for _ in range(25):
                try:
                    f.seek(0)
                    if os.name == "nt":
                        import msvcrt
                        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl
                        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    locked = True
                    break
                except OSError:
                    time.sleep(0.02)
            if not locked:
                raise OSError("Guard lock busy")
            if _is_reparse(disk_path.parent) or _is_reparse(disk_path):
                raise OSError("Unsafe guard path")
            yield
        finally:
            if locked:
                with contextlib.suppress(OSError):
                    f.seek(0)
                    if os.name == "nt":
                        import msvcrt
                        msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        import fcntl
                        fcntl.flock(f, fcntl.LOCK_UN)
            f.close()

    def _load_unlocked(self, disk_path, now, *, strict=False):
        if disk_path is None or not disk_path.exists():
            return _prune_state(self._mem, now), True
        try:
            raw = json.loads(disk_path.read_text("utf-8"))
        except (OSError, ValueError):
            if strict:
                raise OSError("Guard state unreadable or corrupt") from None
            self._dirty = True
            return _prune_state(self._mem, now), False
        if not isinstance(raw, dict):
            if strict:
                raise OSError("Guard state invalid structure")
            self._dirty = True
            return _prune_state(self._mem, now), False
        disk_data = _prune_state(raw, now)
        if self._dirty:
            return _merge_strict(disk_data, self._mem, now), True
        return disk_data, True

    def _save_unlocked(self, disk_path, data, *, commit_mem_on_fail=True):
        if disk_path is None:
            self._mem = data
            return True
        tmp = None
        try:
            with tempfile.NamedTemporaryFile(
                dir=disk_path.parent, prefix=".qq-guard-", delete=False
            ) as f:
                tmp = f.name
                f.write(json.dumps(data, separators=(",", ":")).encode("utf-8"))
                f.flush()
                os.fsync(f.fileno())
            for attempt in range(10):
                try:
                    os.replace(tmp, disk_path)
                    tmp = None
                    self._mem = data
                    self._dirty = False
                    return True
                except PermissionError:
                    if attempt == 9:
                        raise
                    time.sleep(0.05)
        except OSError:
            if commit_mem_on_fail:
                self._mem = data
                self._dirty = True
            return False
        finally:
            if tmp:
                with contextlib.suppress(OSError):
                    os.unlink(tmp)

    def read(self, now, *, strict=False, error_cls=SendError, fail_on_unavailable=True):
        with self._lock:
            mode, disk = self._inspect_path()
            if mode == "disk":
                try:
                    with self._file_lock(disk):
                        data, _ = self._load_unlocked(disk, now, strict=strict)
                        self._mem = data
                        return data
                except OSError:
                    if strict:
                        raise error_cls("本机保护状态暂时被占用或损坏，本次操作未执行，请稍后再试。") from None
            elif strict and (mode == "unsafe" or (fail_on_unavailable and mode == "unavailable")):
                raise error_cls("本机保护状态目录不可用或路径异常，本次操作未执行。")
            self._mem = _prune_state(self._mem, now)
            return self._mem

    def update(self, now, fn, *, strict=False, error_cls=SendError, fail_on_unavailable=True):
        with self._lock:
            mode, disk = self._inspect_path()
            if mode == "disk":
                try:
                    with self._file_lock(disk):
                        data, disk_readable = self._load_unlocked(disk, now, strict=strict)
                        result = fn(data)
                        pruned = _prune_state(data, now)
                        if not disk_readable:
                            # Never overwrite an unreadable or corrupt on-disk guard file from fallback memory.
                            self._mem = pruned
                            self._dirty = True
                            return result
                        saved = self._save_unlocked(disk, pruned, commit_mem_on_fail=not strict)
                        if strict and not saved:
                            raise error_cls("本机保护状态写入失败，为防超频或重复操作已中止本次执行。")
                        return result
                except error_cls:
                    raise
                except OSError:
                    if strict:
                        raise error_cls("本机保护状态正被占用、损坏或路径异常，本次操作未执行，请稍后再试。") from None
                    self._dirty = True
            elif strict and (mode == "unsafe" or (fail_on_unavailable and mode == "unavailable")):
                raise error_cls("本机保护状态目录不可用或路径异常，本次操作未执行。")
            data = _prune_state(self._mem, now)
            result = fn(data)
            self._mem = _prune_state(data, now)
            if mode != "mem":
                self._dirty = True
            return result


class SendGuard:
    """Rate limiter, duplicate suppressor, and risk circuit breaker for sending."""
    def __init__(self, state_path=None, *, store=None, clock=None, sleep_fn=None, rand_fn=None):
        self.store = store if store is not None else GuardStore(state_path)
        self.clock = clock or time.time
        self.sleep = sleep_fn or time.sleep
        self.rand = rand_fn or random.random

    @staticmethod
    def _target_id(salt, kind, number):
        raw = f"{salt}:target:{kind}:{number}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:16]

    @staticmethod
    def _digest_id(salt, kind, number, text):
        normalized = " ".join(text.split())
        raw = f"{salt}:msg:{kind}:{number}:{normalized}".encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:24]

    @staticmethod
    def _effective_sends(data):
        items = list(data["sends"])
        for val in data["send_inflight"].values():
            items.append([val[0], val[2]])
        return items

    def _check_global_limits(self, data, now):
        until = data["send_circuit_until"]
        if until > now:
            wait = until - now
            raise SendError(
                f"发送保护熔断中，约 {_format_wait(wait)}后自动恢复，请勿重试，建议先核对账号状态。"
            )
        sends = self._effective_sends(data)
        last_1m = [ts for ts, _ in sends if now - ts < 60]
        if len(last_1m) >= GLOBAL_PER_MINUTE:
            wait = 60 - (now - min(last_1m))
            raise SendError(
                f"触发发送频率保护（每分钟最多 {GLOBAL_PER_MINUTE} 条），请约 {_format_wait(wait)}后再试。"
            )
        sends_10m = [ts for ts, _ in sends if now - ts < 600]
        if len(sends_10m) >= GLOBAL_PER_10MIN:
            wait = 600 - (now - min(sends_10m))
            raise SendError(
                f"触发发送频率保护（10 分钟最多 {GLOBAL_PER_10MIN} 条），请约 {_format_wait(wait)}后再试。"
            )
        sends_1h = [ts for ts, _ in sends if now - ts < 3600]
        if len(sends_1h) >= GLOBAL_PER_HOUR:
            wait = 3600 - (now - min(sends_1h))
            raise SendError(
                f"触发发送频率保护（每小时最多 {GLOBAL_PER_HOUR} 条），请约 {_format_wait(wait)}后再试。"
            )
        if len(sends) >= GLOBAL_PER_DAY:
            wait = 86400 - (now - min(ts for ts, _ in sends))
            raise SendError(
                f"已达到 24 小时发送保护上限（{GLOBAL_PER_DAY} 条），请约 {_format_wait(wait)}后再试。"
            )

    def sample_gap(self):
        return MIN_SEND_INTERVAL + max(0.0, min(1.0, float(self.rand()))) * SEND_JITTER

    def _check_limits(self, data, now, kind, number, text, *, include_pacing, target_gap=None):
        self._check_global_limits(data, now)

        target_hash = self._target_id(data["salt"], kind, number)
        cooldown = data["target_cooldowns"].get(target_hash)
        if cooldown and cooldown[0] > now:
            wait = cooldown[0] - now
            if cooldown[1] == "muted":
                raise SendError(
                    f"目标群聊近期疑似处于禁言状态，已暂停向该群发送约 {_format_wait(wait)}。"
                )
            raise SendError(
                f"该目标上一条发送回执不明或失败，请先核对聊天记录，约 {_format_wait(wait)}后再尝试发送。"
            )

        digest = self._digest_id(data["salt"], kind, number, text)
        for val in data["send_inflight"].values():
            if val[3] == digest:
                raise SendError("同一目标的相同内容正在发送中，已阻止并发重复发送。")
        dedupe_until = data["recent_digests"].get(digest, 0.0)
        if dedupe_until > now:
            wait = dedupe_until - now
            raise SendError(
                f"2 分钟内已向同一目标发送过相同内容，已阻止重复发送（约 {_format_wait(wait)}后解除）。"
            )

        sends = self._effective_sends(data)
        target_1m = [ts for ts, t in sends if t == target_hash and now - ts < 60]
        if len(target_1m) >= TARGET_PER_MINUTE:
            wait = 60 - (now - min(target_1m))
            raise SendError(
                f"对同一目标发送过于频繁（每分钟最多 {TARGET_PER_MINUTE} 条），请约 {_format_wait(wait)}后再试。"
            )

        sends_10m = [(ts, t) for ts, t in sends if now - ts < 600]
        targets_10m = {}
        for ts, t in sends_10m:
            targets_10m[t] = max(ts, targets_10m.get(t, 0.0))
        if target_hash not in targets_10m and len(targets_10m) >= DISTINCT_TARGETS_10MIN:
            wait = 600 - (now - min(targets_10m.values()))
            raise SendError(
                f"短时间向过多不同好友或群发送容易触发风控（10 分钟最多 {DISTINCT_TARGETS_10MIN} 个目标），"
                f"请约 {_format_wait(wait)}后再试。"
            )

        sends_1h = [(ts, t) for ts, t in sends if now - ts < 3600]
        targets_1h = {}
        for ts, t in sends_1h:
            targets_1h[t] = max(ts, targets_1h.get(t, 0.0))
        if target_hash not in targets_1h and len(targets_1h) >= DISTINCT_TARGETS_HOUR:
            wait = 3600 - (now - min(targets_1h.values()))
            raise SendError(
                f"1 小时内已向 {DISTINCT_TARGETS_HOUR} 个不同目标发送，已暂停新增目标，请约 {_format_wait(wait)}后再试。"
            )

        if include_pacing and sends:
            last_ts = max(ts for ts, _ in sends)
            gap = self.sample_gap() if target_gap is None else target_gap
            remaining = (last_ts + gap) - now
            if remaining > 0:
                return min(remaining, MIN_SEND_INTERVAL + SEND_JITTER)
        return 0.0

    def check_global_ready(self):
        now = self.clock()
        data = self.store.read(now, strict=True)
        self._check_global_limits(data, now)

    def check_preview(self, kind, number, text):
        now = self.clock()
        data = self.store.read(now, strict=True)
        self._check_limits(data, now, kind, number, text, include_pacing=False)

    def reserve_send(self, kind, number, text, *, target_gap=None):
        now = self.clock()

        def mutate(data):
            wait = self._check_limits(
                data, now, kind, number, text, include_pacing=True, target_gap=target_gap
            )
            if wait > 0:
                return "wait", wait
            token = secrets.token_hex(8)
            target_hash = self._target_id(data["salt"], kind, number)
            digest = self._digest_id(data["salt"], kind, number, text)
            data["send_inflight"][token] = [now, now + INFLIGHT_TTL, target_hash, digest]
            return "ok", token

        return self.store.update(now, mutate, strict=True)

    def assert_send_still_allowed(self, token):
        now = self.clock()
        data = self.store.read(now, strict=True)
        until = data["send_circuit_until"]
        if until > now:
            raise SendError(
                f"发送保护熔断中，约 {_format_wait(until - now)}后自动恢复，请勿重试，建议先核对账号状态。"
            )
        if token and token not in data["send_inflight"]:
            raise SendError("发送预占已过期，为防并发冲突已中止本次发送。")

    def release_send(self, token):
        if not token:
            return
        now = self.clock()
        self.store.update(now, lambda data: data["send_inflight"].pop(token, None), strict=False)

    def finalize_success(self, token, kind, number, text, *, started_at=None):
        now = self.clock()

        def mutate(data):
            entry = data["send_inflight"].pop(token, None) if token else None
            # If the inflight entry already expired, use caller's started_at or 0.0 so newer failures are never wiped.
            cutoff = entry[0] if entry else (started_at if started_at is not None else 0.0)
            target_hash = self._target_id(data["salt"], kind, number)
            digest = self._digest_id(data["salt"], kind, number, text)
            data["sends"].append([now, target_hash])
            data["send_fail_times"] = [ts for ts in data["send_fail_times"] if ts > cutoff]
            data["recent_digests"][digest] = now + DEDUPE_SECONDS

        self.store.update(now, mutate, strict=False)

    def finalize_failure(self, token, kind, number, text, failure_kind):
        now = self.clock()

        def mutate(data):
            if token:
                data["send_inflight"].pop(token, None)
            target_hash = self._target_id(data["salt"], kind, number)
            # Every outbound send attempt consumes rate-limit budget (including muted/1200/errors).
            data["sends"].append([now, target_hash])

            if failure_kind == "muted":
                data["target_cooldowns"][target_hash] = [now + MUTED_TARGET_COOLDOWN, "muted"]
                return MUTED_TARGET_COOLDOWN, 0

            if failure_kind == "risk":
                data["send_fail_times"] = []
                data["target_cooldowns"][target_hash] = [now + UNKNOWN_TARGET_COOLDOWN, "risk"]
                until = max(data["send_circuit_until"], now + RISK_CIRCUIT_SECONDS)
                data["send_circuit_until"] = until
                data["send_circuit_reason"] = "risk"
                return UNKNOWN_TARGET_COOLDOWN, int(math.ceil(until - now))

            data["target_cooldowns"][target_hash] = [now + UNKNOWN_TARGET_COOLDOWN, "unknown"]
            fails = [ts for ts in data["send_fail_times"] if now - ts < FAIL_WINDOW_SECONDS]
            fails.append(now)
            circuit = 0
            if len(fails) >= FAIL_STREAK_LIMIT:
                duration = (
                    FAIL_1200_CIRCUIT_SECONDS
                    if failure_kind == "send_1200"
                    else FAIL_CIRCUIT_SECONDS
                )
                until = max(data["send_circuit_until"], now + duration)
                data["send_circuit_until"] = until
                data["send_circuit_reason"] = failure_kind if failure_kind in _SEND_REASONS else "error"
                data["send_fail_times"] = []
                circuit = int(math.ceil(until - now))
            else:
                data["send_fail_times"] = fails
            return UNKNOWN_TARGET_COOLDOWN, circuit

        return self.store.update(now, mutate, strict=False)

    def finalize_global_risk(self, token=None):
        now = self.clock()

        def mutate(data):
            if token:
                data["send_inflight"].pop(token, None)
            data["send_fail_times"] = []
            until = max(data["send_circuit_until"], now + RISK_CIRCUIT_SECONDS)
            data["send_circuit_until"] = until
            data["send_circuit_reason"] = "risk"
            return int(math.ceil(until - now))

        return self.store.update(now, mutate, strict=False)

    def status(self):
        now = self.clock()
        data = self.store.read(now, strict=False)
        until = data["send_circuit_until"]
        cooldown = max(0, int(math.ceil(until - now))) if until > now else 0
        sends = data["sends"]
        return {
            "send_circuit_open": cooldown > 0,
            "send_cooldown_seconds": cooldown,
            "send_circuit_reason": (data["send_circuit_reason"] or None) if cooldown > 0 else None,
            "sends_last_hour": sum(1 for ts, _ in sends if now - ts <= 3600),
            "sends_last_24h": len(sends),
        }


class Outbox:
    def __init__(self, *, guard=None, state_path=None):
        self.pending = {}
        self.lock = threading.Lock()
        self.send_lock = threading.Lock()
        self.guard = guard if guard is not None else SendGuard(state_path)

    def preview(self, peer, text):
        if (not text.strip() or len(text) > 2000 or any(ord(c) < 32 and c not in "\n\t" for c in text)
                or any(c in text for c in "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")):
            raise SendError("请使用 1 至 2000 字的普通文本。")
        self.guard.check_preview(peer["kind"], peer["number"], text)
        key = secrets.token_urlsafe(24)
        now = time.monotonic()
        with self.lock:
            self.pending = {k:v for k,v in self.pending.items() if v[0] > now}
            if len(self.pending) >= 20:
                raise SendError("未使用的预览过多，请稍后再试。")
            self.pending[key] = (now + 300, peer.copy(), text)
        return {"sent": False, "preview_id": key, "valid_seconds": 300,
                "kind": peer["kind"], "number": peer["number"], "name": peer["name"], "text": text}

    def send(self, key, number, resolve, bridge):
        with self.lock:
            record = self.pending.pop(key, None)
        if not record or record[0] <= time.monotonic():
            raise SendError("预览已使用、过期或不存在，未发送。")
        deadline, peer, text = record
        if peer["number"] != number:
            raise SendError("收件人或登录账号与预览不符，未发送。")
        self.guard.check_global_ready()
        if resolve(peer["kind"], number) != peer:
            raise SendError("收件人或登录账号与预览不符，未发送。")
        if peer["kind"] == "group":
            action, params = "send_group_msg", {"group_id": number}
        elif peer["kind"] == "private":
            action, params = "send_private_msg", {"user_id": number}
        else:
            raise SendError("收件人类型错误，未发送。")
        params["message"] = [{"type":"text", "data":{"text": text}}]
        with self.send_lock:
            token = None
            started_at = None
            gap = self.guard.sample_gap()
            for _ in range(4):
                started_at = self.guard.clock()
                state, val = self.guard.reserve_send(peer["kind"], number, text, target_gap=gap)
                if state == "ok":
                    token = val
                    break
                self.guard.sleep(val)
            else:
                raise SendError("发送节奏繁忙，请稍后再试。")
            try:
                try:
                    with bridge as client:
                        if time.monotonic() >= deadline:
                            self.guard.release_send(token)
                            token = None
                            raise SendError("预览已过期，未发送。")
                        self.guard.assert_send_still_allowed(token)
                        try:
                            result = client.call(action, params)
                            mid = result.get("message_id")
                            if type(mid) not in (str, int) or not str(mid).lstrip("-").isdigit() or not int(mid):
                                raise SendFailure("未取得有效回执", kind="error")
                        except SendFailure as err:
                            target_cd, circuit_cd = self.guard.finalize_failure(
                                token, peer["kind"], number, text, err.kind
                            )
                            token = None
                            if err.kind == "muted":
                                return {
                                    "sent": False,
                                    "status": "blocked",
                                    "number": number,
                                    "cooldown_seconds": target_cd,
                                    "error": "目标群聊可能已开启禁言，本次未发送，请勿重复尝试。",
                                }
                            if err.kind == "risk":
                                return {
                                    "sent": None,
                                    "status": "unknown",
                                    "number": number,
                                    "circuit_open": True,
                                    "cooldown_seconds": circuit_cd,
                                    "error": f"疑似触发 QQ 风控或频控，已自动暂停发送约 {_format_wait(circuit_cd)}，请勿重试，建议在官方 QQ 核对账号状态。",
                                }
                            if circuit_cd > 0:
                                return {
                                    "sent": None,
                                    "status": "unknown",
                                    "number": number,
                                    "circuit_open": True,
                                    "cooldown_seconds": circuit_cd,
                                    "error": f"连续发送失败或回执不明，已自动暂停发送约 {_format_wait(circuit_cd)}，请先核对聊天记录与账号状态，不要自动重发。",
                                }
                            return {"sent": None, "status": "unknown", "number": number,
                                    "error": "未取得可靠回执，请先核对聊天记录，不要自动重发。"}
                        except (SendError, TypeError, ValueError, AttributeError):
                            _, circuit_cd = self.guard.finalize_failure(
                                token, peer["kind"], number, text, "error"
                            )
                            token = None
                            if circuit_cd > 0:
                                return {
                                    "sent": None,
                                    "status": "unknown",
                                    "number": number,
                                    "circuit_open": True,
                                    "cooldown_seconds": circuit_cd,
                                    "error": f"连续发送失败或回执不明，已自动暂停发送约 {_format_wait(circuit_cd)}，请先核对聊天记录与账号状态，不要自动重发。",
                                }
                            return {"sent": None, "status": "unknown", "number": number,
                                    "error": "未取得可靠回执，请先核对聊天记录，不要自动重发。"}
                except SendFailure as err:
                    if token is not None:
                        if err.kind == "risk":
                            cooldown = self.guard.finalize_global_risk(token)
                            token = None
                            raise SendError(
                                f"疑似触发 QQ 风控或频控，已自动暂停发送约 {_format_wait(cooldown)}，请勿重试。"
                            ) from None
                        self.guard.release_send(token)
                        token = None
                    raise
                self.guard.finalize_success(token, peer["kind"], number, text, started_at=started_at)
                token = None
            finally:
                if token is not None:
                    self.guard.release_send(token)
        return {"sent": True, "kind":peer["kind"], "number":number, "message_id":str(mid)}


class Bridge:
    """Only contact the existing local NapCat WebUI in the installed QQ process."""
    def __init__(self, owner, root):
        self.owner, self.root = owner, root
        self.credential = None

    @staticmethod
    def listener():
        expected = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tencent/QQNT/QQ.exe"
        try:
            listeners = [s for s in psutil.net_connections(kind="tcp")
                         if s.status == psutil.CONN_LISTEN and s.laddr.port == 6099]
            if any(s.laddr.ip not in ("127.0.0.1", "::1") for s in listeners):
                raise SendError("NapCat 6099 端口未限制为本机，请先限制监听地址并重启后再试。")
            if not any(s.laddr.ip == "127.0.0.1" for s in listeners):
                raise SendError("本机 127.0.0.1:6099 未就绪。")
            pids = {s.pid for s in listeners}
            if len(pids) == 1 and None not in pids:
                p = psutil.Process(pids.pop())
                if Path(p.exe()) == expected:
                    return p.pid, p.create_time()
        except (OSError, psutil.Error):
            pass
        raise SendError("本机 QQ 消息服务未就绪，未能核对进程。")

    def post(self, route, body):
        conn = http.client.HTTPConnection("127.0.0.1", 6099, timeout=15)
        try:
            conn.connect()
            if self.listener() != self.process:
                raise SendError("QQ 进程已变更。")
            headers = {"Content-Type":"application/json"}
            if self.credential:
                headers["Authorization"] = "Bearer " + self.credential
            conn.request("POST","/api/"+route,json.dumps(body),headers)
            res = conn.getresponse()
            if res.status == 429:
                raise SendFailure("本机 QQ 消息接口触发频率限制。", kind="risk", retcode=429)
            if res.status == 200:
                obj = json.loads(res.read(1024*1024))
                if obj.get("code") == 0:
                    return obj["data"]
                kind = _classify_failure(obj.get("code"), obj.get("message"), obj.get("msg"))
                if kind == "risk":
                    raise SendFailure("本机 QQ 消息接口返回风控或频控信号。", kind="risk", retcode=obj.get("code"))
        except SendError:
            raise
        except TimeoutError:
            raise SendFailure("本机 QQ 消息接口响应超时。", kind="timeout") from None
        except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError, AttributeError):
            pass
        finally:
            conn.close()
        raise SendError("本机 QQ 消息接口未返回有效结果。")

    def call(self, action, params):
        if action not in ("get_login_info","send_private_msg","send_group_msg"):
            raise SendError("不支持此操作。")
        result = self.post("Debug/call", {"action":action,"params":params})
        if not isinstance(result, dict) or result.get("status") != "ok" or result.get("retcode") != 0:
            if isinstance(result, dict):
                retcode = result.get("retcode")
                kind = _classify_failure(
                    retcode,
                    result.get("wording"),
                    result.get("message"),
                    result.get("msg"),
                )
                raise SendFailure("QQ 消息服务未确认操作。", kind=kind, retcode=retcode)
            raise SendFailure("QQ 消息服务未确认操作。", kind="error")
        if not isinstance(result.get("data"),dict):
            raise SendError("QQ 返回格式异常。")
        return result["data"]

    def __enter__(self):
        self.process = self.listener()
        try:
            cfg = json.loads((self.root / "config/webui.json").read_text(encoding="utf-8-sig"))
            if (cfg.get("host") != "127.0.0.1" or cfg.get("port") != 6099 or cfg.get("enable2FA")
                    or not cfg.get("token") or cfg.get("disableWebUI")):
                raise SendError("本机消息服务配置不适用，未发送。")
            digest = hashlib.sha256((cfg["token"] + ".napcat").encode()).hexdigest()
            self.credential = self.post("auth/login", {"hash":digest})["Credential"]
            if not self.credential or str(self.call("get_login_info",{}).get("user_id")) != self.owner:
                raise SendError("登录账号不匹配，未发送。")
            return self
        except SendError:
            self.close()
            raise
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            self.close()
            raise SendError("本机消息服务登录失败，未发送。") from None

    def close(self):
        if self.credential:
            try:
                self.post("auth/logout", {})
            except SendError:
                pass
            self.credential = None

    def __exit__(self, *args):
        self.close()
