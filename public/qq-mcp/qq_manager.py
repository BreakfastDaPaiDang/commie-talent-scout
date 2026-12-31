"""Stable Windows entry point for the QQ MCP. No QQ credentials in the update channel."""
import argparse
import contextlib
from datetime import date
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
import psutil

BASE = "https://scout.dapaidang.org/qq-mcp/"
PUBLIC = "e9155360ea44cafca8f77b7d63e310ebf33161356cd1935ed91452f35aa7d071"
HOME = Path(__file__).resolve().parent
FILES = ("qq_history.py", "qq_send.py")
STATE = "installed.json"
MIB = 1024 * 1024


def verify(envelope):
    item = envelope["release"]
    raw = json.dumps(item, sort_keys=True, separators=(",", ":")).encode()
    Ed25519PublicKey.from_public_bytes(bytes.fromhex(PUBLIC)).verify(bytes.fromhex(envelope["signature"]), raw)
    fw = item["framework"]
    if (type(item["sequence"]) is not int or item["sequence"] < 1
            or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", fw["version"])
            or set(item["files"]) != set(FILES)
            or not all(re.fullmatch("[0-9a-f]{64}", h) for h in [fw["sha256"], *item["files"].values()])):
        raise ValueError("Invalid release")
    return item


def fetch(url, output, limit):
    request = urllib.request.Request(url, headers={"User-Agent":"CTS-QQ-Manager/1", "Cache-Control":"no-cache"})
    with urllib.request.urlopen(request, timeout=25) as response, output.open("wb") as dest:
        if not response.geturl().startswith("https://") or response.status != 200:
            raise ValueError("Unexpected response")
        while chunk := response.read(MIB):
            limit -= len(chunk)
            if limit < 0:
                raise ValueError("Download too large")
            dest.write(chunk)


def check(path, digest):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError("File checksum mismatch")


