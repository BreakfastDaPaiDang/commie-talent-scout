export type Viewer = { id: string; role: 'admin' | 'member'; version: number };
type Preview = { viewer?: Viewer };
type Read = { path: string; controller: AbortController; result: Promise<Preview | undefined>; expires: number };
let pending: Read | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

// Hand a speculative GET to its destination once, only for the same viewer and filters.
export function discardFirstPage() {
  clearTimeout(timer);
  pending?.controller.abort();
  pending = undefined;
}

export function prepareFirstPage(path: string, fetchPage: (signal: AbortSignal) => Promise<Preview>) {
  if (pending?.path === path && pending.expires > Date.now()) return;
  discardFirstPage();
  const controller = new AbortController();
  const read = {
    path,
    controller,
    result: fetchPage(controller.signal).catch(() => undefined),
    expires: Date.now() + 5000,
  };
  pending = read;
  // Never abort a request after the view takes ownership of it.
  timer = setTimeout(discardFirstPage, 5000);
  void read.result.then(() => {
    if (pending !== read) return;
    read.expires = Date.now() + 750;
    clearTimeout(timer);
    timer = setTimeout(discardFirstPage, 750);
  });
}

export async function takeFirstPage<T>(path: string, viewer: Viewer, signal: AbortSignal): Promise<T | undefined> {
  const read = pending;
  if (!read) return;
  if (signal.aborted || read.path !== path || read.expires <= Date.now()) {
    discardFirstPage();
    return;
  }
  clearTimeout(timer);
  pending = undefined;
  const cancel = () => read.controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const result = await read.result;
    const actual = result?.viewer;
    if (actual && actual.id === viewer.id && actual.role === viewer.role && actual.version === viewer.version)
      return result as T;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
