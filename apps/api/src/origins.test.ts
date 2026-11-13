import { test, expect } from 'bun:test';
import { allowedOrigins } from './origins';
test('LAN development allows the configured address and explicit loopback aliases on the same port', () => {
  const origins = allowedOrigins('http://192.168.1.20:3000', true);
  for (const origin of ['http://192.168.1.20:3000', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) expect(origins.has(origin)).toBe(true);
  for (const origin of ['http://evil.example:3000', 'http://localhost:4000', 'http://localhost.evil.example:3000', 'null', 'https://localhost:3000']) expect(origins.has(origin)).toBe(false);
});
test('production never expands the configured origin to development aliases', () => {
  const origins = allowedOrigins('https://chat.example.com', false);
  expect([...origins]).toEqual(['https://chat.example.com']);
  expect(origins.has('http://localhost:3000')).toBe(false);
  expect(origins.has('https://127.0.0.1')).toBe(false);
});
