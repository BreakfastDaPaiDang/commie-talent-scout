import asyncio
import json
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
root = Path(__file__).resolve().parents[1] / "public/qq-mcp/v1"
sys.dont_write_bytecode = True
sys.path.insert(0,str(root))
import qq_history as q
import qq_send as send

q.OWNER = "123457"



class Isolation(unittest.TestCase):
    def setUp(self):
        self.me = {"uid":"self", "uin":q.OWNER}
        self.f = {"uid":"p", "uin":"123456"}
        self.row = {"msgId":"111", "chatType":1, "msgTime":"1700000000", "senderUid":"p",
                    "senderUin":123456, "peerUid":"p", "peerUin":"123456",
                    "elements":[{"textElement":{"content":"a"}},
                                {"picElement":{"url":"ignore"}},
                                {"replyElement":{"content":"ignore"}},
                                {"textElement":{"content":"b"}}]}

    def parsed(self, **changes):
        return q.parse(self.row | changes, self.me, self.f, 1700000000000, 1700000001000)

    def test_text(self):
        self.assertEqual(self.parsed()["text"], "a[图片][引用]b")
        self.assertEqual(self.parsed(msgTime=1700000001000, senderUid="self",senderUin=q.OWNER)["sender"], "我")

    def test_skip(self):
        for bad in (dict(msgTime=1700000002), dict(chatType=2), dict(peerUid="else"),dict(peerUin=999),
                    dict(senderUin=111),dict(senderUid="else"),dict(msgId="")):
            self.assertIsNone(self.parsed(**bad))

    def test_offline(self):
        with patch.object(q,"check_listener",side_effect=q.Unavailable("offline")):
            self.assertFalse(q.qq_status()["online"])

    def test_wrong_login(self):
        with patch.object(q,"api",return_value={"mode":"plugin", "napcat":{"online":True,"selfInfo":self.f}}) as cmd:
            self.assertIn("error",q.qq_private_history("123456"))
            cmd.assert_called_once_with("system/info")

    def test_reject_unrestricted_qce(self):
        with patch.object(q,"check_listener",return_value=(123,1)),patch.object(q.http.client,"HTTPConnection") as conn:
            for cfg in ('{}','{"disableIpWhitelist":true,"allowedIPs":["127.0.0.1"]}',
                        '{"disableIpWhitelist":false,"allowedIPs":["0.0.0.0"]}'):
                with patch.object(Path,"read_text",return_value=cfg):
                    self.assertRaises(q.Unavailable,q.api,"system/info")
            conn.return_value.connect.assert_not_called()

    def test_bounds(self):
        with patch.object(q,"api",side_effect=AssertionError):
            for opts in ({"limit":201}, {"page":0}, {"page":2}, {"start_ms":1}):
                self.assertIn("error",q.qq_private_history("123456",**opts))
            self.assertIn("error",q.qq_private_history("123456&limit=99"))

    def test_pages(self):
        info={"mode":"plugin","napcat":{"online":True,"selfInfo":self.me}}
        rows={"messages":[self.row,self.row],"currentPage":1,"totalPages":2,"hasNext":False}
        with patch.object(q,"api",side_effect=[info,{"friends":[self.f]}, rows,info]):
            output=q.get_page("123456",1700000000000,1700000001000,1,2)
            self.assertEqual(len(output["messages"]),1)
            self.assertEqual(output["next_page"],2)


    def test_group(self):
        info={"mode":"plugin","napcat":{"online":True,"selfInfo":self.me}}
        groups={"groups":[{"groupCode":999888,"groupName":"测试群"}],"currentPage":1,"totalPages":1}
        row=self.row | dict(peerUid="999888",peerUin=999888,chatType=2,sendMemberName="群名片")
        rows={"messages":[row,row,self.row,row | dict(peerUid="111222",msgId="3"),
                          row | dict(peerUin=111222,msgId="4"),row | dict(senderUin=q.OWNER,msgId="5")],
              "currentPage":1,"totalPages":1}
        with patch.object(q,"api",side_effect=[info,groups,rows,info]) as mock:
            out=q.qq_group_history("测试群",1700000000000,1700000001000)
            self.assertEqual(out["group_number"],"999888")
            self.assertEqual(out["filtered_or_duplicate"],5)
            self.assertEqual(out["messages"][0]["sender"],"群名片")
            self.assertEqual(mock.call_args_list[2].args[1]["peer"],dict(chatType=2,peerUid="999888"))

    def test_group_ambiguous(self):
        groups={"groups":[{"groupCode":i,"groupName":"同名"} for i in [999888,999777]],
                "currentPage":1,"totalPages":1}
        with patch.object(q,"api",return_value=groups):
            self.assertRaises(q.Unavailable,q.group_contact,"同名")
            self.assertRaises(q.Unavailable,q.group_contact,"同")
            self.assertEqual(q.group_contact("999888")["number"],"999888")

    def test_wrong_owner_after_fetch(self):
        groups={"groups":[dict(groupCode=999888,groupName="测试")],"currentPage":1,"totalPages":1}
        with patch.object(q,"owner",side_effect=[self.me,self.f]),patch.object(q,"api",side_effect=[
                groups,{"messages":[],"currentPage":1,"totalPages":1}]):
            self.assertIn("error",q.qq_group_history("999888"))

    def test_group_bounds(self):
        with patch.object(q,"api",side_effect=AssertionError):
            for opts in ({"limit":201},{"page":2},{"start_ms":1},{"end_ms":-1}):
                self.assertIn("error",q.qq_group_history("999888",**opts))


