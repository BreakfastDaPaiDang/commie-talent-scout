import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qqPrompt,qqFiles} from '../app/shared/qq-handoff.ts';

test('QQ 接入仅交付所选功能，散列对应实际分发内容',()=>{
 for(const [name,digest] of Object.entries(qqFiles)){
  const script=readFileSync('public/qq-mcp/v1/'+name);
  assert.equal(createHash('sha256').update(script).digest('hex'),digest);
 }
 for(const groups of [true,false])for(const send of [true,false]){
  const prompt=qqPrompt(groups,send);
  assert.equal(prompt.includes('--allow-send'),send);
  assert.equal(prompt.includes('--no-group'),!groups);
  assert.equal(prompt.includes(qqFiles['qq_send.py']),send);
  assert.ok(prompt.includes(qqFiles['qq_history.py']));
  assert.ok(!/Authorization|Bearer |cts_|[A-Z]:\\Users\\/.test(prompt));
 }
});
