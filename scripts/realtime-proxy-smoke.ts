// Real Elysia/JWT/WebSocket with isolated in-memory database fixtures.
// Runs separately so module mocks cannot affect unit tests or the developer's API.
import { mock } from 'bun:test';
import { createRequire } from 'node:module';
import { delimiter, dirname } from 'node:path';
import { MESSAGE_RETENTION_MS } from '../packages/contracts/src/index';
const combined = process.argv.includes('--combined');
const production = combined || process.argv.includes('--production');
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { MongoNetworkError, ObjectId } = await import(requireApi.resolve('mongodb'));
const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('probe') });
const port = probe.port!; await probe.stop(true);
Object.assign(process.env, {
  NODE_ENV: production ? 'production' : 'development',
  FRONTEND_URL: production ? 'https://chat.example.test' : `http://192.0.2.10:${port}`,
  FILE_ENCRYPTION_KEY: '01'.repeat(32),
  MONGODB_URI: 'mongodb://127.0.0.1:1/unused',
  JWT_ACCESS_SECRET: 'isolated-websocket-access-key-at-least-32',
  JWT_REFRESH_SECRET: 'isolated-websocket-refresh-key-at-least-32',
});
const account = { _id: new ObjectId(), username: 'fixture', email: 'fixture@example.com', displayName: 'Fixture', avatarUrl: null, bio: null, role: 'user', isActive: true, createdAt: new Date() };
let session: any;
let peerLookups = 0;
let databaseReady = true;
const peer = { ...account, _id: new ObjectId(), username: 'peer' };
const threads = Array.from({ length: 50 }, () => ({ _id: new ObjectId(), type: 'direct', name: null, avatarUrl: null, participants: [account, peer].map(user => ({ userId: user._id, joinedAt: new Date(), lastReadAt: null })), createdBy: account._id, createdAt: new Date(), updatedAt: new Date(), sequence: 0 }));
const cursor = { sort() { return this; }, limit() { return this; }, toArray: async () => threads };
mock.module('../apps/api/src/database', () => ({
  db: { collection: () => ({ deleteOne: async () => ({ deletedCount: 0 }) }), command: async () => {
    if (!databaseReady) throw new MongoNetworkError('Fixture database unavailable');
    return { ok: 1 };
  } },
  messageCutoff: () => new Date(Date.now() - MESSAGE_RETENTION_MS),
  users: { findOne: async () => account, find: () => { peerLookups++; return { toArray: async () => [peer] }; } },
  sessions: {
    insertOne: async (value: any) => { session = value; },
    updateOne: async (query: any, update: any) => {
      if (session?._id.equals(query._id)) Object.assign(session, update.$set);
    },
    aggregate: (pipeline: any[]) => ({
      next: async () => {
        const query = pipeline[0].$match;
        if (!session || !session._id.equals(query._id) || !session.userId.equals(query.userId) ||
            session.revokedAt || session.expiresAt <= query.expiresAt.$gt || !account.isActive) return null;
        return { user: account, credentialVersion: session.credentialVersion };
      },
    }),
    findOneAndUpdate: async (query: any, update: any) => {
      if (query.refreshTokenHash !== session?.refreshTokenHash) return null;
      Object.assign(session, update.$set); return session;
    },
  },
  conversations: { find: () => cursor },
  messages: {}, contacts: {}, mongo: {},
}));
const { createApp } = await import('../apps/api/src/app');
const { createSession, cookieName, refreshCookie } = await import('../apps/api/src/auth');
const { SignJWT } = await import(requireApi.resolve('jose'));
const serveStatic = combined ? await (await import('../apps/web/static')).createStaticHandler() : undefined;
const nativeWeb = production && process.env.GATHER_WEB_BIN;
const app = createApp(serveStatic);
if (nativeWeb) {
  app.post('/api/proxy-smoke/echo', ({ request }) => new Response(request.body, {
    headers: { 'content-type': 'application/octet-stream', 'x-echo-query': new URL(request.url).searchParams.get('tag') ?? '' },
  }), { parse: 'none' });
}
app.listen({ hostname: production && !combined ? '::' : '127.0.0.1', port: combined ? port : 0 });
const api = `http://${production ? '[::1]' : '127.0.0.1'}:${app.server!.port}`;
const web = `http://localhost:${port}`;
const origin = production ? process.env.FRONTEND_URL! : web;
const command = production
  ? ['bun', 'run', '--filter=@chat/web', 'start']
  : ['bun', './node_modules/vite/bin/vite.js', '--host', 'localhost', '--port', String(port)];