class Sending(unittest.TestCase):
    def setUp(self):
        self.box=send.Outbox()
        self.peer=dict(kind="private",number="123456",owner="me",name="测试",uid="friend")
        self.bridge=MagicMock()
        self.call=self.bridge.__enter__.return_value.call
        self.call.return_value={"message_id":-123}

    def test_one_shot(self):
        for kind,field in [("private","user_id"),("group","group_id")]:
            peer=self.peer | dict(kind=kind)
            body="[CQ:at,qq=all] 纯文字"
            key=self.box.preview(peer,body)["preview_id"]
            args=(key,"123456",lambda *_:peer,self.bridge)
            self.assertTrue(self.box.send(*args)["sent"])
            self.call.assert_called_once_with("send_"+kind+"_msg",
                {field:"123456","message":[{"type":"text","data":{"text":body}}]})
            self.assertRaises(send.SendError,self.box.send,*args)
            self.call.reset_mock()

    def test_wrong_recipient_or_user(self):
        for number,change in [("123455",{}),("123456",dict(owner="another")),
                              ("123456",dict(uid="different")),("123456",dict(name="changed"))]:
            key=self.box.preview(self.peer,"文字")["preview_id"]
            self.assertRaises(send.SendError,self.box.send,key,number,lambda *_:self.peer | change,self.bridge)
        self.bridge.__enter__.assert_not_called()

    def test_invalid_or_expired(self):
        for body in [" ","a"*2001,"a\x00", "a\u202e"]:
            self.assertRaises(send.SendError,self.box.preview,self.peer,body)
        with patch("qq_send.time.monotonic",return_value=0):
            key=self.box.preview(self.peer,"文字")["preview_id"]
        with patch("qq_send.time.monotonic",return_value=301):
            self.assertRaises(send.SendError,self.box.send,key,"123456",lambda *_:self.peer,self.bridge)
        self.call.assert_not_called()

    def test_no_confirmation_process(self):
        with patch("subprocess.run",side_effect=AssertionError("unexpected dialog")):
            preview=self.box.preview(self.peer,"文字")
            self.assertFalse(preview["sent"])
            self.bridge.__enter__.assert_not_called()
            result=self.box.send(preview["preview_id"],"123456",lambda *_:self.peer,self.bridge)
            self.assertTrue(result["sent"])
            self.call.assert_called_once()

    def test_expired_while_connecting(self):
        with patch("qq_send.time.monotonic",side_effect=[0,299,300]):
            key=self.box.preview(self.peer,"文字")["preview_id"]
            self.assertRaises(send.SendError,self.box.send,key,"123456",lambda *_:self.peer,self.bridge)
        self.call.assert_not_called()

    def test_no_retry(self):
        key=self.box.preview(self.peer,"文字")["preview_id"]
        self.call.side_effect=send.SendError("timeout")
        args=(key,"123456",lambda *_:self.peer,self.bridge)
        self.assertEqual(self.box.send(*args)["status"],"unknown")
        self.assertRaises(send.SendError,self.box.send,*args)
        self.call.assert_called_once()

    def test_login_mismatch(self):
        bridge=send.Bridge("123456",Path("."))
        with patch.object(bridge,"listener",return_value=(1,2)),patch.object(Path,"read_text",
                return_value='{"host":"127.0.0.1","port":6099,"token":"mock"}'),patch.object(
                bridge,"post",side_effect=[{"Credential":"mock"},{"status":"ok","retcode":0,
                        "data":{"user_id":654321}},{}]) as post:
            self.assertRaises(send.SendError,bridge.__enter__)
            self.assertEqual([c.args[0] for c in post.call_args_list],["auth/login","Debug/call","auth/logout"])
            self.assertEqual(post.call_args_list[1].args[1]["action"],"get_login_info")

    def test_reject_open_listener(self):
        for ip in ("0.0.0.0","::"):
            listener=MagicMock(status=send.psutil.CONN_LISTEN)
            listener.laddr.port=6099
            listener.laddr.ip=ip
            with patch.object(send.psutil,"net_connections",return_value=[listener]):
                self.assertRaisesRegex(send.SendError,"未限制为本机",send.Bridge.listener)


