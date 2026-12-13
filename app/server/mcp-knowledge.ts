import type { McpServer } from '@modelcontextprotocol/server';
import type { Actor, Env } from './types.ts';
import { Failure } from './types.ts';
import type { McpReply } from './mcp-members.ts';
import { catalogOrigin } from './catalog-bridge.ts';
import { workspaceGuide, workspaceTools, type WorkspaceOperations } from '../../knowledge/src/workspace-tools.ts';

function withQuery(path: string, input: unknown) {
  if (!input || typeof input !== 'object') throw new Failure(400, 'INVALID_INPUT', '缺少查询参数');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, String(item));
  }
  return path + '?' + params;
}
type RequestWorkspace = <T>(path: string, body?: unknown, expectedVersion?: string) => Promise<T>;

// The HTTP adapter and the in-process knowledge worker implement the same operations.
function toolsFor(request: RequestWorkspace, frontendUrl: (path: string) => string) {
  const operations: WorkspaceOperations = {
    branches: () => request('/branches'),
    list: (input) => request(withQuery('/documents', input)),
    readingScopes: (input) => request(withQuery('/reading-scopes', input)),
    readingDefaults: () => request('/reading-defaults'),
    get: (branch_id, id, version_id) =>
      request(withQuery('/documents/' + id, { branch_id, version_id }), undefined, version_id),
    diff: (branch_id) => request(withQuery('/diff', { branch_id })),
    mergeRequests: () => request('/merges'),
    issues: (offset) => request(withQuery('/issues', { offset })),
    comments: (query) => request(withQuery('/comments', query)),
    history: (branch_id, offset) => request(withQuery('/history', { branch_id, offset })),
    receipt: async (id) =>
      (await request<{ result: Awaited<ReturnType<WorkspaceOperations['receipt']>> }>('/requests/' + id)).result,
    setReadingDefaults: (input) => request('/reading-defaults', input),
    submitReview: (input) => request('/reviews', input),
    withdrawReview: (input) => request('/reviews/withdraw', input),
    editCategory: (input) => request('/categories', input),
    issueFromComment: (input) => request('/issues/from-comment', input),
    createBranch: (input) => request('/branches', input),
    shareBranch: (input) => request('/branches/share', input),
    deleteBranch: (input) => request('/branches/delete', input),
    save: (input) => request('/documents', input),
    remove: (input) => request('/documents/remove', input),
    defineCategory: (input) => request('/categories/definition', input),
    propose: (input) => request('/merges', input),
    approve: (input) => request('/merges/approve', input),
    accept: (input) => request('/merges/accept', input),
    resolveConflict: (input) => request('/branches/resolve', input),
    createIssue: (input) => request('/issues', input),
    setIssueState: (input) => request('/issues/state', input),
    comment: (input) => request('/comments', input),
  };
  return workspaceTools(operations, frontendUrl);
}
export const knowledgeToolNames = toolsFor(
    async () => {
      throw new Error('Tool discovery cannot execute commands');
    },
    (path) => path,
  ).map((t) => t.name),
  knowledgeGuides = workspaceGuide;
export function registerKnowledgeTools(server: McpServer, env: Env, actor: Actor, reply: McpReply) {
  const tools = toolsFor(
    async <T>(path: string, body?: unknown, expectedVersion?: string) => {
      if (!env.CATALOG) throw new Failure(503, 'KNOWLEDGE_UNAVAILABLE', '知识服务暂不可用');
      const origin = catalogOrigin(env),
        write = body !== undefined,
        headers = new Headers(actor.catalog_headers);
      headers.set('Origin', origin);
      headers.set('X-Knowledge-MCP', '1');
      if (write) headers.set('Content-Type', 'application/json');
      let response: Response;
      try {
        response = await env.CATALOG.fetch(
          new Request(origin + '/api/knowledge-workspace' + path, {
            method: write ? 'POST' : 'GET',
            headers,
            body: write ? JSON.stringify(body) : undefined,
            redirect: 'manual',
            signal: AbortSignal.timeout(30000),
          }),
        );
      } catch {
        throw new Failure(503, 'KNOWLEDGE_UNAVAILABLE', '知识服务暂不可用，请先查询原请求结果');
      }
      const data = (await response.json()) as T & {
        error?: { code?: string; message?: string };
        document?: { id: string };
      };
      if (!response.ok)
        throw new Failure(
          response.status,
          String(data.error?.code ?? 'KNOWLEDGE_UNAVAILABLE'),
          String(data.error?.message ?? '知识操作未完成'),
        );
      if (expectedVersion !== undefined && data.document?.id !== expectedVersion)
        throw new Failure(503, 'KNOWLEDGE_VERSION_UNAVAILABLE', '暂时无法读取所选文档版本');
      return data;
    },
    (path) => new URL(path, env.APP_ORIGIN).href,
  );
  for (const tool of tools)
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.schema,
        annotations: {
          readOnlyHint: !tool.write,
          destructiveHint: tool.name === 'knowledge_delete_branch',
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      (args: unknown) =>
        reply(
          async () => tool.run(args),
          (r) => ({ id: r.id ?? null }),
        ),
    );
}
