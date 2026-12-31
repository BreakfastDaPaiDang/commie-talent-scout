import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qqPrompt,qqFiles,qqBase} from '../app/shared/qq-handoff.ts';

test('QQ 接入包含本机安装和自动核对，散列对应实际分发内容',()=>{
 const prompt=qqPrompt();
 for(const [name,digest] of Object.entries(qqFiles)){
  const script=readFileSync('public/qq-mcp/v1/'+name);
  assert.equal(createHash('sha256').update(script).digest('hex'),digest);
  assert.ok(prompt.includes(qqBase+name+'  SHA-256 '+digest));
 }
 assert.match(prompt,/releases\/download\/v6\.4\.4\/NapCat-Framework-QCE-v6\.4\.4\.zip  SHA-256 [a-f0-9]{64}/);
 for(const part of ['napiLoader.bat','127.0.0.1:6099','QCE_SERVER_PORT=41653','mcp==1.26.0','--allow-send','qq_status','qq_group_history','qq_private_history','qq_preview_text','qq_send_text','无需再次询问我','仅要求预览或起草时不得发送','不读聊天、不发消息']){
  assert.ok(prompt.includes(part),part);
 }
 assert.match(prompt,/最后请主动告诉我[\s\S]+qq_status[\s\S]+观察草稿[\s\S]+不执行示例/);
 assert.ok(!/tkinter|弹窗|逐条确认|--no-group|Authorization|Bearer |cts_|[A-Z]:\\Users\\/.test(prompt));
});
