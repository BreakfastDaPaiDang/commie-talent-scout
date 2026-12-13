import {Hono} from 'hono';
import {z} from 'zod';
import {catalogIdentity} from './catalog-auth.ts';
import {KnowledgeWorkspace} from './workspace.ts';
import {key} from './workspace-schemas.ts';
import type {Env} from './types.ts';

export const workspaceApp=new Hono<{Bindings:Env;Variables:{workspace:KnowledgeWorkspace}}>();
workspaceApp.use('*',async(c,next)=>{
 const actor=await catalogIdentity(c.req.raw,c.env);
 const showPendingTags=!c.req.header('Authorization')&&c.req.header('X-Knowledge-MCP')!=='1';
 c.set('workspace',new KnowledgeWorkspace(c.env.KNOWLEDGE_DB,actor,undefined,showPendingTags));await next();
});
const branch=(value:string|undefined)=>z.string().min(1).max(180).default('main').parse(value);
const offset=(value:string|undefined)=>z.coerce.number().int().min(0).default(0).parse(value);
const review = {review_id: z.uuid().optional(), head_id: z.string().min(1).max(180).optional()};
const exactReview = (target: {document_id?: string; branch_id?: string; review_id?: string; head_id?: string}) =>
  (!target.review_id && !target.head_id) || !!(target.document_id && target.branch_id && target.review_id && target.head_id);
const commentsQuery = z.object({
  branch_id: z.string().min(1).max(180).optional(), document_id: z.uuid().optional(),
  category_id: z.uuid().optional(), issue_id: z.uuid().optional(), ...review,
  annotations: z.literal('1').transform(() => true).optional(), offset: z.coerce.number().int().min(0).optional(),
}).strict().refine(exactReview, '请选择具体候选版本');
const activityQuery = z.object({
  branch_id: z.string().min(1).max(180).default('main'), document_id: z.uuid(), ...review,
  cursor: z.string().max(400).optional(),
}).strict().refine(exactReview, '请选择具体候选版本');
workspaceApp.get('/branches',async c=>c.json(await c.get('workspace').branches()));
workspaceApp.get('/documents',async c=>{
  const {all_scopes, ...params} = c.req.query();
  const query = {
    ...params,
    any_tag_ids: c.req.queries('any_tag_ids'),
    scope_ids: c.req.queries('scope_ids'),
    all_scopes: all_scopes === undefined ? undefined : z.enum(['true', 'false']).parse(all_scopes) === 'true'
  };
  return c.json(await c.get('workspace').list(query, c.req.header('X-Knowledge-MCP') === '1'));
});
workspaceApp.get('/reading-scopes',async c=>c.json(await c.get('workspace').readingScopes(c.req.query())));
workspaceApp.get('/reading-defaults',async c=>c.json(await c.get('workspace').readingDefaults()));
workspaceApp.get('/documents/:id',async c=>c.json(await c.get('workspace').get(
  branch(c.req.query('branch_id')), c.req.param('id'), key.optional().parse(c.req.query('version_id')),
)));
workspaceApp.get('/tag-proposals',async c=>c.json(await c.get('workspace').tagProposals()));
workspaceApp.get('/tag-proposals/:id',async c=>c.json({proposal:await c.get('workspace').tagProposal(c.req.param('id'))}));
workspaceApp.get('/categories',async c=>c.json(await c.get('workspace').categories(branch(c.req.query('branch_id')))));
workspaceApp.get('/diff',async c=>c.json(await c.get('workspace').diff(branch(c.req.query('branch_id')))));
workspaceApp.get('/merges',async c=>c.json(await c.get('workspace').mergeRequests(z.string().trim().max(100).default('').parse(c.req.query('search')))));
workspaceApp.get('/issues',async c=>c.json(await c.get('workspace').issues(offset(c.req.query('offset')))));
workspaceApp.get('/issues/:id',async c=>c.json({issue:await c.get('workspace').issue(c.req.param('id'))}));
workspaceApp.get('/comments',async c=>c.json(await c.get('workspace').comments(commentsQuery.parse(c.req.query()))));
workspaceApp.get('/activity',async c=>{
  const {cursor, ...target} = activityQuery.parse(c.req.query());
  return c.json(await c.get('workspace').documentActivity(target, cursor));
});
workspaceApp.get('/history',async c=>c.json(await c.get('workspace').history(branch(c.req.query('branch_id')),offset(c.req.query('offset')))));
workspaceApp.get('/history/:id',async c=>c.json(await c.get('workspace').commitDetail(
  branch(c.req.query('branch_id')),c.req.param('id'),z.uuid().optional().parse(c.req.query('document_id')),
)));
workspaceApp.get('/requests/:id',async c=>c.json({result:await c.get('workspace').receipt(c.req.param('id'))}));
const commands={
 '/reviews/withdraw':'withdrawReview','/tag-proposals/withdraw':'withdrawTag','/tag-drafts/save':'saveTagDraft',
 '/reading-defaults':'setReadingDefaults',
 '/branches':'createBranch','/branches/share':'shareBranch','/branches/delete':'deleteBranch','/documents':'save','/documents/remove':'remove',
 '/tag-proposals/approve':'approveTag','/categories/definition':'defineCategory','/categories':'editCategory','/reviews':'submitReview','/issues/from-comment':'issueFromComment','/merges':'propose','/merges/approve':'approve','/merges/accept':'accept',
 '/branches/resolve':'resolveConflict','/issues':'createIssue','/issues/state':'setIssueState','/comments':'comment',
} as const;
for(const [path,method] of Object.entries(commands))workspaceApp.post(path,async c=>c.json(await c.get('workspace')[method](await c.req.json())));
