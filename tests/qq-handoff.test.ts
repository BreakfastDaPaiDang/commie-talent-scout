import {readFileSync} from 'node:fs';
import {createHash,createPublicKey,verify} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qqPrompt,managerHash,qqBase} from '../app/shared/qq-handoff.ts';

const file=(name:string)=>readFileSync('public/qq-mcp/'+name);
const digest=(name:string)=>createHash('sha256').update(file(name)).digest('hex');

test('QQ 接入只固定更新器，版本由签名清单提供',()=>{
 const prompt=qqPrompt();
 assert.equal(digest('qq_manager.py'),managerHash);
 assert.ok(prompt.includes(qqBase+'qq_manager.py  SHA-256 '+managerHash));
 assert.ok(prompt.includes(qqBase+'release.json'));
 for(const part of ['--install','--launch','--check','127.0.0.1:6099','mcp==1.26.0','cryptography==46.0.4','--allow-send','qq_status','qq_group_history','qq_private_history','qq_preview_text','qq_send_text','无需再次询问我','仅要求预览或起草时不得发送','不读聊天、不发消息']){
  assert.ok(prompt.includes(part),part);
 }
 assert.match(prompt,/最后请主动告诉我[\s\S]+qq_status[\s\S]+观察草稿[\s\S]+不执行示例/);
 assert.ok(!/NapCat-Framework-QCE-v|tkinter|弹窗|逐条确认|--no-group|Authorization|Bearer |cts_|[A-Z]:\\Users\\/.test(prompt));
});

test('QQ 清单由更新器信任的发布者签发，脚本必须与签名一致',()=>{
 const {release,signature}=JSON.parse(file('release.json').toString());
 assert.deepEqual(Object.keys(release.files).sort(),['qq_history.py','qq_send.py']);
 for(const name of Object.keys(release.files))assert.equal(digest('v1/'+name),release.files[name]);
 assert.match(release.framework.sha256,/^[a-f0-9]{64}$/);
 assert.match(release.framework.version,/^\d+\.\d+\.\d+$/);
 const key=file('qq_manager.py').toString().match(/^PUBLIC = "([a-f0-9]{64})"/m)![1];
 const pub=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:Buffer.from(key,'hex').toString('base64url')},format:'jwk'});
 const body=JSON.stringify(release,(_k,v)=>v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 assert.ok(verify(null,Buffer.from(body),pub,Buffer.from(signature,'hex')));
});