class Modes(unittest.IsolatedAsyncioTestCase):
    async def test_read_only(self):
        for flags in ([],["--no-group"],["--no-group","--allow-send"],["--allow-send"]):
            p=StdioServerParameters(command=sys.executable,args=["-X","utf8",str(root/"qq_history.py"),"--owner",q.OWNER,"--root",str(root),"--security",str(root/"security.json"),*flags])
            async with stdio_client(p) as (r,w), ClientSession(r,w) as session:
                await session.initialize()
                tools=(await session.list_tools()).tools
                names={x.name for x in tools}
                self.assertIn("qq_private_history", names)
                self.assertEqual("qq_group_history" in names,"--no-group" not in flags)
                for name in ["qq_send_text","qq_preview_text"]:
                    self.assertEqual(name in names,"--allow-send" in flags)
                if "--allow-send" not in flags:
                    self.assertTrue(all(t.annotations.readOnlyHint for t in tools))

    def test_disabled_groups(self):
        with patch.object(q,"groups_enabled",False),patch.object(q,"api",side_effect=AssertionError):
            self.assertRaises(q.Unavailable,q.group_contact,"123456")


class Guardrails(unittest.TestCase):
    def setUp(self):
        self.now = [1_700_000_000.0]
        self.sleeps = []
        self.clock = lambda: self.now[0]
        self.sleep = lambda sec: (self.sleeps.append(sec), self.now.__setitem__(0, self.now[0] + sec))
        self.rand = lambda: 0.5
        self.peer = dict(kind="private", number="123456", owner="me", name="测试", uid="friend")
        self.bridge = MagicMock()
        self.call = self.bridge.__enter__.return_value.call
        self.call.return_value = {"message_id": 1001}

    def _make_outbox(self, state_path=None):
        guard = send.SendGuard(state_path, clock=self.clock, sleep_fn=self.sleep, rand_fn=self.rand)
        return send.Outbox(guard=guard)

    def _send_one(self, box, peer, text):
        key = box.preview(peer, text)["preview_id"]
        return box.send(key, peer["number"], lambda *_: peer, self.bridge)

    def test_send_pacing_and_dedupe(self):
        box = self._make_outbox()
        self.assertTrue(self._send_one(box, self.peer, "第一条消息")["sent"])
        self.assertEqual(self.sleeps, [])

        # Duplicate text (even with whitespace normalization) blocked within 120s
        self.assertRaisesRegex(send.SendError, "重复发送", box.preview, self.peer, "第一条消息  \n")

        # Next distinct message triggers smooth pacing instead of error
        self.assertTrue(self._send_one(box, self.peer, "第二条消息")["sent"])
        self.assertEqual(len(self.sleeps), 1)
        self.assertAlmostEqual(self.sleeps[0], send.MIN_SEND_INTERVAL + 0.5 * send.SEND_JITTER, places=4)

        # After 120s, sending the same text again is allowed
        self.now[0] += send.DEDUPE_SECONDS + 1
        self.assertTrue(self._send_one(box, self.peer, "第一条消息")["sent"])

    def test_send_target_global_and_distinct_limits(self):
        box = self._make_outbox()
        # Same target: max 4 per minute
        for i in range(send.TARGET_PER_MINUTE):
            self.assertTrue(self._send_one(box, self.peer, f"msg-{i}")["sent"])
        self.assertRaisesRegex(send.SendError, "同一目标发送过于频繁", box.preview, self.peer, "msg-over")

        # Global 1 minute limit (5th message to another target passes, 6th is blocked)
        other = self.peer | dict(number="222222", uid="u2")
        self.assertTrue(self._send_one(box, other, "other-1")["sent"])
        third = self.peer | dict(number="333333", uid="u3")
        self.assertRaisesRegex(send.SendError, "每分钟最多", box.preview, third, "other-2")

        # Advance 65s: minute window clears, test 10-minute distinct target limit (max 6 targets)
        self.now[0] += 65
        for idx in range(3, 7):
            p = self.peer | dict(number=f"{idx}00000", uid=f"u{idx}")
            self.assertTrue(self._send_one(box, p, f"hello-{idx}")["sent"])
        # Now 6 distinct targets sent within 10 minutes; 7th distinct target is blocked
        self.now[0] += 65
        seventh = self.peer | dict(number="700000", uid="u7")
        self.assertRaisesRegex(send.SendError, "过多不同好友或群", box.preview, seventh, "hello-7")
        # Existing target within those 6 is still allowed
        self.assertTrue(self._send_one(box, other, "follow-up")["sent"])

    def test_send_risk_circuit_breaker_and_recovery(self):
        box = self._make_outbox()
        self.call.side_effect = send.SendFailure("risk", kind="risk", retcode=1200)
        res = self._send_one(box, self.peer, "测试风险")
        self.assertEqual(res["status"], "unknown")
        self.assertTrue(res["circuit_open"])
        self.assertGreaterEqual(res["cooldown_seconds"], send.RISK_CIRCUIT_SECONDS)

        # New target is also blocked while global circuit is open
        other = self.peer | dict(number="999999", uid="u9")
        self.assertRaisesRegex(send.SendError, "熔断中", box.preview, other, "别发了")

        # Recovers automatically after cooldown
        self.now[0] += send.RISK_CIRCUIT_SECONDS + 1
        self.call.side_effect = None
        self.assertTrue(self._send_one(box, other, "恢复后发送")["sent"])

    def test_send_muted_only_blocks_that_group(self):
        box = self._make_outbox()
        group_peer = dict(kind="group", number="888888", owner="me", name="禁言群")
        self.call.side_effect = send.SendFailure("muted", kind="muted", retcode=1200)
        res = self._send_one(box, group_peer, "发群里")
        self.assertFalse(res["sent"])
        self.assertEqual(res["status"], "blocked")
        self.assertRaisesRegex(send.SendError, "禁言", box.preview, group_peer, "再试一次")

        # Private chat to a friend is NOT blocked by a muted group
        self.call.side_effect = None
        self.assertTrue(self._send_one(box, self.peer, "私聊不受影响")["sent"])

    def test_send_failure_streak_and_reset(self):
        box = self._make_outbox()
        # 1st 1200 failure locks target, does not trip global circuit yet
        self.call.side_effect = send.SendFailure("1200", kind="send_1200", retcode=1200)
        res1 = self._send_one(box, self.peer, "一次失败")
        self.assertEqual(res1["status"], "unknown")
        self.assertNotIn("circuit_open", res1)
        self.assertRaisesRegex(send.SendError, "回执不明或失败", box.preview, self.peer, "再发一次")

        # Success on another target resets failure streak
        other = self.peer | dict(number="222222", uid="u2")
        self.call.side_effect = None
        self.assertTrue(self._send_one(box, other, "正常发送")["sent"])

        # Two consecutive 1200 failures across targets trip 15-minute global circuit
        t3 = self.peer | dict(number="333333", uid="u3")
        t4 = self.peer | dict(number="444444", uid="u4")
        self.call.side_effect = send.SendFailure("1200", kind="send_1200", retcode=1200)
        res2 = self._send_one(box, t3, "失败A")
        self.assertNotIn("circuit_open", res2)
        res3 = self._send_one(box, t4, "失败B")
        self.assertTrue(res3["circuit_open"])
        self.assertGreaterEqual(res3["cooldown_seconds"], send.FAIL_1200_CIRCUIT_SECONDS)

    def test_bridge_failure_classification(self):
        bridge = send.Bridge("123457", Path("."))
        cases = [
            ({"status": "failed", "retcode": 1200, "wording": "该群已开启全员禁言，限制发言"}, "muted"),
            ({"status": "failed", "retcode": 1200, "wording": "账号触发风控保护"}, "risk"),
            ({"status": "failed", "retcode": 1200, "wording": "Timeout: NodeIKernelMsgService/sendMsg"}, "send_1200"),
            ({"status": "failed", "retcode": 100, "message": "send too fast rate limit"}, "risk"),
            ({"status": "failed", "retcode": 100, "message": "rate limited"}, "risk"),
            ({"status": "failed", "retcode": 100, "message": "超过字数限制"}, "error"),
            ({"status": "failed", "retcode": 100, "message": "failed to verify certificate"}, "error"),
            ({"status": "failed", "retcode": 500, "message": "unknown"}, "error"),
        ]
        for payload, expected in cases:
            with patch.object(bridge, "post", return_value=payload):
                with self.assertRaises(send.SendFailure) as ctx:
                    bridge.call("send_group_msg", {"group_id": "888888", "message": []})
                self.assertEqual(ctx.exception.kind, expected)

    def test_persistence_and_zero_privacy_leak(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            box1 = self._make_outbox(state_path)
            secret_qq = "987654321"
            secret_text = "非常敏感的私聊正文内容"
            peer = self.peer | dict(number=secret_qq)
            self.assertTrue(self._send_one(box1, peer, secret_text)["sent"])

            parsed = json.loads(state_path.read_text("utf-8"))
            decoded_dump = json.dumps(parsed, ensure_ascii=False)
            self.assertNotIn(secret_qq, decoded_dump)
            self.assertNotIn(secret_text, decoded_dump)
            strings = []
            def walk(obj):
                if isinstance(obj, str):
                    strings.append(obj)
                elif isinstance(obj, dict):
                    for k, v in obj.items():
                        strings.append(str(k))
                        walk(v)
                elif isinstance(obj, list):
                    for item in obj:
                        walk(item)
            walk(parsed)
            self.assertFalse(any(secret_qq in s or secret_text in s for s in strings))

            # A second process / Outbox instance sees the persisted dedupe & count
            box2 = self._make_outbox(state_path)
            self.assertRaisesRegex(send.SendError, "重复发送", box2.preview, peer, secret_text)
            self.assertEqual(box2.guard.status()["sends_last_24h"], 1)

    def test_concurrent_cross_instance_dedupe(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            box1 = send.Outbox(state_path=state_path)
            box2 = send.Outbox(state_path=state_path)
            k1 = box1.preview(self.peer, "同一条并发消息")["preview_id"]
            k2 = box2.preview(self.peer, "同一条并发消息")["preview_id"]
            barrier = threading.Barrier(2)
            calls = []
            call_lock = threading.Lock()

            def slow_send(action, params):
                with call_lock:
                    calls.append(params)
                time.sleep(0.15)
                return {"message_id": 2002}

            b1 = MagicMock()
            b1.__enter__.return_value.call.side_effect = slow_send
            b2 = MagicMock()
            b2.__enter__.return_value.call.side_effect = slow_send
            results = []
            errors = []

            def worker(box, key, br):
                barrier.wait()
                try:
                    results.append(box.send(key, self.peer["number"], lambda *_: self.peer, br))
                except send.SendError as exc:
                    errors.append(str(exc))

            t1 = threading.Thread(target=worker, args=(box1, k1, b1))
            t2 = threading.Thread(target=worker, args=(box2, k2, b2))
            t1.start()
            t2.start()
            t1.join(timeout=5)
            t2.join(timeout=5)

            self.assertEqual(len(calls), 1)
            self.assertEqual(len(results), 1)
            self.assertTrue(results[0]["sent"])
            self.assertEqual(len(errors), 1)

    def test_replace_failure_preserves_circuit_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            box = self._make_outbox(state_path)
            self.assertTrue(self._send_one(box, self.peer, "初始化文件")["sent"])
            self.now[0] += 10

            # If os.replace fails during risk circuit save, dirty memory circuit MUST NOT be overwritten by stale disk
            self.call.side_effect = send.SendFailure("risk", kind="risk", retcode=1200)
            key = box.preview(self.peer, "触发风控")["preview_id"]
            with patch.object(send.os, "replace", side_effect=PermissionError("locked")):
                # Reserve needs replace; simulate replace failing only on finalize
                pass

            real_replace = send.os.replace
            replace_count = [0]
            def fail_on_second(src, dst):
                replace_count[0] += 1
                if replace_count[0] >= 2:
                    raise PermissionError("antivirus lock")
                return real_replace(src, dst)

            with patch.object(send.os, "replace", side_effect=fail_on_second):
                res = box.send(key, self.peer["number"], lambda *_: self.peer, self.bridge)
            self.assertTrue(res["circuit_open"])
            # Next status() reads stale disk, but conservative merge preserves open circuit!
            st = box.guard.status()
            self.assertTrue(st["send_circuit_open"])
            self.assertGreater(st["send_cooldown_seconds"], 0)

            # Fail-closed when reservation write itself fails or directory is missing
            missing_box = self._make_outbox(Path(tmp) / "missing-dir" / ".qq-mcp-guard.json")
            self.assertRaisesRegex(send.SendError, "不可用", missing_box.preview, self.peer, "不许发")

            fresh_box = self._make_outbox(Path(tmp) / ".guard2.json")
            k_fail = fresh_box.preview(self.peer, "写失败中止")["preview_id"]
            self.call.side_effect = None
            self.call.reset_mock()
            with patch.object(send.os, "replace", side_effect=PermissionError("denied")):
                self.assertRaisesRegex(send.SendError, "写入失败", fresh_box.send,
                                       k_fail, self.peer["number"], lambda *_: self.peer, self.bridge)
            self.call.assert_not_called()

    def test_corrupt_hostile_state_and_reparse_safety(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            state_path.write_text(json.dumps({
                "v": 99,
                "salt": "bad",
                "evil_field": "SECRET_MARKER",
                "send_fail_times": ["INJECTED_MARKER", True, -1],
                "send_circuit_until": self.now[0] + 600,
                "send_circuit_reason": "INJECTED_REASON",
                "read_circuit_until": self.now[0] + 600,
                "read_circuit_reason": "INJECTED_READ_REASON",
            }), encoding="utf-8")
            box = self._make_outbox(state_path)
            st = box.guard.status()
            self.assertTrue(st["send_circuit_open"])
            self.assertIsNone(st["send_circuit_reason"])

            rg = q.ReadGuard(state_path, clock=self.clock, sleep_fn=self.sleep, rand_fn=self.rand)
            rst = rg.status()
            self.assertTrue(rst["read_circuit_open"])
            self.assertIsNone(rst["read_circuit_reason"])

            # Corrupt JSON fails closed on strict send/preview (never overwrites disk),
            # keeps existing in-memory circuit on active box, and recovers safely in status()
            state_path.write_text("{not-valid-json", encoding="utf-8")
            self.assertTrue(box.guard.status()["send_circuit_open"])
            fresh_corrupt_box = self._make_outbox(state_path)
            self.assertFalse(fresh_corrupt_box.guard.status()["send_circuit_open"])
            self.assertRaisesRegex(send.SendError, "占用或损坏", fresh_corrupt_box.preview, self.peer, "损坏拒绝")

            # Huge JSON integers must not leak OverflowError
            state_path.write_text(f'{{"reads":[{10**400}],"send_circuit_until":{10**400}}}', encoding="utf-8")
            self.assertFalse(fresh_corrupt_box.guard.status()["send_circuit_open"])
            self.assertFalse(rg.status()["read_circuit_open"])

            # Reparse point detection fails closed on send and read
            with patch.object(send, "_is_reparse", return_value=True):
                self.assertRaisesRegex(send.SendError, "路径异常", box.preview, self.peer, "测试")
            with patch.object(q, "_is_reparse", return_value=True):
                self.assertRaisesRegex(q.Unavailable, "路径异常", rg.check_ready)

    def test_inflight_login_circuit_out_of_order_and_jitter(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            box1 = self._make_outbox(state_path)
            box2 = self._make_outbox(state_path)

            # 1) Circuit tripped during bridge.__enter__ must abort send before client.call
            key = box1.preview(self.peer, "登录期熔断测试")["preview_id"]
            self.call.side_effect = None
            self.call.reset_mock()

            class TripDuringEnter:
                def __enter__(_self):
                    box2.guard.finalize_global_risk()
                    return self.bridge.__enter__.return_value
                def __exit__(_self, *args):
                    return False

            self.assertRaisesRegex(
                send.SendError, "熔断中", box1.send, key, self.peer["number"], lambda *_: self.peer, TripDuringEnter()
            )
            self.call.assert_not_called()

            # 1b) Corrupting state file during bridge.__enter__ aborts send AND finally release_send MUST NOT overwrite corrupt disk
            self.now[0] += send.RISK_CIRCUIT_SECONDS + 10
            key_c = box1.preview(self.peer, "登录期损坏测试")["preview_id"]
            self.call.reset_mock()

            class CorruptDuringEnter:
                def __enter__(_self):
                    state_path.write_text("{corrupt-mid-login", encoding="utf-8")
                    return self.bridge.__enter__.return_value
                def __exit__(_self, *args):
                    return False

            self.assertRaisesRegex(
                send.SendError, "占用或损坏", box1.send, key_c, self.peer["number"], lambda *_: self.peer, CorruptDuringEnter()
            )
            self.call.assert_not_called()
            self.assertEqual(state_path.read_text("utf-8"), "{corrupt-mid-login")
            state_path.unlink()

            # 2) Out-of-order earlier success (even AFTER 91s inflight expiry) must not wipe newer failure
            self.now[0] += 10
            state, tok_a = box1.guard.reserve_send("private", "123456", "earlier")
            self.assertEqual(state, "ok")
            started_a = self.now[0]
            self.now[0] += 6
            state_b, tok_b = box2.guard.reserve_send("private", "222222", "later-fail")
            self.assertEqual(state_b, "ok")
            box2.guard.finalize_failure(tok_b, "private", "222222", "later-fail", "send_1200")
            # Advance past INFLIGHT_TTL (90s) so tok_a expires before finalizing
            self.now[0] += send.INFLIGHT_TTL + 5
            box1.guard.finalize_success(tok_a, "private", "123456", "earlier", started_at=started_a)
            # A second failure within FAIL_WINDOW_SECONDS MUST still see tok_b's failure and trip circuit
            self.now[0] += 5
            state_c, tok_c = box2.guard.reserve_send("private", "333333", "fail-2")
            self.assertEqual(state_c, "ok")
            _, circuit_cd = box2.guard.finalize_failure(tok_c, "private", "333333", "fail-2", "send_1200")
            self.assertGreaterEqual(circuit_cd, send.FAIL_1200_CIRCUIT_SECONDS)

            # 2b) Same expired-inflight out-of-order protection on ReadGuard
            rg_ooo = q.ReadGuard(clock=self.clock, sleep_fn=self.sleep, rand_fn=self.rand)
            st_r, tok_r = rg_ooo.reserve_fetch()
            self.assertEqual(st_r, "ok")
            r_start = self.now[0]
            self.now[0] += 6
            rg_ooo.finalize_fetch(None, "error")
            rg_ooo.finalize_fetch(None, "error")
            self.now[0] += q.INFLIGHT_TTL + 5
            rg_ooo.finalize_fetch(tok_r, "ok", started_at=r_start)
            self.now[0] += 5
            cd_r = rg_ooo.finalize_fetch(None, "error")
            self.assertGreaterEqual(cd_r, q.READ_FAIL_CIRCUIT_SECONDS)

        # 3) Increasing random draws across retries must NOT cause false pacing rejection
        draws = iter([0.1, 0.5, 0.9, 0.99])
        guard_j = send.SendGuard(clock=self.clock, sleep_fn=self.sleep, rand_fn=lambda: next(draws, 0.99))
        box_j = send.Outbox(guard=guard_j)
        self.assertTrue(self._send_one(box_j, self.peer, "jitter-1")["sent"])
        self.assertTrue(self._send_one(box_j, self.peer, "jitter-2")["sent"])

    def test_failure_window_expiry_and_attempt_budget(self):
        box = self._make_outbox()
        # 1st ordinary failure followed by 2nd failure 11 minutes later should NOT trip circuit
        self.call.side_effect = send.SendFailure("1200", kind="send_1200", retcode=1200)
        res1 = self._send_one(box, self.peer, "早些时候失败")
        self.assertNotIn("circuit_open", res1)
        self.now[0] += send.FAIL_WINDOW_SECONDS + 60
        other = self.peer | dict(number="222222", uid="u2")
        res2 = self._send_one(box, other, "很久以后又失败")
        self.assertNotIn("circuit_open", res2)

        # Muted attempts still consume global rate budget (cannot spam 20 muted groups)
        box2 = self._make_outbox()
        self.call.side_effect = send.SendFailure("muted", kind="muted", retcode=1200)
        for i in range(send.GLOBAL_PER_MINUTE):
            gp = dict(kind="group", number=f"88000{i}", owner="me", name=f"禁言群{i}")
            r = self._send_one(box2, gp, f"hi-{i}")
            self.assertEqual(r["status"], "blocked")
        extra_group = dict(kind="group", number="880099", owner="me", name="禁言群99")
        self.assertRaisesRegex(send.SendError, "每分钟最多", box2.preview, extra_group, "hi-over")

    def test_read_guard_limits_eof_streak_and_linked_risk(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / ".qq-mcp-guard.json"
            rg = q.ReadGuard(state_path, clock=self.clock, sleep_fn=self.sleep, rand_fn=self.rand)
            box = self._make_outbox(state_path)
            me = {"uid": "self", "uin": q.OWNER}
            f = {"uid": "p", "uin": "123456"}
            info = {"mode": "plugin", "napcat": {"online": True, "selfInfo": me}}
            rows = {"messages": [], "currentPage": 1, "totalPages": 1, "hasNext": False}

            with patch.object(q, "read_guard", rg):
                # Page cap reduced to 50
                with patch.object(q, "api", side_effect=AssertionError):
                    self.assertIn("error", q.qq_private_history("123456", 1700000000000, 1700000001000, page=51))

                # Page 50 returns next_page=None and truncated_at_max_page=True instead of invalid 51
                page50_rows = {"messages": [], "currentPage": 50, "totalPages": 80, "hasNext": True}
                with patch.object(q, "api", side_effect=[info, {"friends": [f]}, page50_rows, info]):
                    p50 = q.qq_private_history("123456", 1700000000000, 1700000001000, page=50)
                    self.assertIsNone(p50["next_page"])
                    self.assertTrue(p50["truncated_at_max_page"])
                self.now[0] += 65

                # 2004000 end-of-history does NOT trip failure circuit, BUT consumes rate budget
                for _ in range(q.READ_PER_MINUTE):
                    with patch.object(q, "api", side_effect=[
                        info, {"friends": [f]},
                        q.ApiFailure("已到达该会话最早的历史消息边界，无更多记录。", kind="eof"),
                    ]):
                        res = q.qq_private_history("123456", 1700000000000, 1700000001000)
                        self.assertIn("最早", res["error"])
                self.assertFalse(rg.status()["read_circuit_open"])
                # 16th read is blocked BEFORE hitting owner/contact APIs
                with patch.object(q, "api", side_effect=AssertionError):
                    limited = q.qq_private_history("123456", 1700000000000, 1700000001000)
                    self.assertIn("读取频率保护", limited["error"])
                self.now[0] += 65

                # 3 consecutive fetch errors within window trip 3-minute read circuit
                for _ in range(q.READ_FAIL_STREAK_LIMIT):
                    with patch.object(q, "api", side_effect=[
                        info, {"friends": [f]},
                        q.ApiFailure("boom", kind="error"),
                    ]):
                        q.qq_private_history("123456", 1700000000000, 1700000001000)
                self.assertTrue(rg.status()["read_circuit_open"])
                with patch.object(q, "api", side_effect=AssertionError):
                    blocked = q.qq_private_history("123456", 1700000000000, 1700000001000)
                    self.assertIn("熔断中", blocked["error"])

                # Auto-recovers after 3 minutes; post-fetch owner risk ALSO trips linked read+send circuit
                self.now[0] += q.READ_FAIL_CIRCUIT_SECONDS + 1
                with patch.object(q, "api", side_effect=[
                    info, {"friends": [f]}, rows,
                    q.ApiFailure("rate limit", kind="risk"),
                ]):
                    risk_res = q.qq_private_history("123456", 1700000000000, 1700000001000)
                    self.assertIn("风控", risk_res["error"])
                self.assertTrue(rg.status()["read_circuit_open"])
                self.assertTrue(box.guard.status()["send_circuit_open"])

                # During send circuit, qq_preview_text blocks BEFORE calling resolve_recipient/api
                with patch.object(q, "outbox", box, create=True), patch.object(
                    q, "SendError", send.SendError, create=True
                ), patch.object(q, "api", side_effect=AssertionError):
                    prev_blocked = q.qq_preview_text("private", "123456", "联动停发")
                    self.assertIn("熔断中", prev_blocked["error"])

    def test_qce_error_classification(self):
        eof_json = json.dumps({"success": False, "error": {"message": "原生消息查询失败result=2004000: no any more msg!"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(eof_json)), "eof")
        eof_top = json.dumps({"success": False, "code": 2004000}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(eof_top)), "eof")
        eof_cn = json.dumps({"success": False, "message": "无更多消息"}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(eof_cn)), "eof")
        not_eof = json.dumps({"success": False, "code": 20040001, "message": "other error"}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(not_eof)), "error")
        risk_over_eof = json.dumps({"success": False, "code": 2004000, "message": "账号触发风控保护"}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(risk_over_eof)), "risk")
        risk_json = json.dumps({"success": False, "error": {"message": "请求过于频繁，请稍后"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(risk_json)), "risk")
        risk_en = json.dumps({"success": False, "error": {"message": "rate limited"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(risk_en)), "risk")
        len_json = json.dumps({"success": False, "error": {"message": "超过字数限制"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(len_json)), "error")
        cert_json = json.dumps({"success": False, "error": {"message": "failed to verify certificate"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(cert_json)), "error")
        offline_json = json.dumps({"success": False, "error": {"message": "QQ is offline"}}).encode()
        self.assertEqual(q._classify_qce_error(q._extract_error_text(offline_json)), "error")


if __name__=="__main__":
    unittest.main()