def write_json(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(json.dumps(data, ensure_ascii=False).encode())
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def state():
    path = HOME / STATE
    return json.loads(path.read_text("utf8")) if path.exists() else {}


@contextlib.contextmanager
def exclusive(name="state.lock"):
    # A process lock is released even if an update is interrupted.
    with (HOME / name).open("a+b") as f:
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def scripts(bundle):
    release = verify(bundle["manifest"])
    folder = HOME / ("adapter-" + str(release["sequence"]))
    for name in FILES:
        check(folder / name, release["files"][name])
    return folder


def validate_zip(archive, root, extract):
    with zipfile.ZipFile(archive) as z:
        if sum(i.file_size for i in z.infolist()) > 1024*MIB or len(z.infolist()) > 20000:
            raise ValueError("Oversized package")
        for entry in z.infolist():
            name = entry.filename
            if (name.startswith("/") or "\\" in name or ":" in name or ".." in name.split("/")
                    or (entry.external_attr >> 16) & 0o170000 == 0o120000
                    or not (root / name).resolve().is_relative_to(root.resolve())):
                raise ValueError("Unsafe package path")
            if extract:
                z.extract(entry, root)
            elif not entry.is_dir():
                with z.open(entry) as stream:
                    check(root / name, hashlib.file_digest(stream,"sha256").hexdigest())
    for name in ("napiLoader.bat", "qce-server.exe", "plugins/napcat-plugin-qce/package.json"):
        if not (root/name).is_file():
            raise ValueError("Incomplete framework")


def prepare_framework(fw, work, archive, adopt):
    version = fw["version"]
    cached = HOME / (fw["sha256"] + ".zip")
    if not cached.exists():
        temp = work / "download.zip"
        if archive:
            shutil.copyfile(archive, temp)
        else:
            fetch(f"https://github.com/shuakami/qq-chat-exporter/releases/download/v{version}/NapCat-Framework-QCE-v{version}.zip", temp, 512*MIB)
        check(temp, fw["sha256"])
        os.replace(temp, cached)
    check(cached, fw["sha256"])
    root = adopt.resolve() if adopt else HOME / ("framework-" + fw["sha256"][:16])
    if root.exists():
        validate_zip(cached, root, False)
    elif adopt:
        raise ValueError("Existing directory not found")
    else:
        validate_zip(cached, work/"framework", True)
        os.replace(work/"framework", root)
    return str(root)


def probe(folder):
    # Test the real stdio handshake offline, with no connection to QQ.
    code = """
import asyncio, sys
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
async def test():
    args = ["-B","-X","utf8",sys.argv[1],"--root",sys.argv[2],"--security",sys.argv[3],"--owner","123456","--allow-send"]
    async with stdio_client(StdioServerParameters(command=sys.executable,args=args)) as (r,w), ClientSession(r,w) as s:
        await s.initialize()
        names = {t.name for t in (await s.list_tools()).tools}
        if names != {"qq_status","qq_group_history","qq_private_history","qq_preview_text","qq_send_text"}:
            raise RuntimeError("Incompatible adapter")
asyncio.run(test())
"""
    subprocess.run([sys.executable,"-I","-c",code,str(folder/"qq_history.py"),str(folder),str(folder/"security.json")],
                   check=True, timeout=25, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def refresh(archive=None, adopt=None, daily=False):
    with exclusive("download.lock"), tempfile.TemporaryDirectory(dir=HOME) as tmp:
        work = Path(tmp)
        with exclusive():
            old = state()
            today = date.today().isoformat()
            if daily and old.get("checked") == today:
                return
            if old.get("trial"):
                return
            old["checked"] = today
            old["result"] = "failed"
            write_json(HOME/STATE, old)
        before = old.copy()

        def publish():
            with exclusive():
                latest = state()
                if latest != before:
                    raise RuntimeError("Active version changed")
                write_json(HOME/STATE,old)

        fetch(BASE+"release.json", work/"manifest", 16384)
        envelope = json.loads((work/"manifest").read_bytes())
        release = verify(envelope)
        seq = release["sequence"]
        if seq < old.get("highest", 0):
            raise ValueError("Refused downgrade")
        if seq == old.get("highest"):
            if not old.get("active"):
                raise ValueError("No installed adapter")
            scripts(old["active"])
            old["result"] = "unchanged" if seq == (old.get("pending") or old["active"])["manifest"]["release"]["sequence"] else "rolled_back"
            publish()
            return
        active = old.get("active")
        if active:
            verify(active["manifest"])
        same = active and active["manifest"]["release"]["framework"] == release["framework"]
        temp = work/"adapter"
        temp.mkdir()
        for name in FILES:
            fetch(BASE+"v1/"+name, temp/name, 2*MIB)
            check(temp/name, release["files"][name])
        probe(temp)
        root = active["root"] if same else prepare_framework(release["framework"], work, archive, adopt if not active else None)
        folder = HOME / ("adapter-" + str(seq))
        if not folder.exists():
            os.replace(temp, folder)
        bundle = {"manifest":envelope, "root":root}
        scripts(bundle)
        old.update(highest=seq, result="verified")
        if active and not same:
            old["pending"] = bundle
        else:
            old.pop("pending", None)
            old.update(previous=active, active=bundle)
        publish()


def revert(data):
    if not data.get("previous"):
        raise ValueError("No previous version")
    scripts(data["previous"])
    data["active"] = data.pop("previous")
    data.pop("trial", None)
    data.pop("pending", None)
    data["result"] = "rolled_back"
    write_json(HOME/STATE, data)


def ready(root):
    pids = {s.pid for s in psutil.net_connections("tcp") if s.status == psutil.CONN_LISTEN and s.laddr.port == 41653}
    if len(pids) != 1 or None in pids or Path(psutil.Process(pids.pop()).exe()) != root/"qce-server.exe":
        return False
    conn = http.client.HTTPConnection("127.0.0.1",41653,timeout=2)
    try:
        conn.request("GET","/health")
        data = json.loads(conn.getresponse().read(65536))["data"]
        return data["status"] == "healthy" and data["mode"] == "plugin" and data["online"] is True
    finally:
        conn.close()


def configure(root, prior=None):
    folder = root/"config"
    folder.mkdir(exist_ok=True)
    if prior:
        for src in (prior/"config").glob("*.json"):
            if src.is_file() and not src.is_symlink():
                shutil.copyfile(src, folder/src.name)
    path = folder/"webui.json"
    config = json.loads(path.read_text("utf-8-sig")) if path.exists() else {}
    config.update(host="127.0.0.1", port=6099)
    if not config.get("token"):
        config["token"] = secrets.token_urlsafe(32)
    write_json(path,config)


def ensure_stopped():
    if (any((p.info["name"] or "").lower() in ("qq.exe","qce-server.exe","qqchatexporter.exe")
            for p in psutil.process_iter(["name"]))
            or any(s.status == psutil.CONN_LISTEN and s.laddr.port in (41653,41654,6099)
                   for s in psutil.net_connections("tcp"))):
        raise RuntimeError("QQ already running or ports busy")


def start(root):
    exe = Path(os.environ["ProgramFiles"])/"Tencent/QQNT/QQ.exe"
    if not exe.is_file():
        raise FileNotFoundError("QQ.exe")
    env = dict(os.environ, QCE_NO_AUTO_OPEN="1", QCE_SERVER_PORT="41653", QCE_BRIDGE_PORT="41654",
               QCE_CONFIG_DIR=str(Path(os.environ["LOCALAPPDATA"])/"QCE-Framework-User"))
    subprocess.Popen([str(Path(os.environ["SystemRoot"])/"System32/cmd.exe"),"/d","/c",r".\napiLoader.bat",str(exe)],cwd=root,env=env,
                     creationflags=subprocess.CREATE_NO_WINDOW,stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)


def confirm_trial(data):
    with contextlib.suppress(OSError, psutil.Error, ValueError, KeyError, http.client.HTTPException):
        if ready(Path(data["active"]["root"])):
            with exclusive():
                current = state()
                if current.get("active") == data["active"] and current.pop("trial", None):
                    write_json(HOME/STATE,current)
            return True
    return False


def launch():
    with exclusive():
        ensure_stopped()
        data = state()
        if data.get("trial"):
            revert(data)
        active = data["active"]
        scripts(active)
        if data.get("pending"):
            candidate = data.pop("pending")
            try:
                scripts(candidate)
                fw = candidate["manifest"]["release"]["framework"]
                cached = HOME/(fw["sha256"]+".zip")
                check(cached,fw["sha256"])
                validate_zip(cached,Path(candidate["root"]),False)
                configure(Path(candidate["root"]),Path(active["root"]))
            except Exception:
                data["result"] = "rejected"
            else:
                data.update(previous=active,active=candidate,trial=True)
            write_json(HOME/STATE,data)
        root = Path(data["active"]["root"])
        if not data.get("trial"):
            configure(root)
        ensure_stopped()
        try:
            start(root)
        except Exception:
            if not data.get("trial"):
                raise
            revert(data)
            ensure_stopped()
            start(Path(active["root"]))
            return
    if data.get("trial"):
        for _ in range(150):
            time.sleep(2)
            if confirm_trial(data):
                return
        # Do not disturb an open QQ session. An unconfirmed trial reverts on next launch.


def serve(args):
    data = state()
    if data.get("trial") and confirm_trial(data):
        data = state()
    try:
        folder = scripts(data["active"])
    except Exception:
        with exclusive():
            latest = state()
            if latest.get("active") == data.get("active"):
                revert(latest)
            data = latest
            folder = scripts(data["active"])
    if data.get("checked") != date.today().isoformat() and not data.get("trial"):
        with contextlib.suppress(OSError):
            subprocess.Popen([sys.executable,"-I",str(Path(__file__).resolve()),"--daily"],
                             creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    sys.path.insert(0,str(folder))
    sys.argv = [str(folder/"qq_history.py"),*args,"--root",data["active"]["root"]]
    runpy.run_path(sys.argv[0], run_name="__main__")


def main():
    if len(sys.argv) == 1 or sys.argv[1] not in ("--install","--daily","--check","--status","--launch","--rollback"):
        serve(sys.argv[1:])
        return
    parser = argparse.ArgumentParser()
    parser.add_argument("operation")
    parser.add_argument("--archive",type=Path)
    parser.add_argument("--adopt",type=Path)
    args = parser.parse_args([sys.argv[1][2:],*sys.argv[2:]])
    if (args.adopt or args.archive) and args.operation != "install":
        parser.error("--adopt and --archive are installation options")
    if args.operation == "launch":
        return launch()
    if args.operation == "rollback":
        with exclusive():
            ensure_stopped()
            data = state()
            if data.pop("pending", None):
                data["result"] = "cancelled"
                write_json(HOME/STATE,data)
            else:
                revert(data)
    elif args.operation != "status":
        refresh(args.archive,args.adopt,args.operation=="daily")
    data = state()
    if data.get("active"):
        scripts(data["active"])
    print(json.dumps({k:data.get(k) for k in ("checked","result","trial")} |
                     {k:verify(data[k]["manifest"])["sequence"] if data.get(k) else None
                      for k in ("active","previous","pending")}))


if __name__ == "__main__":
    main()
