"""Text-only outbound transport. No credentials, chats or previews on disk."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import threading
import time
import psutil


class SendError(Exception):
    pass


def confirm(peer, text):
    """Require a local user's choice, separate from the agent's two tool calls."""
    import subprocess
    import sys
    try:
        result = subprocess.run(
            [sys.executable, "-I", "-X", "utf8", str(Path(__file__).resolve())],
            input=json.dumps([peer["kind"], peer["number"], peer["name"], text]),
            text=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=55,
            creationflags=subprocess.CREATE_NO_WINDOW)
        return result.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


class Outbox:
    def __init__(self):
        self.pending = {}
        self.lock = threading.Lock()

    def preview(self, peer, text):
        if (not text.strip() or len(text) > 2000 or any(ord(c) < 32 and c not in "\n\t" for c in text)
                or any(c in text for c in "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")):
            raise SendError("请使用 1 至 2000 字的普通文本。")
        key = secrets.token_urlsafe(24)
        now = time.monotonic()
        with self.lock:
            self.pending = {k:v for k,v in self.pending.items() if v[0] > now}
            if len(self.pending) >= 20:
                raise SendError("待确认预览过多，请稍后再试。")
            self.pending[key] = (now + 300, peer.copy(), text)
        return {"sent": False, "preview_id": key, "valid_seconds": 300,
                "kind": peer["kind"], "number": peer["number"], "name": peer["name"], "text": text}

    def send(self, key, number, resolve, bridge):
        with self.lock:
            record = self.pending.pop(key, None)
        if not record or record[0] <= time.monotonic():
            raise SendError("预览已使用、过期或不存在，未发送。")
        deadline, peer, text = record
        if peer["number"] != number or resolve(peer["kind"], number) != peer:
            raise SendError("收件人或登录账号与预览不符，未发送。")
        if peer["kind"] == "group":
            action, params = "send_group_msg", {"group_id": number}
        elif peer["kind"] == "private":
            action, params = "send_private_msg", {"user_id": number}
        else:
            raise SendError("收件人类型错误，未发送。")
        if not confirm(peer, text):
            raise SendError("本机未确认，未发送。")
        if time.monotonic() >= deadline or resolve(peer["kind"], number) != peer:
            raise SendError("预览过期或账号、收件人已改变，未发送。")
        params["message"] = [{"type":"text", "data":{"text": text}}]
        with bridge as client:
            if time.monotonic() >= deadline:
                raise SendError("预览已过期，未发送。")
            try:
                result = client.call(action, params)
                mid = result.get("message_id")
                if type(mid) not in (str, int) or not str(mid).lstrip("-").isdigit() or not int(mid):
                    raise SendError("未取得有效回执")
            except (SendError, TypeError, ValueError, AttributeError):
                return {"sent": None, "status":"unknown", "number":number,
                        "error":"未取得可靠回执，请先核对聊天记录，不要自动重发。"}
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
            if res.status == 200:
                obj = json.loads(res.read(1024*1024))
                if obj.get("code") == 0:
                    return obj["data"]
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
            raise SendError("QQ 消息服务未确认操作。")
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

def dialog():
    import sys
    import tkinter as tk
    from tkinter.scrolledtext import ScrolledText

    kind, number, name, text = json.load(sys.stdin)
    root = tk.Tk()
    root.title("确认 QQ 发送")
    root.attributes("-topmost", True)
    root.geometry("520x400")
    approved = False

    def accept():
        nonlocal approved
        approved = True
        root.destroy()

    address = "QQ群" if kind == "group" else "QQ 好友"
    tk.Label(root, text=f"{address}  {number}", font=("Microsoft YaHei", 15, "bold")).pack(pady=(14, 0))
    tk.Label(root, text=" ".join(str(name).split())[:60], wraplength=460).pack()
    controls = tk.Frame(root)
    controls.pack(side="bottom", fill="x", padx=18, pady=12)
    tk.Button(controls, text="发送这条文字", command=accept).pack(side="right")
    cancel = tk.Button(controls, text="取消", command=root.destroy)
    cancel.pack(side="right", padx=10)
    cancel.focus_set()
    content = ScrolledText(root, wrap="char", font=("Microsoft YaHei", 11))
    content.insert("1.0", text)
    content.configure(state="disabled")
    content.pack(fill="both", expand=True, padx=18, pady=8)
    root.bind("<Escape>", lambda event: root.destroy())
    root.after(50000, root.destroy)
    root.mainloop()
    return 0 if approved else 1


if __name__ == "__main__":
    raise SystemExit(dialog())
