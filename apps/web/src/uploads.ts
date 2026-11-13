import { api, refreshSession, ApiError } from './api';
import { uploadResponseSchema, messageResponseSchema, type Message } from '@chat/contracts';
export const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;
export function fileSize(size: number) { return size === 0 ? '0 KB' : size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`; }
async function chunkRequest(path: string, blob: Blob, signal: AbortSignal, progress: (bytes: number) => void) {
  const hash = globalThis.crypto?.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(byte => byte.toString(16).padStart(2, '0')).join('') : '';
  function attempt(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) { reject(new DOMException('Upload paused', 'AbortError')); return; }
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api${path}`); xhr.withCredentials = true; xhr.timeout = 120000;
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      if (hash) xhr.setRequestHeader('X-Chunk-Sha256', hash);
      const abort = () => xhr.abort(); signal.addEventListener('abort', abort, { once: true });
      const clean = () => signal.removeEventListener('abort', abort);
      xhr.upload.onprogress = event => progress(event.loaded);
      xhr.onload = () => {
        clean(); let body: any;
        try { body = JSON.parse(xhr.responseText); } catch { /* HTML proxy failures must not leak into UI. */ }
        if (xhr.status >= 200 && xhr.status < 300 && body?.ok === true) resolve();
        else reject(new ApiError(typeof body?.error === 'string' ? body.error : 'Upload interrupted. Retry to resume.', xhr.status));
      };
      xhr.onerror = () => { clean(); reject(new Error('Connection lost. Retry to resume your upload.')); };
      xhr.ontimeout = () => { clean(); reject(new Error('Upload timed out. Retry to resume.')); };
      xhr.onabort = () => { clean(); reject(new DOMException('Upload paused', 'AbortError')); };
      xhr.send(blob);
    });
  }
  try { await attempt(); }
  catch (error) { if (error instanceof ApiError && error.status === 401 && !signal.aborted && await refreshSession()) await attempt(); else throw error; }
}
export async function uploadFile(conversationId: string, file: File, clientMessageId: string, signal: AbortSignal, progress: (bytes: number, stage: string) => void, onSession?: (id: string) => void): Promise<Message> {
  if (!file.size || file.size > MAX_UPLOAD_SIZE) throw new Error('Choose a nonempty file up to 100 MB.');
  const requestSignal = () => AbortSignal.any([signal, AbortSignal.timeout(20000)]);
  const session = await api(`/conversations/${conversationId}/uploads`, { method: 'POST', body: JSON.stringify({ name: file.name, size: file.size, clientMessageId }), signal: requestSignal() }, uploadResponseSchema);
  onSession?.(session.id);
  if (session.chunkSize > 2 * 1024 * 1024 || session.chunkSize < 64 * 1024) throw new Error('Unexpected upload configuration.');
  const received = new Set(session.received);
  let complete = [...received].reduce((sum, index) => sum + Math.max(0, Math.min(session.chunkSize, file.size - index * session.chunkSize)), 0);
  progress(complete, 'Uploading');
  if (session.status === 'uploading') {
    const todo = Array.from({ length: Math.ceil(file.size / session.chunkSize) }, (_, index) => index).filter(index => !received.has(index));
    const inflight = new Map<number, number>();
    const batch = new AbortController();
    const chunkSignal = AbortSignal.any([signal, batch.signal]);
    let cursor = 0;
    const report = () => progress(Math.min(file.size, complete + [...inflight.values()].reduce((sum, value) => sum + value, 0)), 'Uploading');
    async function worker() {
      while (cursor < todo.length) {
        const index = todo[cursor++]!;
        const blob = file.slice(index * session.chunkSize, Math.min(file.size, (index + 1) * session.chunkSize));
        await chunkRequest(`/uploads/${session.id}/chunks/${index}`, blob, chunkSignal, bytes => { inflight.set(index, bytes); report(); });
        inflight.delete(index); complete += blob.size; report();
      }
    }
    const workers = [worker(), worker()];
    try { await Promise.all(workers); }
    catch (error) { batch.abort(); await Promise.allSettled(workers); throw error; }
  }
  progress(file.size, 'Finishing');
  return api(`/uploads/${session.id}/complete`, { method: 'POST', signal: requestSignal() }, messageResponseSchema);
}
