// Only an authenticated 304 can reuse a body. Never serve it on network failure.
type Entry = { etag: string; body: unknown; expires: number };
const pages = new Map<string, Entry>();
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function clearPageBodies() {
  revision++;
  clearTimeout(timer);
  pages.clear();
}

export function pageValidator(path: string) {
  const previous = pages.get(path);
  const current = previous && previous.expires > Date.now() ? previous : undefined;
  const version = revision;
  return {
    current,
    remember(response: Response, body: unknown) {
      const etag = response.headers.get('etag');
      if (version !== revision || !etag) return;
      pages.delete(path);
      if (pages.size >= 4) pages.delete(pages.keys().next().value!);
      pages.set(path, { etag, body, expires: Date.now() + 30_000 });
      clearTimeout(timer);
      timer = setTimeout(clearPageBodies, 30_000);
    },
  };
}
