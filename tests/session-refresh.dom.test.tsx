import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {loginAndConfirm,readSession,watchSession} from '../app/client/session-refresh';
import {api,ApiError} from '../app/client/api';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const unauthorized=()=>Response.json({error:{code:'UNAUTHENTICATED'}},{status:401});
const unavailable=()=>Response.json({error:{code:'TEMPORARY_FAILURE'}},{status:503});

test('restored pages recheck uncached sessions; expired, transient and superseded responses stay distinct',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const dom=new JSDOM('',{url:'https://example.invalid',pretendToBeVisual:true}),w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document});
 const results:unknown[]=[],pending:((r:Response)=>void)[]=[],options:RequestInit[]=[];
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{options.push(init!);return await new Promise<Response>(resolve=>pending.push(resolve));};
 const restore=()=>{const e=new w.Event('pageshow');Object.defineProperty(e,'persisted',{value:true});w.dispatchEvent(e);};
 const record=(value:unknown)=>{results.push(value);};let stop=watchSession(record);
 try{
  restore();assert.equal(options[0].cache,'no-store');pending.shift()!(unauthorized());await flush();
  assert.deepEqual(results,[]);t.mock.timers.tick(1000);await flush();
  assert.equal(options[1].cache,'no-store');
  pending.shift()!(unauthorized());await flush();assert.deepEqual(results,[null]);
  restore();pending.shift()!(unavailable());await flush();t.mock.timers.tick(1000);await flush();
  pending.shift()!(unavailable());await flush();assert.deepEqual(results,[null]);
  restore();pending.shift()!(unauthorized());await flush();
  stop();t.mock.timers.tick(1000);await flush();assert.equal(pending.length,0);
  stop=watchSession(record);
  restore();const late=pending.shift()!;stop();stop=watchSession(record);restore();pending.shift()!(Response.json({member:{id:'new-session',version:1}}));await flush();late(Response.json({member:{id:'old-session',version:1}}));await flush();assert.deepEqual(results,[null,{id:'new-session',version:1}]);
 }finally{stop();globalThis.fetch=oldFetch;dom.window.close();}
});

test('login verifies the browser session before showing the workspace',async t=>{
 const responses:Response[]=[];
 const calls:string[]=[];
 t.mock.method(globalThis,'fetch',async (url:string)=>{
  calls.push(url);
  return responses.shift()!;
 });
 const success=()=>Response.json({member:{id:'fixture'}});
 responses.push(success(),success());
 assert.equal((await loginAndConfirm('fixture','example')).id,'fixture');
 assert.deepEqual(calls,['/api/auth/login','/api/auth/me']);
 calls.length=0;
 responses.push(success(),unauthorized(),success());
 assert.equal((await loginAndConfirm('fixture','example')).id,'fixture');
 assert.deepEqual(calls,['/api/auth/login','/api/auth/me','/api/auth/me']);
 responses.push(success(),unauthorized(),unauthorized());
 await assert.rejects(loginAndConfirm('fixture','example'),/Cookie/);
 responses.push(success(),unauthorized(),Response.json({member:{id:'someone-else'}}));
 await assert.rejects(loginAndConfirm('fixture','example'),/账号已变化/);
 responses.push(success(),unavailable(),unavailable());
 await assert.rejects(loginAndConfirm('fixture','example'),/暂时无法确认/);
 responses.push(Response.json({error:{code:'INVALID_LOGIN'}},{status:401}));
 await assert.rejects(loginAndConfirm('fixture','example'),(e:unknown)=>e instanceof ApiError&&e.code==='INVALID_LOGIN');
 assert.equal(calls.at(-1),'/api/auth/login');
});

test('session reads recover after one network failure and never retry anonymous 401 or forbidden results',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async ()=>{
  calls++;
  if(calls===1)throw new TypeError('Failed to fetch');
  if(calls===2)return Response.json({member:{id:'current'}});
  if(calls===3)return unauthorized();
  return Response.json({},{status:403});
 });
 assert.equal((await readSession()).id,'current');
 await assert.rejects(readSession({retryUnauthorized:false}),(e:unknown)=>e instanceof ApiError&&e.status===401);
 await assert.rejects(readSession(),(e:unknown)=>e instanceof ApiError&&e.status===403);
 assert.equal(calls,4);
});

test('parallel service failures share a session check and only a confirmed expiration signs out',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const dom=new JSDOM('',{url:'https://example.invalid',pretendToBeVisual:true});
 const w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document,Event:w.Event});
 const pending:((response:Response)=>void)[]=[],results:unknown[]=[];
 t.mock.method(globalThis,'fetch',async (url:string)=>url==='/api/auth/me'
   ? new Promise<Response>(resolve=>pending.push(resolve)):unauthorized());
 const stop=watchSession(m=>results.push(m));
 const fail=()=>assert.rejects(api('/notifications/summary'),(e:unknown)=>e instanceof ApiError&&e.status===401);
 try{
  await Promise.all([fail(),fail()]);
  assert.equal(pending.length,1);
  pending.shift()!(unauthorized());await flush();assert.deepEqual(results,[]);
  await fail();assert.equal(pending.length,0);
  t.mock.timers.tick(1000);await flush();assert.equal(pending.length,1);
  pending.shift()!(Response.json({member:{id:'current'}}));await flush();
  assert.deepEqual(results,[{id:'current'}]);
  await fail();pending.shift()!(unavailable());await flush();t.mock.timers.tick(1000);await flush();
  pending.shift()!(unavailable());await flush();
  assert.deepEqual(results,[{id:'current'}]);
  await fail();pending.shift()!(unauthorized());await flush();
  t.mock.timers.tick(1000);await flush();
  pending.shift()!(unauthorized());await flush();
  assert.deepEqual(results,[{id:'current'},null]);
  assert.equal(pending.length,0);
  await fail();stop();pending.shift()!(unauthorized());await flush();
  assert.deepEqual(results,[{id:'current'},null]);
 }finally{stop();w.close();}
});
