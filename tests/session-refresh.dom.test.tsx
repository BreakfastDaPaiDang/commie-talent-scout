import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {loginAndConfirm,watchSession} from '../app/client/session-refresh';
import {api,ApiError} from '../app/client/api';

test('restored pages recheck uncached sessions; expired, transient and superseded responses stay distinct',async()=>{
 const dom=new JSDOM('',{url:'https://example.invalid',pretendToBeVisual:true}),w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document});
 const results:unknown[]=[],pending:((r:Response)=>void)[]=[],options:RequestInit[]=[];
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async(_url,init)=>{options.push(init!);return await new Promise<Response>(resolve=>pending.push(resolve));};
 const restore=()=>{const e=new w.Event('pageshow');Object.defineProperty(e,'persisted',{value:true});w.dispatchEvent(e);};
 const flush=()=>new Promise(resolve=>setTimeout(resolve,0));const record=(value:unknown)=>{results.push(value);};let stop=watchSession(record);
 try{
  restore();assert.equal(options[0].cache,'no-store');pending.shift()!(Response.json({error:{code:'UNAUTHENTICATED'}},{status:401}));await flush();assert.deepEqual(results,[null]);
  restore();pending.shift()!(Response.json({error:{code:'TEMPORARY_FAILURE'}},{status:503}));await flush();assert.deepEqual(results,[null]);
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
 const unauthorized=()=>Response.json({error:{code:'UNAUTHENTICATED'}},{status:401});
 responses.push(success(),success());
 assert.equal((await loginAndConfirm('fixture','example')).id,'fixture');
 assert.deepEqual(calls,['/api/auth/login','/api/auth/me']);
 responses.push(success(),unauthorized());
 await assert.rejects(loginAndConfirm('fixture','example'),/Cookie/);
 responses.push(success(),Response.json({member:{id:'someone-else'}}));
 await assert.rejects(loginAndConfirm('fixture','example'),/账号已变化/);
 responses.push(success(),Response.json({},{status:503}));
 await assert.rejects(loginAndConfirm('fixture','example'),/暂时无法确认/);
 responses.push(Response.json({error:{code:'INVALID_LOGIN'}},{status:401}));
 await assert.rejects(loginAndConfirm('fixture','example'),(e:unknown)=>e instanceof ApiError&&e.code==='INVALID_LOGIN');
 assert.equal(calls.at(-1),'/api/auth/login');
});

test('parallel service failures share a session check and only a confirmed expiration signs out',async t=>{
 const dom=new JSDOM('',{url:'https://example.invalid',pretendToBeVisual:true});
 const w=dom.window;
 Object.assign(globalThis,{window:w,document:w.document,Event:w.Event});
 const pending:((response:Response)=>void)[]=[],results:unknown[]=[];
 const unauthorized=()=>Response.json({error:{code:'UNAUTHENTICATED'}},{status:401});
 t.mock.method(globalThis,'fetch',async (url:string)=>url==='/api/auth/me'
   ? new Promise<Response>(resolve=>pending.push(resolve)):unauthorized());
 const stop=watchSession(m=>results.push(m));
 const fail=()=>assert.rejects(api('/notifications/summary'),(e:unknown)=>e instanceof ApiError&&e.status===401);
 const flush=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
  await Promise.all([fail(),fail()]);
  assert.equal(pending.length,1);
  pending.shift()!(Response.json({member:{id:'current'}}));await flush();
  assert.deepEqual(results,[{id:'current'}]);
  await fail();pending.shift()!(Response.json({},{status:503}));await flush();
  assert.deepEqual(results,[{id:'current'}]);
  await fail();pending.shift()!(unauthorized());await flush();
  assert.deepEqual(results,[{id:'current'},null]);
  assert.equal(pending.length,0);
  await fail();stop();pending.shift()!(unauthorized());await flush();
  assert.deepEqual(results,[{id:'current'},null]);
 }finally{stop();w.close();}
});
