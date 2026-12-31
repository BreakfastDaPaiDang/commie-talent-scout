import asyncio
import sys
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
        self.confirm = self.enterContext(patch.object(send,"confirm",return_value=True))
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

    def test_declined(self):
        self.confirm.return_value=False
        key=self.box.preview(self.peer,"文字")["preview_id"]
        args=(key,"123456",lambda *_:self.peer,self.bridge)
        self.assertRaises(send.SendError,self.box.send,*args)
        self.bridge.__enter__.assert_not_called()
        self.assertRaises(send.SendError,self.box.send,*args)

    def test_changed_after_local_confirmation(self):
        key=self.box.preview(self.peer,"文字")["preview_id"]
        resolve=MagicMock(side_effect=[self.peer, self.peer | dict(owner="someone else")])
        self.assertRaises(send.SendError,self.box.send,key,"123456",resolve,self.bridge)
        self.bridge.__enter__.assert_not_called()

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



if __name__=="__main__":
    unittest.main()