const child = combined ? undefined : Bun.spawn(command, {
  cwd: new URL(production ? '../' : '../apps/web', import.meta.url).pathname,
  env: {
    ...process.env,
    ...(nativeWeb ? { PATH: [dirname(nativeWeb), process.env.PATH].join(delimiter) } : {}),
    API_PROXY_TARGET: api,
    PORT: String(port),
  }, stdout: 'ignore', stderr: 'inherit',
});
const sockets: WebSocket[] = [];
function assert(value: unknown, label: string) { if (!value) throw new Error(label); console.log(`PASS ${label}`); }
function ready(access: string, from = origin, events = '') {
  return new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`ws://localhost:${port}/api/ws${events}`, { headers: { Origin: from, Cookie: `${cookieName}=${access}` } });
    sockets.push(socket);
    const timer = setTimeout(() => { socket.close(); reject(new Error('Socket handshake timed out')); }, 5000);
    socket.onmessage = event => { if (JSON.parse(String(event.data)).type === 'ready') { clearTimeout(timer); resolve(socket); } };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('Upgrade rejected')); };
    socket.onclose = () => { clearTimeout(timer); reject(new Error('Socket closed before ready')); };
  });
}
try {
  let running = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(web, { signal: AbortSignal.timeout(300) })).ok) { running = true; break; } } catch {}
    await Bun.sleep(100);
  }
  assert(running, 'isolated web server starts');
  if (production) {
    const live = await fetch(`${web}/health/live`);
    assert(live.ok && (await live.json() as { ok: boolean }).ok, 'web liveness responds');
    const page = await fetch(`${web}/app`);
    assert(page.ok && page.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"), 'production serves the SPA with security headers');
    assert((await fetch(`${web}/api/v1/health`)).ok, 'public API health reaches the database');
    const readiness = await fetch(`${web}/health/ready`);
    assert(readiness.ok && (await readiness.json()).ok, 'Railway readiness checks the database');
    databaseReady = false;
    assert((await fetch(`${web}/health/ready`)).status === 503, 'Railway readiness fails when the database is unavailable');
    assert((await fetch(`${web}/health/live`)).ok, 'liveness stays healthy when the database is unavailable');
    databaseReady = true;
    if (nativeWeb) {
      const header = await fetch(`${web}/guide.html`, { method: 'HEAD' });
      assert(header.ok && await header.text() === '', 'native web server supports static HEAD requests');
      const partial = await fetch(`${web}/avatars/explorer.jpg`, { headers: { Range: 'bytes=0-15' } });
      assert(partial.status === 206 && (await partial.arrayBuffer()).byteLength === 16, 'native web server streams an exact byte range');
      const bytes = crypto.getRandomValues(new Uint8Array(65536));
      const echoed = await fetch(`${web}/api/proxy-smoke/echo?tag=fixture`, {
        method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes,
      });
      assert(echoed.ok && echoed.headers.get('x-echo-query') === 'fixture' &&
        Buffer.from(await echoed.arrayBuffer()).equals(Buffer.from(bytes)), 'native proxy forwards upload bytes and query strings');
    }
  }
  const tokens = await createSession(account);
  const authHeaders = { Origin: origin, Cookie: `${cookieName}=${tokens.accessToken}` };
  account.isActive = false;
  assert((await fetch(`${web}/api/auth/me`, { headers: authHeaders })).status === 401, 'joined session lookup rejects an inactive account');
  account.isActive = true;
  session.credentialVersion = 'old-password';
  assert((await fetch(`${web}/api/auth/me`, { headers: authHeaders })).status === 401, 'joined session lookup rejects an obsolete credential');
  delete session.credentialVersion;
  const startupResponse = await fetch(`${web}/api/auth/me?include=conversations`, { headers: { Origin: origin, Cookie: `${cookieName}=${tokens.accessToken}` } });
  const startup = await startupResponse.json() as { username: string; conversations?: unknown[] };
  assert(startupResponse.ok && startup.username === account.username && startup.conversations?.length === 50 && peerLookups === 1, 'chat startup fetches profile and conversations together');
  peerLookups = 0;
  const responseList = await fetch(`${web}/api/conversations`, { headers: { Origin: origin, Cookie: `${cookieName}=${tokens.accessToken}` } });
  const list = await responseList.json() as any[];
  assert(responseList.ok && list.length === 50 && peerLookups === 1 && list[0].peer.username === 'peer', '50 conversations use one peer-profile lookup');
  const socket = await ready(tokens.accessToken);
  const compactSocket = await ready(tokens.accessToken, origin, '?events=canonical');
  const collectEvents = (target: WebSocket) => new Promise<string[]>((resolve, reject) => {
    const types: string[] = [];
    const timer = setTimeout(() => reject(new Error('Message delivery timed out')), 3000);
    target.onmessage = event => {
      const { type } = JSON.parse(String(event.data));
      if (type === 'pong') {
        clearTimeout(timer);
        resolve(types);
      } else {
        types.push(type);
      }
    };
  });
  const legacyEvents = collectEvents(socket);
  const compactEvents = collectEvents(compactSocket);
  const { presence } = await import('../apps/api/src/realtime');
  const audience = [account._id.toHexString()];
  presence.broadcast(audience, { type: 'message:new' });
  presence.broadcast(audience, { type: 'message.created' });
  presence.broadcast(audience, { type: 'pong' });
  assert((await legacyEvents).join() === 'message:new,message.created', 'legacy sockets receive both message event names');
  assert((await compactEvents).join() === 'message.created', 'web sockets can opt into a single message frame');
  compactSocket.close();
  assert(socket.readyState === WebSocket.OPEN, 'API accepts authenticated WebSocket on the web origin');
  const pong = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No pong')), 3000);
    socket.onmessage = event => { if (JSON.parse(String(event.data)).type === 'pong') { clearTimeout(timer); resolve(); } };
  });
  socket.send(JSON.stringify({ type: 'ping' })); await pong;
  assert(true, 'authenticated WebSocket ping/pong works');
  let rejected = false;
  try { await ready(tokens.accessToken, 'https://untrusted.example'); } catch { rejected = true; }
  assert(rejected, 'WebSocket rejects an untrusted origin');
  const expired = await new SignJWT({ sid: session._id.toHexString() }).setProtectedHeader({ alg: 'HS256' }).setSubject(account._id.toHexString()).setIssuer('chat-api').setAudience('access').setJti(crypto.randomUUID()).setIssuedAt().setExpirationTime('1s').sign(new TextEncoder().encode(process.env.JWT_ACCESS_SECRET));
  await Bun.sleep(1200);
  rejected = false; try { await ready(expired); } catch { rejected = true; }
  assert(rejected, 'expired access cookie rejects upgrade');
  const response = await fetch(`${web}/api/auth/refresh`, { method: 'POST', headers: { Origin: origin, Cookie: `${refreshCookie}=${tokens.refreshToken}`, 'Content-Type': 'application/json' }, body: '{}' });
  assert(response.ok, 'rotating refresh works on the web origin');
  const renewal = await response.json() as { ok?: boolean; accessToken?: string; refreshToken?: string };
  assert(renewal.ok && !renewal.accessToken && !renewal.refreshToken, 'cookie refresh keeps tokens out of the response body');
  const renewed = response.headers.getSetCookie().find(value => value.startsWith(cookieName + '='))?.split(';')[0]?.slice(cookieName.length + 1);
  assert(renewed, 'refresh sends a new access cookie');
  const restored = await ready(renewed!);
  assert(restored.readyState === WebSocket.OPEN, 'renewed cookie restores WebSocket connection');
  const cookie = `${cookieName}=${renewed}`;
  const denied = await fetch(`${web}/api/auth/logout`, {
    method: 'POST', headers: { Cookie: cookie, 'X-Session-Mode': 'cookie' },
  });
  assert(denied.status === 403, 'browser mutation without a trusted origin is rejected');
  const closeCode = new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Revoked socket stayed open')), 3000);
    restored.onclose = event => { clearTimeout(timer); resolve(event.code); };
  });
  const logout = await fetch(`${web}/api/auth/logout`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookie, 'X-Session-Mode': 'cookie' },
  });
  assert(logout.ok && await closeCode === 1008, 'logout immediately closes live sockets for the session');
  const { sealText, openText } = await import('../apps/api/src/private-storage');
  const sealedContent = sealText('private message', 'message:chat-a:msg-a:sender-a');
  assert(openText({ content: '', sealedContent }, 'message:chat-a:msg-a:sender-a') === 'private message', 'private storage round trips plaintext');
  let rejectsSwap = false;
  try { openText({ content: '', sealedContent }, 'message:chat-b:msg-a:sender-a'); }
  catch { rejectsSwap = true; }
  assert(rejectsSwap, 'encrypted message rejects replay into another chat');
  if (production && !combined) {
    await app.stop(true);
    assert((await fetch(`${web}/health/ready`)).status === 503, 'Railway readiness fails when the API is unreachable');
  }
} finally {
  for (const socket of sockets) socket.close();
  child?.kill();
  await child?.exited;
  if (app.server) await app.stop(true);
}
