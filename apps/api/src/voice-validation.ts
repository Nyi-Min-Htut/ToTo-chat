export const MAX_VOICE_BYTES = 2 * 1024 * 1024;
export function validVoice(data: Uint8Array, mime: string) {
  if (data.length < 12 || data.length > MAX_VOICE_BYTES) return false;
  const ascii = (start: number, length: number) => String.fromCharCode(...data.slice(start, start + length));
  return (mime === 'audio/webm' && data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3)
    || (mime === 'audio/ogg' && ascii(0, 4) === 'OggS')
    || (mime === 'audio/mp4' && ascii(4, 4) === 'ftyp');
}
