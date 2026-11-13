export type GiphySticker = { id: string; title: string; url: string; still: string };
export const giphyKey = import.meta.env.VITE_GIPHY_API_KEY ?? '';
const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9]{1,80}$/.test(value);
const validMedia = (value: unknown): value is string => typeof value === 'string' && /^https:\/\/(?:media\d*|i)\.giphy\.com\//.test(value);
export function parseGiphySticker(item: any): GiphySticker {
  const image = item?.images?.fixed_height_small;
  const still = item?.images?.fixed_height_small_still?.url;
  const url = image?.webp || image?.url;
  if (!validId(item?.id) || !validMedia(url) || !validMedia(still)) throw new Error('Sticker service returned an unexpected response.');
  return { id: item.id, title: typeof item.title === 'string' ? item.title.slice(0, 120) : 'GIPHY sticker', url, still };
}
export async function searchGiphy(keyword: string, signal: AbortSignal, key = giphyKey, transport: (input: URL, init: RequestInit) => Promise<Response> = fetch): Promise<GiphySticker[]> {
  if (!key || !keyword) return [];
  const url = new URL('https://api.giphy.com/v1/stickers/search');
  url.search = new URLSearchParams({ api_key: key, q: keyword.slice(0, 50), limit: '6', rating: 'g', lang: 'en' }).toString();
  const response = await transport(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!response.ok) throw new Error('Online stickers are unavailable. Your built-in stickers still work.');
  const body = await response.json();
  if (!Array.isArray(body.data) || body.data.length > 6) throw new Error('Unexpected sticker response.');
  return body.data.map(parseGiphySticker);
}
export async function loadGiphy(id: string, signal: AbortSignal, key = giphyKey, transport: (input: URL, init: RequestInit) => Promise<Response> = fetch): Promise<GiphySticker> {
  if (!validId(id) || !key) throw new Error('Online sticker preview is unavailable.');
  const url = new URL(`https://api.giphy.com/v1/gifs/${id}`);
  url.searchParams.set('api_key', key);
  const response = await transport(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!response.ok) throw new Error('This sticker is unavailable.');
  return parseGiphySticker((await response.json()).data);
}
