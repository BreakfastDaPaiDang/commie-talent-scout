import { clearPageBodies, pageValidator } from './page-bodies';
import { discardFirstPage, type Viewer } from './first-page';
export type Member = Viewer & {
  identity_kind?: 'human' | 'service';
  username: string;
  name: string;
  must_change_password: boolean;
  qq: string | null;
  avatar_id: string | null;
};
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export const sessionCheckEvent = 'cts-session-check';
const services = {
  main: { base: '/api', code: 'UNKNOWN', message: '服务暂时不可用' },
  catalog: { base: '/api/catalog', code: 'CATALOG_ERROR', message: '暂时无法读取资源' },
  knowledge: { base: '/api/knowledge-workspace', code: 'KNOWLEDGE_ERROR', message: '知识库暂不可用' },
};

export function api<T = unknown>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return requestJson('main', path, body, signal);
}

export async function requestJson<T = unknown>(
  service: keyof typeof services,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  pageRead?: 'preload' | 'revalidate',
): Promise<T> {
  if (body !== undefined) {
    discardFirstPage();
    clearPageBodies();
  }
  const validator = pageRead && service === 'main' && body === undefined ? pageValidator(path) : undefined;
  const { base, code, message } = services[service];
  const response = await fetch(base + path, {
    signal,
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: validator?.current
      ? { 'If-None-Match': validator.current.etag }
      : body === undefined
        ? {}
        : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 304 && validator?.current) return validator.current.body as T;
  if (response.status === 401 || response.status === 403) clearPageBodies();
  const data = (await response.json()) as T & { error?: { code?: string; message?: string } };
  if (!response.ok) {
    // A secondary service or an earlier request can fail while the current session is valid.
    if (
      pageRead !== 'preload' &&
      service === 'main' &&
      response.status === 401 &&
      path !== '/auth/login' &&
      path !== '/auth/me'
    )
      window.dispatchEvent(new Event(sessionCheckEvent));
    throw new ApiError(response.status, data.error?.code ?? code, data.error?.message ?? message);
  }
  if (!signal?.aborted) validator?.remember(response, data);
  return data;
}
