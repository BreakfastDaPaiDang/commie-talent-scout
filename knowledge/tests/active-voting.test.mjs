import test from 'node:test';
import assert from 'node:assert/strict';
import {connectedFixture,connectMcp} from './connected-fixture.mjs';
import {request} from './fixture.mjs';
import {KnowledgeWorkspace} from '../src/workspace.ts';
import {acceptedContributions} from '../src/contributions.ts';

test('a shared adoption adds two points to its submitter and unlocks the same ballot on web and MCP',async t=>{
  const f=await connectedFixture();t.after(f.close);
  const owner=(await f.call('/api/identity')).body;
  const writer=new KnowledgeWorkspace(f.k.db,owner);
  const voters=f.k.actors.slice(0,3).map(a=>new KnowledgeWorkspace(f.k.db,a));
  f.p.sqlite.prepare('DELETE FROM work_tasks WHERE owner_id=? AND id NOT IN (SELECT id FROM work_tasks WHERE owner_id=? LIMIT 1)').run(owner.id,owner.id);
  async function proposal(title,scopes){
    const b=await writer.createBranch({name:title,visibility:'private',request_id:request()});
    const d=await writer.save({branch_id:b.id,expected_version:1,title,body:'记录可复核的工作做法',scopes,message:'提交',request_id:request()});
    return writer.submitReview({branch_id:b.id,expected_version:d.version,document_id:d.id,version_id:d.version_id,request_id:request()});
  }
  await proposal('个人实践',['personal']);
  const first=await proposal('组织共同知识',['org','hr']),next=await proposal('待表决修订',['hr']);
  const vote=()=>({id:next.id,head_id:next.head_id,request_id:request()});
  const rpc=await connectMcp(f);
  const mcp=()=>rpc('tools/call',{name:'knowledge_agree',arguments:vote()});
  assert.equal((await mcp()).structuredContent.error.code,'ACTIVE_VOTE_REQUIRED');
  const cookie={Cookie:'cts_session='+f.session,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'};
  assert.equal((await f.call('/api/knowledge-workspace/merges/approve',vote(),cookie)).status,403);
  for(const voter of voters)await voter.approve({id:first.id,head_id:first.head_id,request_id:request()});
  const facts=await acceptedContributions(f.k.db,owner.id,new Date().toISOString());
  assert.deepEqual(facts.accepted.map(k=>k.title),['组织共同知识']);
  assert.equal((await f.call('/api/knowledge-workspace/merges/approve',vote(),cookie)).status,200);
  assert.ok(!(await mcp()).isError);
  assert.equal(f.k.sqlite.prepare('SELECT count(*) n FROM kw_approvals WHERE merge_id=?').get(next.id).n,1);
});
