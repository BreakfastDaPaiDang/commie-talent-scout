import { ApiError, requestJson } from './api';

// Gift access can have a different identity from the main session.
// Scope retries by service and reconcile ambiguous writes against their own receipts.
export function receiptClient(service: 'catalog' | 'knowledge') {
  const attempts = new Map<string, string>();
  function read<T = unknown>(path: string, body?: unknown): Promise<T> {
    return requestJson(service, path, body);
  }
  async function write<T = unknown>(path: string, input: Record<string, unknown>): Promise<T> {
    const key = JSON.stringify([path, input]);
    const request_id = attempts.get(key) ?? crypto.randomUUID();
    attempts.set(key, request_id);
    try {
      const result = await read<T>(path, { ...input, request_id });
      attempts.delete(key);
      return result;
    } catch (error) {
      const receipt = await read<{ result: T | null }>('/requests/' + request_id).catch(() => null);
      if (receipt?.result != null) {
        attempts.delete(key);
        return receipt.result;
      }
      if (error instanceof ApiError && error.status < 500) attempts.delete(key);
      else if (service === 'catalog')
        throw Object.assign(error instanceof Error ? error : new Error(String(error)), { retryOnly: true });
      throw error;
    }
  }
  return { read, write };
}
