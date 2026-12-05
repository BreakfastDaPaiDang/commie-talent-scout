import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {fixture} from './d1-fixture.mjs';
import {formalActor,historicalSql} from './personnel-fixture.mjs';
import {summarizeVoting,votingMonth} from '../app/shared/voting.ts';
import {personnelCredits,reconcileCredits} from '../app/server/voting-contributions.ts';
import {votingRecords} from '../app/server/voting.ts';
import {Archives} from '../app/server/archives.ts';
import {Observations} from '../app/server/observations.ts';
import {PersonnelRecognition} from '../app/server/personnel-recognition.ts';

test('instant acquisition, two failed settlements, restoration and Beijing month boundary',()=>{
  const credits=[];
  const record=month=>summarizeVoting('a','A','bound',true,credits,month,3);
  credits.push({at:'2026-11-30T15:59:59Z',points:3});
  assert.equal(record('2026-11').held,true);
  assert.equal(record('2026-12').points,0);
  assert.equal(record('2027-01').held,true);
  assert.equal(record('2027-02').held,false);
  credits.push({at:'2027-02-01T00:00:00Z',points:3});
  assert.equal(record('2027-02').held,true);
  assert.equal(votingMonth('2026-11-30T16:00:00Z'),'2026-12');
  assert.equal(summarizeVoting('a','A',null,false,credits,'2026-11',3).held,false);
});

test('follow-up across months only pays its difference; independent past or third-party references retain full value',()=>{
  const obs=(id,account,at)=>({id,account,archive:'a',at,occurred:null,path:'/?archive=a',title:'a'});
  const evidence=[obs('o1','alice','2026-11-28'),obs('o2','alice','2026-11-29'),obs('o3','bob','2026-12-01')];
  const task=(id,started,ref,priority='P1')=>({id,started,at:'2026-12-02',account:'alice',archive:'a',title:id,priority,refs:JSON.stringify([{observation_id:ref}])});
  const result=reconcileCredits(evidence,[task('t1','2026-11-27','o1'),task('t2','2026-11-27','o1'),task('t3','2026-12-01','o1'),task('t4','2026-11-27','o3')],[]);
  assert.deepEqual(result.filter(c=>c.kind==='task').map(t=>t.points),[1,0,2,2]);
  assert.equal(result.filter(c=>c.kind==='observation'&&c.account==='alice').length,1);
});

test('an archive earns once on its first uninterrupted 30-day interval, using its original role',async t=>{
  const f=fixture();t.after(f.close);
  const svc=new Archives(f.env,f.actor,'web');
  const a=await svc.create({type:'person',name:'外部人物样本',request_id:uuid()});
  f.sqlite.prepare('UPDATE archives SET created_at=? WHERE id=?').run('2026-10-15T00:00:00.000Z',a.id);
  const event=(kind,at)=>f.sqlite.prepare("INSERT INTO archive_events(id,archive_id,actor_id,source,kind,created_at) VALUES(?,?,?,'web',?,?)").run(uuid(),a.id,f.actor.id,kind,at);
  event('archive.closed','2026-11-01T00:00:00.000Z');event('archive.reopened','2026-11-02T00:00:00.000Z');
  const facts=at=>personnelCredits(f.env.DB,f.actor.id,at);
  assert.equal((await facts('2026-12-01T23:59:59.999Z')).length,0);
  historicalSql(f,()=>f.sqlite.prepare("UPDATE archives SET status='已入伙', person_role='member' WHERE id=?").run(a.id));
  assert.equal((await facts('2026-12-02T00:00:00.000Z'))[0].points,1);
  event('archive.closed','2026-12-03T00:00:00.000Z');event('archive.reopened','2026-12-04T00:00:00.000Z');
  assert.equal((await facts('2027-02-01T00:00:00.000Z')).length,1);
});

test('ordinary and admin ballots require points; contributions take effect through the shared web/MCP command immediately',async t=>{
  const f=fixture();t.after(f.close);
  const actor=formalActor(f,{role:'admin',qualified:false}), arc=new Archives(f.env,actor,'web'), obs=new Observations(f.env,actor,'mcp');
  const casts=new PersonnelRecognition(f.env,actor,'mcp');
  const add=async n=>{const a=await arc.create({type:'person',name:n,request_id:uuid()});return obs.create({archive_id:a.id,body:'已完成来源核对并记录交流结果',request_id:uuid()}).then(o=>({archive_id:a.id,observation_id:o.id,content_version:1,round_number:1,request_id:uuid()}));};
  const ballot=await add('甲');
  assert.equal((await votingRecords(f.env,actor)).records[0].points,1);
  await assert.rejects(casts.recognize(ballot),{code:'ACTIVE_VOTE_REQUIRED'});
  await add('乙');await add('丙');
  assert.equal((await new PersonnelRecognition(f.env,actor,'web').summary({archive_id:ballot.archive_id})).eligible,true);
  assert.equal((await casts.recognize(ballot)).quota_remaining,1);
});

test('retracted observations are excluded at settlement, restorations are dated, and the next month uses the settled balance',async t=>{
  const f=fixture();t.after(f.close);
  const archive=await new Archives(f.env,f.actor,'web').create({type:'person',name:'归档样本',request_id:uuid()});
  const o=await new Observations(f.env,f.actor,'web').create({archive_id:archive.id,body:'一项有来源的工作记录',request_id:uuid()});
  const initial='2026-11-02T03:00:00.000Z';
  f.sqlite.prepare('UPDATE observations SET created_at=? WHERE id=?').run(initial,o.id);
  f.sqlite.prepare('UPDATE observation_versions SET created_at=? WHERE observation_id=?').run(initial,o.id);
  const points=async at=>(await personnelCredits(f.env.DB,f.actor.id,at)).filter(c=>c.kind==='observation').length;
  const change=(kind,at)=>f.sqlite.prepare("INSERT INTO archive_events(id,archive_id,actor_id,source,kind,observation_id,created_at) VALUES(?,?,?,'web',?,?,?)")
    .run(uuid(),archive.id,f.actor.id,kind,o.id,at);
  change('observation.deleted','2026-11-03T03:00:00.000Z');
  assert.equal(await points(initial),1);
  assert.equal(await points('2026-12-05T15:59:59.999Z'),0);
  change('observation.restored','2026-11-28T04:00:00.000Z');
  assert.equal(await points('2026-11-27T16:00:00.000Z'),0);
  assert.equal(await points('2026-11-30T15:59:59.999Z'),1);
  change('observation.deleted','2026-11-30T16:00:00.000Z');
  assert.equal(await points('2026-12-05T15:59:59.999Z'),1);
});
