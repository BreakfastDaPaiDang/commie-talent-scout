import { digest, type Actor } from '../types.ts';

// Always authenticate and project visible records before comparing the representation.
// The browser keeps the body in memory only. No shared or persistent HTTP caching.
export async function privatePage(request: Request, actor: Actor, page: object) {
  const body = JSON.stringify({ ...page, viewer: { id: actor.id, role: actor.role, version: actor.version } });
  const etag = 'W/"' + (await digest(body)) + '"';
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', ETag: etag };
  if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers });
}
