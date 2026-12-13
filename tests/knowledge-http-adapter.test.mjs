import test from 'node:test';
import assert from 'node:assert/strict';
import {registerKnowledgeTools, knowledgeToolNames} from '../app/server/mcp-knowledge.ts';

const id = '6f4ca9ec-bb3c-41c8-90df-52a12484765f';

function fixture(respond) {
  const handlers = new Map(), requests = [];
  const env = {
    APP_ORIGIN: 'https://site.example',
    CATALOG_ORIGIN: 'https://knowledge.example',
    CATALOG: {
      async fetch(request) {
        requests.push(request);
        return Response.json(respond(request));
      },
    },
  };
  const server = {
    registerTool(name, {inputSchema}, run) {
      handlers.set(name, input => run(inputSchema.parse(input)));
    },
  };
  registerKnowledgeTools(server, env, {catalog_headers:{}}, action => action());
  assert.deepEqual([...handlers.keys()], knowledgeToolNames);
  assert.equal(requests.length, 0);
  return {requests, call:(name,args)=>handlers.get(name)(args)};
}

test('knowledge adapter keeps repeated filters, pinned versions and the main site link', async()=>{
  const {requests,call} = fixture(request => new URL(request.url).pathname.endsWith('/documents')
    ? {documents:[],branch:{id:'main'},reference_context:'main'}
    : {document:{id:'v1',document_id:id},reference_context:'main'});
  await call('knowledge_documents',{scope_ids:['org','hr']});
  assert.deepEqual(new URL(requests[0].url).searchParams.getAll('scope_ids'), ['org','hr']);
  const result = await call('knowledge_document',{id,version_id:'v1'});
  assert.equal(new URL(result.document.reference_url).origin,'https://site.example');
  assert.equal(new URL(requests[1].url).searchParams.get('version_id'),'v1');
  assert.equal(requests[1].headers.get('X-Knowledge-MCP'),'1');
  assert.equal(requests[1].method,'GET');
  await assert.rejects(call('knowledge_document',{id,version_id:'v2'}),{code:'KNOWLEDGE_VERSION_UNAVAILABLE'});
});

test('knowledge writes keep request identity and receipt lookup unwraps exactly once', async()=>{
  const {requests,call}=fixture(request=>request.method==='POST'?{id:'branch'}:{result:{id:'branch'}});
  await call('knowledge_create_branch',{request_id:id,name:'demo',visibility:'private'});
  assert.equal(requests[0].method,'POST');
  assert.equal(new URL(requests[0].url).pathname,'/api/knowledge-workspace/branches');
  assert.equal((await requests[0].json()).request_id,id);
  assert.deepEqual(await call('knowledge_request',{request_id:id}),{result:{id:'branch'}});
  assert.equal(new URL(requests[1].url).pathname,'/api/knowledge-workspace/requests/'+id);
  assert.equal(requests[1].method,'GET');
});
