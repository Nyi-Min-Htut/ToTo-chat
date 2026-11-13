import { describe, test, expect } from 'bun:test';
import { validVoice, MAX_VOICE_BYTES } from './voice-validation';
import { suggestExpressions } from '../../web/src/expressions';
describe('voice upload boundaries', () => {
  const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...new Array(20).fill(0)]);
  test('accepts supported container signatures with matching MIME', () => {
    expect(validVoice(webm, 'audio/webm')).toBe(true);
    expect(validVoice(new TextEncoder().encode('OggS000000000000'), 'audio/ogg')).toBe(true);
    expect(validVoice(new TextEncoder().encode('0000ftyp00000000'), 'audio/mp4')).toBe(true);
  });
  test('rejects empty, oversized, mismatched and active content', () => {
    expect(validVoice(new Uint8Array(), 'audio/webm')).toBe(false);
    expect(validVoice(new Uint8Array(MAX_VOICE_BYTES + 1), 'audio/webm')).toBe(false);
    expect(validVoice(webm, 'audio/mp4')).toBe(false);
    expect(validVoice(webm, 'text/html')).toBe(false);
    expect(validVoice(new TextEncoder().encode('<script>alert(1)</script>'), 'audio/webm')).toBe(false);
  });
});
describe('contextual emoji suggestions', () => {
  test('matches recent words with punctuation and case', () => {
    expect(suggestExpressions('HEHE!!')?.emoji).toContain('😂');
    expect(suggestExpressions('sending love ❤️')?.emoji).toContain('❤️');
  });
  test('does not match inside other words or distant context', () => {
    expect(suggestExpressions('this is a shell')).toBeUndefined();
    expect(suggestExpressions('hehe one two three four five')).toBeUndefined();
    expect(suggestExpressions('')).toBeUndefined();
  });
});
