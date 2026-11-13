import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
export const FILE_CHUNK_SIZE = 1024 * 1024;
export const MAX_FILE_SIZE = 100 * 1024 * 1024;
export const FILE_QUOTA = 1024 * 1024 * 1024;
export function cleanFilename(name: string) {
  return Array.from(name.normalize('NFKC').replace(/[\x00-\x1f\x7f/\\:<>"|?*\u202a-\u202e\u2066-\u2069]/g, '_').replace(/^\.+/, '').trim()).slice(0, 120).join('') || 'download';
}
export function detectMedia(data: Uint8Array): string {
  const ascii = (start: number, length: number) => Buffer.from(data.slice(start, start + length)).toString('ascii');
  if (data.length >= 8 && Buffer.from(data.slice(0, 8)).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 6) === 'GIF89a' || ascii(0, 6) === 'GIF87a') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  if (ascii(4, 4) === 'ftyp' && ['isom','iso2','mp41','mp42','avc1','M4V ','qt  '].includes(ascii(8, 4))) return 'video/mp4';
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3 && Buffer.from(data.slice(0, 512)).includes(Buffer.from('webm'))) return 'video/webm';
  return 'application/octet-stream';
}
export function encryptChunk(data: Uint8Array, key: Buffer, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  return { encrypted, iv, tag: cipher.getAuthTag() };
}
export function decryptChunk(encrypted: Uint8Array, key: Buffer, context: string, iv: Uint8Array, tag: Uint8Array) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(context)); decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}
export function byteRange(value: string | null, size: number) {
  if (!value) return { start: 0, end: size - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const suffix = !match[1];
  const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const end = suffix || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]));
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start <= end && start < size ? { start, end, partial: true } : null;
}
export async function boundedBody(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max) throw new Error('TOO_LARGE');
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = []; let size = 0;
  try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.length; if (size > max) { await reader.cancel(); throw new Error('TOO_LARGE'); } chunks.push(value); } }
  finally { reader.releaseLock(); }
  return Buffer.concat(chunks);
}
