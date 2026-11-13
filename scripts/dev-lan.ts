import { networkInterfaces } from 'node:os';
const interfaces = networkInterfaces();
const entries = Object.entries(interfaces).sort(([a], [b]) => Number(!/^en[01]$/.test(a)) - Number(!/^en[01]$/.test(b)));
const host = process.env.DEV_LAN_HOST ?? entries.flatMap(([, addresses]) => addresses ?? []).find(address => address.family === 'IPv4' && !address.internal && !address.address.startsWith('169.254.'))?.address;
if (!host || !/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) { console.error('No local IPv4 address found. Connect to Wi-Fi or set DEV_LAN_HOST.'); process.exit(1); }
for (const port of [3000, 3001]) {
  let running = false;
  try { await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(500) }); running = true; } catch {}
  if (running) { console.error(`Port ${port} is already running. Stop the existing dev command with Ctrl+C before starting dev:lan.`); process.exit(1); }
}
const origin = `http://${host}:3000`;
console.log(`Open ${origin}/app on BOTH laptop and phone (same Wi-Fi). Sign into the same account and choose My devices.`);
console.log('Local HTTP development only. Use HTTPS hosting for encrypted transfer and phone microphone access. No router port forwarding is needed.');
const api = Bun.spawn(['bun', 'run', 'dev'], { cwd: new URL('../apps/api', import.meta.url).pathname, env: { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', FRONTEND_URL: origin }, stdout: 'inherit', stderr: 'inherit' });
const web = Bun.spawn(['bun', 'run', 'dev', '--host', '0.0.0.0'], { cwd: new URL('../apps/web', import.meta.url).pathname, env: { ...process.env, API_PROXY_TARGET: 'http://127.0.0.1:3001' }, stdout: 'inherit', stderr: 'inherit' });
function stop() { api.kill(); web.kill(); }
process.on('SIGINT', stop); process.on('SIGTERM', stop);
const code = await Promise.race([api.exited, web.exited]); stop(); process.exit(code);
