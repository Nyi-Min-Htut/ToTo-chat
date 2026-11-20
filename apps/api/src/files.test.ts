import { describe, test, expect } from 'bun:test';
import { randomBytes } from 'node:crypto';
import { byteRange, encryptChunk, decryptChunk, detectMedia, cleanFilename, boundedBody } from './file-utils';
describe('encrypted attachment boundaries', () => {
  test('round trips encrypted chunks with unique nonces and rejects tampering/context swaps', () => {
    const key = randomBytes(32), data = Buffer.from('private file contents');
    const a = encryptChunk(data, key, 'file:0'), b = encryptChunk(data, key, 'file:0');
    expect(a.iv.equals(b.iv)).toBe(false);
    expect(a.encrypted.includes(data)).toBe(false);
    expect(decryptChunk(a.encrypted, key, 'file:0', a.iv, a.tag)).toEqual(data);
    expect(() => decryptChunk(a.encrypted, key, 'file:1', a.iv, a.tag)).toThrow();
    const damaged = Buffer.from(a.encrypted); damaged[0] = damaged[0]! ^ 1;
    expect(() => decryptChunk(damaged, key, 'file:0', a.iv, a.tag)).toThrow();
    expect(() => decryptChunk(a.encrypted, randomBytes(32), 'file:0', a.iv, a.tag)).toThrow();
  });
  test('supports exact, open and suffix ranges and rejects malformed/multipart/out-of-bounds ranges', () => {
    expect(byteRange(null, 100)).toEqual({ start: 0, end: 99, partial: false });
    expect(byteRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19, partial: true });
    expect(byteRange('bytes=90-', 100)).toEqual({ start: 90, end: 99, partial: true });
    expect(byteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99, partial: true });
    for (const value of ['bytes=100-', 'bytes=-0', 'bytes=20-10', 'bytes=0-1,3-4', 'garbage', 'bytes=-']) expect(byteRange(value, 100)).toBeNull();
  });
  test('sniffs supported previews and treats scripts/unknown data as downloads', () => {
    expect(detectMedia(Uint8Array.from([137,80,78,71,13,10,26,10]))).toBe('image/png');
    expect(detectMedia(Buffer.from('0000ftypmp42'))).toBe('video/mp4');
    expect(detectMedia(Buffer.from('<svg onload="alert(1)"></svg>'))).toBe('application/octet-stream');
    expect(detectMedia(Buffer.from('<html>pretend jpg</html>'))).toBe('application/octet-stream');
  });
  test('sanitizes paths, controls and bidi names without breaking Unicode encoding', () => {
    expect(cleanFilename('../evil\r\nname.exe')).not.toMatch(/[\/\r\n]/);
    expect(cleanFilename('')).toBe('download');
    expect(() => encodeURIComponent(cleanFilename('a'.repeat(119) + '😊'))).not.toThrow();
    expect(cleanFilename('safe\u202efile.txt')).not.toContain('\u202e');
  });
  test('bounds streamed data without trusting Content-Length', async () => {
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(5)); controller.enqueue(new Uint8Array(5)); controller.close(); } });
    await expect(boundedBody(new Request('http://localhost', { method: 'POST', body }), 8)).rejects.toThrow('TOO_LARGE');
    expect(await boundedBody(new Request('http://localhost', { method: 'POST', body: 'hello' }), 8)).toEqual(Buffer.from('hello'));
  });
  test('combines fragmented bodies without keeping unused bytes or losing data past the size hint', async () => {
    const body = new ReadableStream({
      start(controller) {
        const first = Uint8Array.of(0, 1, 2, 0);
        controller.enqueue(first.subarray(1, 3));
        controller.enqueue(Uint8Array.of(3));
        controller.enqueue(Uint8Array.of(4, 5, 6));
        controller.close();
      },
    });
    const request = new Request('http://localhost', { method: 'POST', body });
    expect(await boundedBody(request, 8, 4)).toEqual(Buffer.from([1, 2, 3, 4, 5, 6]));
  });
});
