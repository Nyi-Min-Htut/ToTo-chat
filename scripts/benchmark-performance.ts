// Run each scenario in a fresh Bun process. MongoDB calls use isolated fixtures.
import { mock } from "bun:test";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const [scenario, source = "."] = process.argv.slice(2);
const path = (relative: string) => resolve(source, relative);
const requireApi = createRequire(path("apps/api/package.json"));
const { ObjectId } = requireApi("mongodb");

Object.assign(process.env, {
  NODE_ENV: "production",
  FRONTEND_URL: "https://benchmark.example",
  FILE_ENCRYPTION_KEY: "01".repeat(32),
  MONGODB_URI: "mongodb://127.0.0.1:1/unused",
  JWT_ACCESS_SECRET: "isolated-benchmark-access-key-at-least-32",
  JWT_REFRESH_SECRET: "isolated-benchmark-refresh-key-at-least-32",
});

const account = { _id: new ObjectId(), username: "fixture", isActive: true, credentialVersion: "fixture" };
const conversationId = new ObjectId();
const sessionRecords = new Map();
let databaseCalls = 0;
async function roundTrip() {
  databaseCalls++;
  if (scenario === "auth") await Bun.sleep(12);
}

mock.module(path("apps/api/src/database.ts"), () => ({
  db: { collection: () => ({ insertOne: async () => ({}) }) },
  mongo: {},
  messageCutoff: () => new Date(0),
  users: { findOne: async () => { await roundTrip(); return account; } },
  sessions: {
    insertOne: async (session: { _id: { toHexString(): string } }) => {
      sessionRecords.set(session._id.toHexString(), session);
    },
    findOne: async (filter: { _id: { toHexString(): string } }) => {
      await roundTrip();
      return sessionRecords.get(filter._id.toHexString()) ?? null;
    },
    aggregate: (pipeline: { $match: { _id: { toHexString(): string } } }[]) => ({
      next: async () => {
        await roundTrip();
        const session = sessionRecords.get(pipeline[0]!.$match._id.toHexString());
        return session ? { user: account, credentialVersion: session.credentialVersion } : null;
      },
    }),
  },
  messages: { findOne: async () => null },
  conversations: { findOne: async () => ({ participants: [{ userId: account._id }] }) },
  contacts: { findOne: async () => null },
}));

function stats(samples: number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (part: number) => Number(sorted[Math.ceil(sorted.length * part) - 1]!.toFixed(1));
  return { samples: sorted.length, p50Ms: percentile(.5), p95Ms: percentile(.95), peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024) };
}

async function batch(work: (index: number) => Promise<unknown>, count: number) {
  const samples: number[] = [];
  for (let group = 0; group < count; group++) {
    await Promise.all(Array.from({ length: 4 }, async (_, index) => {
      const start = performance.now();
      await work(group * 4 + index);
      samples.push(performance.now() - start);
    }));
  }
  return samples;
}

if (scenario === "auth") {
  const { authenticateSession, createSession } = await import(path("apps/api/src/auth.ts"));
  const tokens = await Promise.all(Array.from({ length: 4 }, () => createSession(account)));
  const requests = tokens.map(token => new Request("http://localhost/api/auth/me", {
    headers: { Authorization: `Bearer ${token.accessToken}` },
  }));
  const samples = await batch(async index => {
    const { user } = await authenticateSession(requests[index % 4]!);
    if (user._id !== account._id) throw Error("Wrong authenticated account");
  }, 20);
  console.log(JSON.stringify({ scenario, databaseCalls, simulatedRttMs: 12, ...stats(samples) }));
} else if (scenario === "voice") {
  mock.module(path("apps/api/src/messaging.ts"), () => ({
    messageText: () => "Voice message",
    sendMessage: async () => ({ id: "benchmark" }),
  }));
  const { sendVoice } = await import(path("apps/api/src/voice.ts"));
  const bytes = 2 * 1024 * 1024;
  const senders = Array.from({ length: 4 }, () => new ObjectId());
  const fragment = 64 * 1024;
  const samples = await batch(async index => {
    let remaining = bytes;
    const body = new ReadableStream({
      pull(controller) {
        if (!remaining) { controller.close(); return; }
        const chunk = Buffer.alloc(Math.min(fragment, remaining), 1);
        if (remaining === bytes) chunk.set([0x1a, 0x45, 0xdf, 0xa3]);
        remaining -= chunk.length;
        controller.enqueue(chunk);
      },
    });
    await sendVoice(new Request("http://localhost/voice", {
      method: "POST",
      headers: { "Content-Type": "audio/webm", "Content-Length": String(bytes) },
      body,
    }), conversationId, senders[index % 4], String(index));
  }, 12);
  console.log(JSON.stringify({ scenario, bytesPerUpload: bytes, ...stats(samples) }));
} else if (scenario === "startup") {
  const start = performance.now();
  const { createApp } = await import(path("apps/api/src/app.ts"));
  const app = createApp().compile();
  const response = await app.handle(new Request("http://localhost/health/live"));
  if (!response.ok) throw Error("Health request failed");
  const startupMs = Math.round(performance.now() - start);
  Bun.gc(true);
  await Bun.sleep(250);
  console.log(JSON.stringify({
    scenario, startupMs, idleRssMiB: Math.round(process.memoryUsage().rss / 1048576),
    peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  }));
} else {
  throw Error("Usage: bun --smol scripts/benchmark-performance.ts auth|voice|startup [source-directory]");
}
