"""Use disposable test keys and packages. No QQ, network, or release credentials."""
import hashlib
import io
import os
import subprocess
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "public/qq-mcp"))
import qq_manager as manager


def digest(data):
    return hashlib.sha256(data).hexdigest()


@unittest.skipUnless(os.name=="nt","Windows launcher")
class WindowsLaunch(unittest.TestCase):
    def test_batch_resolves_without_path_search(self):
        with tempfile.TemporaryDirectory(prefix="QQ 启动 ") as tmp:
            root = Path(tmp)
            exe = root/"Program Files/Tencent/QQNT/QQ.exe"
            exe.parent.mkdir(parents=True)
            exe.touch()
            (root/"napiLoader.bat").write_bytes(
                b'@echo off\r\nchcp 65001 >nul\r\necho %~1>target.txt\r\n')
            children=[]
            popen=subprocess.Popen
            def record(*args,**kwargs):
                children.append(popen(*args,**kwargs))
                return children[-1]
            with patch.dict(os.environ,ProgramFiles=str(root/"Program Files"),NoDefaultCurrentDirectoryInExePath="1"),patch.object(subprocess,"Popen",side_effect=record):
                manager.start(root)
            self.assertEqual(children[0].wait(timeout=6),0)
            self.assertEqual(Path((root/"target.txt").read_text("utf8").strip()),exe)


class Updates(unittest.TestCase):
    def setUp(self):
        self.key = Ed25519PrivateKey.generate()
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(manager,"HOME",self.home))
        self.enterContext(patch.object(manager,"PUBLIC",self.key.public_key().public_bytes_raw().hex()))
        self.fetch = self.enterContext(patch.object(manager,"fetch",side_effect=self.download))
        self.probe = self.enterContext(patch.object(manager,"probe"))
        self.stop = self.enterContext(patch.object(manager,"ensure_stopped"))
        self.start = self.enterContext(patch.object(manager,"start"))
        self.ready = self.enterContext(patch.object(manager,"ready",return_value=True))
        self.enterContext(patch.object(manager.time,"sleep"))
        self.release(1)
        manager.refresh()
        self.first = manager.state()["active"]
        self.fetch.reset_mock()

    def release(self, seq, version=1, unsafe=False):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf,"w") as z:
            for name in ["napiLoader.bat","qce-server.exe","plugins/napcat-plugin-qce/package.json"]:
                z.writestr(name,str(version))
            if unsafe:
                z.writestr("../escaped","x")
        self.archive = buf.getvalue()
        self.content = {name:str(seq).encode() for name in manager.FILES}
        item = {"sequence":seq,"files":{name:digest(body) for name,body in self.content.items()},
                "framework":{"version":f"1.0.{version}","sha256":digest(self.archive)}}
        raw = json.dumps(item,sort_keys=True,separators=(",",":")).encode()
        self.envelope = {"release":item,"signature":self.key.sign(raw).hex()}

    def download(self,url,out,limit):
        if url.endswith("release.json"):
            out.write_bytes(json.dumps(self.envelope).encode())
        elif url.endswith(".zip"):
            out.write_bytes(self.archive)
        else:
            out.write_bytes(self.content[url.split("/")[-1]])

    def test_daily_and_lock(self):
        manager.refresh(daily=True)
        self.fetch.assert_not_called()
        with manager.exclusive("download.lock"):
            with self.assertRaises(OSError):
                manager.refresh()
        manager.refresh()
        self.assertEqual(self.fetch.call_count,1)

    def test_offline(self):
        self.fetch.side_effect=OSError
        with self.assertRaises(OSError):
            manager.refresh()
        self.assertEqual(manager.state()["active"],self.first)
        manager.scripts(manager.state()["active"])

    def test_reject_forgery_and_replay(self):
        self.release(2)
        self.envelope["release"]["sequence"]=3
        with self.assertRaises(InvalidSignature):
            manager.refresh()
        self.release(2)
        manager.refresh()
        self.release(1)
        with self.assertRaises(ValueError):
            manager.refresh()
        self.assertEqual(manager.state()["highest"],2)

    def test_staging_failures(self):
        self.release(2)
        self.content["qq_send.py"]=b"bad"
        with self.assertRaises(ValueError):
            manager.refresh()
        self.release(2,2)
        self.archive+=b"broken"
        with self.assertRaises(ValueError):
            manager.refresh()
        self.release(2,2,unsafe=True)
        with self.assertRaises(ValueError):
            manager.refresh()
        self.release(2)
        self.probe.side_effect=RuntimeError("probe failed")
        with self.assertRaises(RuntimeError):
            manager.refresh()
        self.assertEqual(manager.state()["active"],self.first)
        self.assertFalse((self.home/"adapter-2").exists())

    def test_bad_adapter_reverts(self):
        self.release(2)
        manager.refresh()
        (self.home/"adapter-2/qq_send.py").write_bytes(b"corrupt")
        with patch.object(manager.runpy,"run_path") as run, patch.object(sys,"argv",[]),patch.object(sys,"path",[]):
            manager.serve(["--no-group"])
            self.assertEqual(Path(run.call_args.args[0]).parent,self.home/"adapter-1")
            self.assertIn("--no-group",sys.argv)
            self.assertNotIn("--allow-send",sys.argv)
        self.assertEqual(manager.state()["active"],self.first)

    def test_defer_while_open_and_preserve_settings(self):
        old=Path(self.first["root"])
        manager.configure(old)
        cfg=old/"config/webui.json"
        manager.write_json(cfg,{**json.loads(cfg.read_text()),"enable2FA":True})
        self.release(2,2)
        manager.refresh()
        self.assertEqual(manager.state()["active"],self.first)
        self.stop.side_effect=RuntimeError
        with self.assertRaises(RuntimeError):
            manager.launch()
        self.start.assert_not_called()
        self.stop.side_effect=None
        manager.launch()
        current=manager.state()
        root=Path(current["active"]["root"])
        self.assertNotEqual(root,old)
        self.start.assert_called_once_with(root)
        self.assertEqual(json.loads((root/"config/webui.json").read_text()),json.loads(cfg.read_text()))
        self.assertNotIn("trial",current)
        self.assertEqual(current["previous"],self.first)

    def test_launch_failure(self):
        self.release(2,2)
        manager.refresh()
        self.start.side_effect=[OSError,None]
        manager.launch()
        self.assertEqual(manager.state()["active"],self.first)
        self.assertEqual(self.start.call_args.args[0],Path(self.first["root"]))

    def test_failed_trial_next_launch(self):
        self.release(2,2)
        manager.refresh()
        self.ready.return_value=False
        manager.launch()
        self.assertTrue(manager.state()["trial"])
        self.assertEqual(self.start.call_count,1)
        manager.launch()
        self.assertEqual(manager.state()["active"],self.first)
        self.assertEqual(self.start.call_args.args[0],Path(self.first["root"]))

    def test_tampered_pending(self):
        self.release(2,2)
        manager.refresh()
        (Path(manager.state()["pending"]["root"])/"napiLoader.bat").write_bytes(b"changed")
        manager.launch()
        self.start.assert_called_once_with(Path(self.first["root"]))
        self.assertEqual(manager.state()["result"],"rejected")


if __name__ == "__main__":
    unittest.main()
