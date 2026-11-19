type Credentials = { identifier: string; password: string };
type Session = { id: string; accessToken: string };
type Delivery = { started: number; recipients: Set<number> };

const [target, accountFile, durationInput = "60", existingGroup] = Bun.argv.slice(2);
if (!target || !accountFile) {
  console.error("Usage: bun run test:chat-load <web-origin> <accounts.json> [seconds] [test-group-id]");
  process.exit(1);
}

const origin = new URL(target);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
if ((origin.protocol !== "https:" && !(local && origin.protocol === "http:")) ||
    origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
  throw new Error("Use an HTTPS web origin or a local HTTP origin.");
}
const seconds = Number(durationInput);
if (!Number.isInteger(seconds) || seconds < 5 || seconds > 600) {
  throw new Error("Duration must be 5–600 seconds.");
}
if (existingGroup && !/^[a-f\d]{24}$/i.test(existingGroup)) throw new Error("Invalid test group ID.");

const input: unknown = await Bun.file(accountFile).json();
function isCredentials(value: unknown): value is Credentials {
  return typeof value === "object" && value !== null &&
    "identifier" in value && typeof value.identifier === "string" && !!value.identifier.trim() &&
    "password" in value && typeof value.password === "string" && !!value.password;
}
if (!Array.isArray(input) || input.length < 2 || input.length > 30 || !input.every(isCredentials)) {
  throw new Error("Provide 2–30 dedicated test accounts with identifier and password fields.");
}
const accounts: Credentials[] = input;
const identifiers = new Set(accounts.map(account => account.identifier.trim().toLowerCase()));
if (identifiers.size !== accounts.length) throw new Error("Identifiers must be distinct.");

async function post(path: string, body: object, token?: string) {
  return fetch(new URL("/api/v1" + path, origin), {
    method: "POST",
    redirect: "error",
    headers: {
      Origin: origin.origin,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

const sessions: Session[] = [];
const sockets: WebSocket[] = [];
const pending = new Map<string, Delivery>();
const saves: number[] = [];
const deliveries: number[] = [];
const errors = new Map<string, number>();
let socketCloses = 0;

function connect(session: Session, recipient: number) {
  const url = new URL("/api/ws", origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url, {
    headers: { Origin: origin.origin, Authorization: `Bearer ${session.accessToken}` },
  });
  sockets.push(socket);
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Client ${recipient + 1} did not receive ready`)), 10_000);
    socket.addEventListener("close", () => {
      socketCloses++;
      clearTimeout(timeout);
      reject(new Error(`Client ${recipient + 1} closed before ready`));
    }, { once: true });
    socket.addEventListener("error", () => {
      clearTimeout(timeout);
      reject(new Error(`Client ${recipient + 1} WebSocket failed`));
    }, { once: true });
    socket.onmessage = event => {
      const data = JSON.parse(String(event.data));
      if (data.type === "ready") {
        clearTimeout(timeout);
        resolve();
        return;
      }
      if (data.type !== "message:new") return;
      const id = data.message?.clientMessageId;
      const message = pending.get(id);
      if (!message || !message.recipients.delete(recipient)) return;
      deliveries.push(performance.now() - message.started);
      if (!message.recipients.size) pending.delete(id);
    };
  });
}

function percentiles(samples: number[]) {
  if (!samples.length) return null;
  const sorted = samples.toSorted((a, b) => a - b);
  const pick = (p: number) => Math.round(sorted[Math.ceil(p * sorted.length) - 1]!);
  return { p50: pick(0.5), p95: pick(0.95), max: pick(1) };
}

try {
  for (const [index, account] of accounts.entries()) {
    const response = await post("/auth/login", account);
    if (!response.ok) throw new Error(`Login ${index + 1} failed (HTTP ${response.status}).`);
    const session = await response.json() as Session;
    sessions.push(session);
  }
  if (new Set(sessions.map(session => session.id)).size !== sessions.length) {
    throw new Error("The credentials must belong to distinct test accounts.");
  }

  let group = existingGroup;
  if (!group) {
    const response = await post("/conversations/group", {
      name: "Chat load test",
      userIds: sessions.slice(1).map(session => session.id),
    }, sessions[0]!.accessToken);
    if (!response.ok) throw new Error(`Test group creation failed (HTTP ${response.status}).`);
    group = (await response.json() as { id: string }).id;
  }
  console.log(`Test group ${group}. Opening ${sessions.length} WebSockets.`);
  await Promise.all(sessions.map(connect));
  console.log(`Traffic starts at ${new Date().toISOString()}, ${seconds} seconds at one text message per second.`);

  const recipients = sessions.map((_, index) => index);
  const started = performance.now();
  let sent = 0;
  const requests: Promise<void>[] = [];
  for (let index = 0; index < seconds; index++) {
    const delay = started + index * 1000 - performance.now();
    if (delay > 0) await Bun.sleep(delay);
    if (performance.now() - started >= seconds * 1000) break;
    const session = sessions[index % sessions.length]!;
    const id = crypto.randomUUID();
    const message = { started: performance.now(), recipients: new Set(recipients) };
    pending.set(id, message);
    sent++;
    requests.push((async () => {
      let failure: string;
      try {
        const response = await post(`/conversations/${group}/messages`, {
          text: `Load test message ${index + 1}`,
          clientMessageId: id,
        }, session.accessToken);
        await response.arrayBuffer();
        if (response.ok) {
          saves.push(performance.now() - message.started);
          return;
        }
        failure = `HTTP ${response.status}`;
      } catch {
        failure = "network error or timeout";
      }
      errors.set(failure, (errors.get(failure) ?? 0) + 1);
    })());
  }

  await Promise.all(requests);
  const drainUntil = performance.now() + 5000;
  while (pending.size && performance.now() < drainUntil) await Bun.sleep(100);

  const expected = sent * sessions.length;
  console.log(JSON.stringify({
    clients: sessions.length,
    attemptedMessages: sent,
    savedMessages: saves.length,
    saveLatencyMs: percentiles(saves),
    expectedDeliveries: expected,
    receivedDeliveries: deliveries.length,
    deliveryLatencyMs: percentiles(deliveries),
    unexpectedSocketCloses: socketCloses,
    sendErrors: Object.fromEntries(errors),
  }, null, 2));
  if (saves.length !== sent || deliveries.length !== expected || socketCloses) process.exitCode = 1;
} finally {
  for (const socket of sockets) socket.close();
  for (const session of sessions) {
    await post("/auth/logout", {}, session.accessToken)
      .then(response => response.body?.cancel())
      .catch(() => {});
  }
}
