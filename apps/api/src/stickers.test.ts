import { describe, test, expect } from 'bun:test';
import { stickerSchema, suggestStickers, getSticker } from '@chat/contracts';
import { parseGiphySticker, searchGiphy } from '../../web/src/giphy';
import { Elysia } from 'elysia';
import { message, reaction } from './schemas';
const app = new Elysia({ normalize: false }).post('/message', ({ body }) => body, { body: message }).post('/reaction', ({ body }) => body, { body: reaction });
const post = (path: string, body: unknown) => app.handle(new Request(`http://localhost${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }));
describe('sticker suggestions and message boundaries', () => {
  test('recognizes mood text, emoji and Burmese without matching inside English words', () => {
    expect(suggestStickers('HEHE!!')[0]?.id).toBe('hehe');
    expect(suggestStickers('မင်္ဂလာပါ')[0]?.id).toBe('hello');
    expect(suggestStickers('❤️')[0]?.id).toBe('love');
    expect(suggestStickers('shell')).toEqual([]);
    expect(suggestStickers('')).toEqual([]);
    expect(getSticker('not-a-sticker')).toBeUndefined();
  });
  test('accepts local catalog IDs and provider IDs, rejects arbitrary URLs', () => {
    expect(stickerSchema.safeParse({ provider: 'gather', id: 'hehe' }).success).toBe(true);
    expect(stickerSchema.safeParse({ provider: 'gather', id: 'arbitrary' }).success).toBe(false);
    expect(stickerSchema.safeParse({ provider: 'giphy', id: 'abc123' }).success).toBe(true);
    expect(stickerSchema.safeParse({ provider: 'giphy', id: 'https://evil.example/a' }).success).toBe(false);
  });
  test('HTTP message boundary preserves sticker metadata and rejects injected fields', async () => {
    const input = { clientMessageId: crypto.randomUUID(), sticker: { provider: 'gather', id: 'hehe' } };
    expect((await post('/message', input)).status).toBe(200);
    expect((await post('/message', { ...input, sticker: { ...input.sticker, url: 'https://evil.example' } })).status).toBe(422);
    expect((await post('/message', { ...input, sticker: { provider: 'unknown', id: 'hehe' } })).status).toBe(422);
  });
  test('reaction boundary accepts supported emoji/removal and rejects custom content', async () => {
    expect((await post('/reaction', { emoji: '❤️' })).status).toBe(200);
    expect((await post('/reaction', { emoji: null })).status).toBe(200);
    expect((await post('/reaction', { emoji: '<script>' })).status).toBe(422);
    expect((await post('/reaction', { emoji: '❤️', userId: 'forged' })).status).toBe(422);
  });
  test('validates GIPHY media hosts and preserves returned URL parameters', () => {
    const url = 'https://media1.giphy.com/media/abc/100.webp?cid=test';
    const input = { id: 'abc123', title: 'hello', images: { fixed_height_small: { webp: url }, fixed_height_small_still: { url: 'https://media1.giphy.com/media/abc/100_s.gif' } } };
    expect(parseGiphySticker(input).url).toBe(url);
    expect(() => parseGiphySticker({ ...input, images: { ...input.images, fixed_height_small: { url: 'https://media1.giphy.com.evil.example/image' } } })).toThrow();
    expect(() => parseGiphySticker({ ...input, id: '../bad' })).toThrow();
  });
});

describe('optional GIPHY requests', () => {
  test('uses direct HTTPS, G rating and no credentials without changing a keyword', async () => {
    let requested: URL | undefined;
    let options: RequestInit | undefined;
    const item = { id: 'abc', images: { fixed_height_small: { url: 'https://media.giphy.com/media/abc/100.gif' }, fixed_height_small_still: { url: 'https://media.giphy.com/media/abc/100_s.gif' } } };
    const transport = (async (input: any, init: any) => { requested = new URL(input); options = init; return Response.json({ data: [item] }); });
    const result = await searchGiphy('hehe', new AbortController().signal, 'test-key', transport);
    expect(requested!.origin).toBe('https://api.giphy.com');
    expect(requested!.pathname).toBe('/v1/stickers/search');
    expect(requested!.searchParams.get('q')).toBe('hehe');
    expect(requested!.searchParams.get('rating')).toBe('g');
    expect(options!.credentials).toBe('omit');
    expect(options!.cache).toBe('no-store');
    expect(result).toHaveLength(1);
  });
  test('does not request without a key and handles provider failures', async () => {
    let calls = 0;
    const transport = (async () => { calls++; return new Response('', { status: 429 }); });
    expect(await searchGiphy('hehe', new AbortController().signal, '', transport)).toEqual([]);
    expect(calls).toBe(0);
    await expect(searchGiphy('hehe', new AbortController().signal, 'test-key', transport)).rejects.toThrow('unavailable');
  });
});
