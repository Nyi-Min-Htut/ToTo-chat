import { describe, test, expect, afterAll } from "bun:test";
import { legoAvatars } from "@chat/contracts/avatars";
import {
  authResponseSchema,
  userResponseSchema,
  userListResponseSchema,
  conversationResponseSchema,
  conversationListResponseSchema,
  messageResponseSchema,
  historyResponseSchema,
  uploadResponseSchema,
  MESSAGE_RETENTION_MS,
} from "@chat/contracts";
// Opt-in only. Never connect to or delete a development database in this suite.
const enabled =
  process.env.CHAT_INTEGRATION === "1" && !!process.env.TEST_MONGODB_URI;
describe.skipIf(!enabled)("Atlas API and WebSocket integration", async () => {
  if (!enabled) return;
  process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
  process.env.MONGODB_DATABASE = `chat_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
  process.env.JWT_ACCESS_SECRET =
    "integration-access-secret-at-least-32-characters";
  process.env.JWT_REFRESH_SECRET =
    "integration-refresh-secret-at-least-32-characters";
  process.env.NODE_ENV = "test";
  process.env.FRONTEND_URL = "http://localhost:3000";
  const { connect, db, mongo, messages, conversations, users, sessions } =
    await import("./database");
  const { createApp } = await import("./app");
  await connect();
  const app = createApp().listen({ hostname: "127.0.0.1", port: 0 });
  const base = `http://127.0.0.1:${app.server!.port}`;
  const sockets: WebSocket[] = [];
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app.stop(true);
    if (!db.databaseName.startsWith("chat_test_"))
      throw Error("Unsafe cleanup");
    await db.dropDatabase();
    await mongo.close();
  });
  async function api(
    path: string,
    method = "GET",
    body?: unknown,
    token?: string,
  ) {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    expect(response.headers.get("content-type")).toContain("application/json");
    const data = await response.json();
    const pathname = path.split("?")[0]!;
    if (response.status >= 400) {
      expect(typeof data.error).toBe("string");
      expect(data.code).toBe(response.status);
    } else {
      const schema = ["/auth/register", "/auth/login"].includes(pathname)
        ? authResponseSchema
        : ["/auth/me", "/users/me"].includes(pathname)
          ? userResponseSchema
          : pathname === "/users/search"
            ? userListResponseSchema
            : pathname === "/conversations"
              ? conversationListResponseSchema
              : /\/messages$/.test(pathname)
                ? method === "GET"
                  ? historyResponseSchema
                  : messageResponseSchema
                : /^\/conversations\/[^/]+\/uploads$/.test(pathname)
                  ? uploadResponseSchema
                : /^\/messages\//.test(pathname) || /^\/uploads\/[^/]+\/complete$/.test(pathname)
                  ? messageResponseSchema
                  : /^\/conversations\//.test(pathname) &&
                      !pathname.endsWith("/read")
                    ? conversationResponseSchema
                    : undefined;
      if (schema) expect(schema.safeParse(data).success).toBe(true);
    }
    return { status: response.status, data };
  }
  const identity = (username: string) => ({
    username,
    email: `${username}@example.com`,
    password: "secure-test-password-123",
  });
  let alice: any, bob: any, outsider: any, thread: string, messageId: string;
  test("profile photo uploads require authentication and can be replaced with a preset", async () => {
    const registration = await api("/auth/register", "POST", identity("photo_profile"));
    expect(registration.status).toBe(201);
    const { accessToken } = registration.data;
    const photo = Bun.file(new URL("../../web/public/avatars/bear.jpg", import.meta.url));
    const upload = (body: Blob | string, authorization?: string) => fetch(`${base}/api/users/me/avatar`, {
      method: "POST",
      headers: { "content-type": "image/jpeg", ...(authorization ? { authorization } : {}) },
      body,
    });
    const authorization = `Bearer ${accessToken}`;
    expect((await upload(photo)).status).toBe(401);
    expect((await upload("invalid jpeg", authorization)).status).toBe(400);
    const response = await upload(photo, authorization);
    expect(response.status).toBe(200);
    const user = userResponseSchema.parse(await response.json());
    expect(user.avatarUrl).toContain(`/api/users/${user.id}/avatar/`);
    const download = () => fetch(`${base}${user.avatarUrl}`, { headers: { authorization } });
    const saved = await download();
    expect(saved.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await saved.arrayBuffer())).toEqual(Buffer.from(await photo.arrayBuffer()));
    const preset = await api("/users/me", "PATCH", { avatarUrl: "/avatars/bear.jpg" }, accessToken);
    expect(preset.data.avatarUrl).toBe("/avatars/bear.jpg");
    expect((await download()).status).toBe(404);
  });
  test("email confirmation and password reset consume links and invalidate old sessions", async () => {
    const registration = await api("/auth/register", "POST", identity("account_recovery"));
    expect(registration.status).toBe(201);
    const account = registration.data;
    expect(account.user.emailVerified).toBe(false);
    const { ObjectId } = await import("mongodb");
    const { hash } = await import("./auth");
    const id = new ObjectId(account.id);
    const emailToken = `${account.id}.${"a".repeat(43)}`;
    const resetToken = `${account.id}.${"b".repeat(43)}`;
    const challenge = (token: string, expiresAt: Date) => ({
      digest: hash(token), email: account.email, sentAt: new Date(), expiresAt,
    });
    const future = new Date(Date.now() + 60_000);
    await users.updateOne({ _id: id }, { $set: { emailChallenge: challenge(emailToken, future) } });
    const confirm = () => api("/auth/email-verification/confirm", "POST", { token: emailToken }, account.accessToken);
    expect((await confirm()).data.emailVerified).toBe(true);
    expect((await confirm()).status).toBe(400);

    const password = "replacement-password-123";
    const reset = () => api("/auth/reset-password", "POST", { token: resetToken, password });
    await users.updateOne({ _id: id }, { $set: { resetChallenge: challenge(resetToken, new Date(0)) } });
    expect((await reset()).status).toBe(400);
    await users.updateOne({ _id: id }, { $set: { resetChallenge: challenge(resetToken, future) } });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect((await api("/auth/me", "GET", undefined, account.accessToken)).status).toBe(401);
    expect((await api("/auth/refresh", "POST", { refreshToken: account.refreshToken })).status).toBe(401);

    const login = await api("/auth/login", "POST", { identifier: account.email, password });
    expect(login.status).toBe(200);
    expect((await api("/auth/me", "GET", undefined, login.data.accessToken)).status).toBe(200);
  });
  test("registration, normalization, duplicates, login, authentication", async () => {
    let r = await api("/auth/register", "POST", identity("ALICE"));
    expect(r.status).toBe(201);
    alice = r.data;
    const legacyHash = await Bun.password.hash(identity("alice").password, {
      algorithm: "argon2id", memoryCost: 65536, timeCost: 3,
    });
    await users.updateOne({ username: "alice" }, { $set: { passwordHash: legacyHash } });
    expect(alice.user.username).toBe("alice");
    expect(legoAvatars.map((avatar) => avatar.url)).toContain(alice.user.avatarUrl);
    expect(JSON.stringify(alice)).not.toContain("passwordHash");
    r = await api("/auth/register", "POST", {
      ...identity("other"),
      email: "ALICE@example.com",
    });
    expect(r.status).toBe(409);
    r = await api("/auth/register", "POST", {
      ...identity("alice"),
      email: "other@example.com",
    });
    expect(r.status).toBe(409);
    bob = (await api("/auth/register", "POST", identity("bob"))).data;
    outsider = (await api("/auth/register", "POST", identity("outsider"))).data;
    expect(
      (
        await api("/auth/login", "POST", {
          email: "alice@example.com",
          password: "incorrect",
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await api("/auth/login", "POST", {
          email: "ALICE@example.com",
          password: identity("alice").password,
        })
      ).status,
    ).toBe(200);
    const migrated = await users.findOne({ username: "alice" });
    expect(migrated?.passwordHash).toStartWith("$argon2id$v=19$m=19456,t=3,p=1$");
    expect((await api("/auth/me", "GET", undefined, alice.accessToken)).status).toBe(200);
    expect((await api("/auth/me")).status).toBe(401);
    expect(
      (await api("/auth/me", "GET", undefined, alice.accessToken)).status,
    ).toBe(200);
  });
  test("username/email login, cookies, strict input and JSON errors", async () => {
    for (const input of [
      { identifier: "  ALICE  " },
      { identifier: " ALICE@EXAMPLE.COM " },
      { username: "ALICE" },
    ]) {
      const result = await api("/auth/login", "POST", {
        ...input,
        password: identity("alice").password,
      });
      expect(result.status).toBe(200);
      expect(result.data.user.id).toBe(alice.id);
    }
    for (const input of [
      { identifier: "alice", password: 123 },
      { identifier: { $ne: null }, password: "abc" },
      { identifier: "alice", email: "alice@example.com", password: "abc" },
      { username: "alice", password: "abc", role: "admin" },
    ])
      expect((await api("/auth/login", "POST", input)).status).toBe(400);
    const response = await fetch(base + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        identifier: "alice",
        password: identity("alice").password,
      }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toHaveLength(2);
    const cookieHeader = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    expect(
      (
        await fetch(base + "/api/auth/me", {
          headers: { cookie: cookieHeader },
        })
      ).status,
    ).toBe(200);
    const refreshed = await fetch(base + "/api/auth/refresh", {
      method: "POST",
      headers: { cookie: cookieHeader },
    });
    expect(refreshed.status).toBe(200);
    expect(await refreshed.json()).toEqual({ ok: true });
    expect(refreshed.headers.getSetCookie()).toHaveLength(2);
    const malformed = await fetch(base + "/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"invalid":',
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error).toBeTruthy();
    expect(
      (await api("/auth/me", "GET", undefined, "invalid-token")).status,
    ).toBe(401);
  });
  test("health, CORS, preflight, aliases, and not-found responses", async () => {
    for (const path of [
      "/health",
      "/api/v1/health",
      "/health/live",
      "/health/ready",
    ]) {
      const response = await fetch(base + path);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    }
    const allowed = await fetch(base + "/api/v1/auth/me", {
      headers: {
        origin: "http://localhost:3000",
        authorization: "Bearer " + alice.accessToken,
      },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:3000",
    );
    const rejected = await fetch(base + "/api/v1/auth/me", {
      headers: { origin: "https://untrusted.example" },
    });
    expect(rejected.status).toBe(403);
    expect((await rejected.json()).code).toBe(403);
    const crossSite = await fetch(base + "/api/v1/auth/me", {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    const preflight = await fetch(base + "/api/v1/users/me", {
      method: "OPTIONS",
      headers: { origin: "http://localhost:3000" },
    });
    expect(preflight.status).toBe(204);
    expect(await preflight.text()).toBe("");
    const missing = await fetch(base + "/api/v1/not-a-route");
    expect(missing.status).toBe(404);
    expect((await missing.json()).code).toBe(404);
  });
  test("direct conversation uniqueness and authorization", async () => {
    const create = () =>
      api(
        "/conversations/direct",
        "POST",
        { userId: bob.id },
        alice.accessToken,
      );
    const result = await Promise.all([create(), create()]);
    expect(result[0]!.status).toBe(200);
    thread = result[0]!.data.id;
    expect(result[1]!.data.id).toBe(thread);
    expect(
      (
        await api(
          `/conversations/${thread}`,
          "GET",
          undefined,
          outsider.accessToken,
        )
      ).status,
    ).toBe(404);
  });
  test("message persistence, retry safety, stable pagination and ownership", async () => {
    const input = { content: "hello", clientMessageId: crypto.randomUUID() };
    const sent = await api(
      `/conversations/${thread}/messages`,
      "POST",
      input,
      alice.accessToken,
    );
    expect(sent.status).toBe(201);
    messageId = sent.data.id;
    const { ObjectId } = await import("mongodb");
    const stored = await messages.findOne({ _id: new ObjectId(messageId) });
    expect(stored?.content).toBe("");
    expect(stored?.sealedContent).toBeTruthy();
    const savedThread = await conversations.findOne({ _id: new ObjectId(thread) });
    expect(savedThread?.lastMessage?.content).toBe("");
    expect(savedThread?.lastMessage?.sealedContent).toBeTruthy();
    const retry = await api(
      `/conversations/${thread}/messages`,
      "POST",
      input,
      alice.accessToken,
    );
    expect(retry.data.id).toBe(messageId);
    expect(await messages.countDocuments()).toBe(1);
    const second = await api(
      `/conversations/${thread}/messages`,
      "POST",
      { content: "second", clientMessageId: crypto.randomUUID() },
      bob.accessToken,
    );
    const readPath = `/conversations/${thread}/read`;
    const advance = (id: string, token = bob.accessToken) =>
      api(readPath, "POST", { messageId: id }, token);
    expect((await advance(messageId, outsider.accessToken)).status).toBe(404);
    expect((await advance(messageId)).data.sequence).toBe(sent.data.sequence);
    expect((await advance(second.data.id)).data.sequence).toBe(second.data.sequence);
    await advance(messageId);
    const conversation = await api(`/conversations/${thread}`, "GET", undefined, alice.accessToken);
    expect(conversation.data.participants.find((member: { userId: string }) => member.userId === bob.id).lastReadSequence)
      .toBe(second.data.sequence);
    const page = await api(
      `/conversations/${thread}/messages?limit=1`,
      "GET",
      undefined,
      alice.accessToken,
    );
    expect(page.data.hasMore).toBe(true);
    const older = await api(
      `/conversations/${thread}/messages?cursor=${page.data.nextCursor}&limit=1`,
      "GET",
      undefined,
      alice.accessToken,
    );
    expect(older.data.items[0].id).toBe(messageId);
    expect(older.data.hasMore).toBe(false);
    expect(
      (
        await api(
          `/messages/${messageId}`,
          "PATCH",
          { content: "bad" },
          bob.accessToken,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await api(
          `/messages/${messageId}`,
          "PATCH",
          { content: "edited" },
          alice.accessToken,
        )
      ).data.content,
    ).toBe("edited");
    expect(
      (
        await api(
          `/messages/${messageId}`,
          "DELETE",
          undefined,
          alice.accessToken,
        )
      ).data.deletedAt,
    ).toBeTruthy();
  });
  function socket(token?: string, headers: Record<string, string> = {}) {
    const ws = new (
      WebSocket as unknown as {
        new (url: string, options: Bun.WebSocketOptions): WebSocket;
      }
    )(base.replace("http", "ws") + "/ws", {
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    });
    sockets.push(ws);
    return ws;
  }
  function event(ws: WebSocket, type: string) {
    return new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => {
        ws.removeEventListener("message", listener);
        reject(Error(`Timeout: ${type}`));
      }, 5000);
      const listener = (e: MessageEvent) => {
        const value = JSON.parse(String(e.data));
        if (value.type === type) {
          clearTimeout(timeout);
          ws.removeEventListener("message", listener);
          resolve(value);
        }
      };
      ws.addEventListener("message", listener);
    });
  }
  test("WebSocket rejects unauthenticated connections", async () => {
    const ws = socket();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Auth timeout")), 3000);
      ws.onopen = () => {
        clearTimeout(timer);
        reject(Error("Unauthorized socket accepted"));
      };
      ws.onerror = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  });
  test("cookie-authenticated WebSockets require a trusted browser origin", async () => {
    const cookie = `access=${alice.accessToken}`;
    const denied = socket(undefined, { cookie });
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Origin check timed out")), 3000);
      denied.onopen = () => { clearTimeout(timeout); reject(Error("Originless cookie accepted")); };
      denied.onerror = () => { clearTimeout(timeout); resolve(); };
    });
    const allowed = socket(undefined, { cookie, origin: "http://localhost:3000" });
    await event(allowed, "ready");
    allowed.close();
  });
  test("two users exchange messages across multiple sockets", async () => {
    const a = socket(alice.accessToken),
      b = socket(bob.accessToken),
      b2 = socket(bob.accessToken),
      o = socket(outsider.accessToken);
    await Promise.all([
      event(a, "ready"),
      event(b, "ready"),
      event(b2, "ready"),
      event(o, "ready"),
    ]);
    let leaked = false;
    o.addEventListener("message", (e) => {
      if (JSON.parse(String(e.data)).type === "message:new") leaked = true;
    });
    const own = event(a, "message:new"),
      received = event(b, "message:new"),
      received2 = event(b2, "message:new");
    a.send(
      JSON.stringify({
        type: "message:send",
        conversationId: thread,
        content: "live",
        clientMessageId: crypto.randomUUID(),
      }),
    );
    expect((await received).message.content).toBe("live");
    expect((await received2).message.content).toBe("live");
    expect((await own).message.content).toBe("live");
    const reply = event(a, "message:new");
    b.send(
      JSON.stringify({
        type: "message:send",
        conversationId: thread,
        content: "reply",
        clientMessageId: crypto.randomUUID(),
      }),
    );
    expect((await reply).message.content).toBe("reply");
    expect(leaked).toBe(false);
  });
  test("profiles, groups, contacts, blocks, and validation", async () => {
    expect(
      (
        await api(
          "/users/me",
          "PATCH",
          { displayName: "Alice Updated", bio: "hello" },
          alice.accessToken,
        )
      ).data.displayName,
    ).toBe("Alice Updated");
    const found = await api("/users/search?q=bo", "GET", undefined, alice.accessToken);
    expect(found.data[0].id).toBe(bob.id);
    expect(found.data[0].email).toBeUndefined();
    expect(found.data[0].role).toBeUndefined();
    const direct = await api(`/conversations/${thread}`, "GET", undefined, alice.accessToken);
    expect(direct.data.peer.email).toBeUndefined();
    expect(direct.data.peer.role).toBeUndefined();
    const group = await api(
      "/conversations/group",
      "POST",
      { name: "Our group", userIds: [bob.id] },
      alice.accessToken,
    );
    expect(group.status).toBe(201);
    expect(
      (
        await api(
          `/conversations/${group.data.id}`,
          "PATCH",
          { name: "Forbidden" },
          bob.accessToken,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await api(
          `/conversations/${group.data.id}/participants`,
          "POST",
          { userIds: [outsider.id] },
          alice.accessToken,
        )
      ).data.participants,
    ).toHaveLength(3);
    expect(
      (
        await api(
          `/conversations/${group.data.id}/read`,
          "POST",
          undefined,
          bob.accessToken,
        )
      ).data.readAt,
    ).toBeTruthy();
    expect(
      (await api("/contacts", "POST", { userId: bob.id }, alice.accessToken))
        .data.status,
    ).toBe("accepted");
    expect(
      (await api("/contacts", "GET", undefined, alice.accessToken)).data,
    ).toHaveLength(1);
    await api(
      `/contacts/${bob.id}/block`,
      "POST",
      undefined,
      alice.accessToken,
    );
    expect(
      (
        await api(
          `/conversations/${thread}/messages`,
          "POST",
          { content: "blocked", clientMessageId: crypto.randomUUID() },
          bob.accessToken,
        )
      ).status,
    ).toBe(403);
    await api(
      `/contacts/${bob.id}/unblock`,
      "POST",
      undefined,
      alice.accessToken,
    );
    expect(
      (
        await api(
          "/conversations/not-an-id",
          "GET",
          undefined,
          alice.accessToken,
        )
      ).status,
    ).toBe(400);
    const ws = socket(alice.accessToken);
    await event(ws, "ready");
    const invalid = event(ws, "error");
    ws.send(
      JSON.stringify({ type: "message:send", conversationId: "invalid" }),
    );
    expect((await invalid).error.code).toBe(400);
    ws.close();
  });
  test("replies, attachments, conflicting retries and cursor boundaries", async () => {
    const input = { content: "original", clientMessageId: crypto.randomUUID() };
    const [one, two] = await Promise.all([
      api(
        `/conversations/${thread}/messages`,
        "POST",
        input,
        alice.accessToken,
      ),
      api(
        `/conversations/${thread}/messages`,
        "POST",
        input,
        alice.accessToken,
      ),
    ]);
    expect(one.status).toBe(201);
    expect(two.status).toBe(201);
    expect(one.data.id).toBe(two.data.id);
    expect(
      (
        await api(
          `/conversations/${thread}/messages`,
          "POST",
          { ...input, content: "conflict" },
          alice.accessToken,
        )
      ).status,
    ).toBe(409);
    const reply = await api(
      `/conversations/${thread}/messages`,
      "POST",
      {
        content: "reply with metadata",
        clientMessageId: crypto.randomUUID(),
        replyTo: one.data.id.toUpperCase(),
        type: "file",
        attachments: [
          {
            key: "future-key",
            name: "note.txt",
            mimeType: "text/plain",
            size: 12,
          },
        ],
      },
      bob.accessToken,
    );
    expect(reply.status).toBe(201);
    expect(reply.data.replyTo).toBe(one.data.id);
    expect(reply.data.attachments[0].name).toBe("note.txt");
    for (const suffix of [
      "?limit=0",
      "?limit=101",
      "?limit=nope",
      "?cursor=invalid",
    ])
      expect(
        (
          await api(
            `/conversations/${thread}/messages${suffix}`,
            "GET",
            undefined,
            alice.accessToken,
          )
        ).status,
      ).toBe(400);
    for (const body of [
      {},
      { content: " " },
      { content: 23 },
      { content: "hello", type: "system" },
      { content: "hello", replyTo: "a".repeat(24) },
    ])
      expect(
        (
          await api(
            `/conversations/${thread}/messages`,
            "POST",
            { clientMessageId: crypto.randomUUID(), ...body },
            alice.accessToken,
          )
        ).status,
      ).toBe(400);
    expect(
      (
        await api(
          `/conversations/${thread}/messages`,
          "GET",
          undefined,
          outsider.accessToken,
        )
      ).status,
    ).toBe(404);
    expect(
      (await api("/users/me", "PATCH", { role: "admin" }, alice.accessToken))
        .status,
    ).toBe(400);
    expect(
      (await api("/users/me", "GET", undefined, alice.accessToken)).data.role,
    ).toBe("user");
    expect(
      (await api("/users/me", "PATCH", {}, alice.accessToken)).status,
    ).toBe(400);
    expect(
      (
        await api(
          `/messages/${messageId}`,
          "DELETE",
          undefined,
          alice.accessToken,
        )
      ).status,
    ).toBe(409);
    await api("/contacts", "POST", { userId: bob.id }, alice.accessToken);
    await api("/contacts", "POST", { userId: bob.id }, alice.accessToken);
    expect(
      (await api("/contacts", "GET", undefined, alice.accessToken)).data,
    ).toHaveLength(1);
    await api(`/contacts/${bob.id}`, "DELETE", undefined, alice.accessToken);
    expect(
      (await api("/contacts", "GET", undefined, alice.accessToken)).data,
    ).toHaveLength(0);
  });
  test("WebSocket ping, typing, reads, ownership and nonmember rejection", async () => {
    const a = socket(alice.accessToken),
      b = socket(bob.accessToken),
      o = socket(outsider.accessToken);
    await Promise.all([
      event(a, "ready"),
      event(b, "ready"),
      event(o, "ready"),
    ]);
    const pong = event(a, "pong");
    a.send(JSON.stringify({ type: "ping" }));
    expect((await pong).type).toBe("pong");
    const typing = event(b, "typing:start");
    a.send(JSON.stringify({ type: "typing:start", conversationId: thread }));
    expect((await typing).userId).toBe(alice.id);
    const stopped = event(b, "typing:stop");
    a.send(JSON.stringify({ type: "typing:stop", conversationId: thread }));
    expect((await stopped).conversationId).toBe(thread);
    const read = event(a, "message:read");
    b.send(JSON.stringify({ type: "message:read", conversationId: thread }));
    expect((await read).userId).toBe(bob.id);
    const forbidden = event(o, "error");
    o.send(
      JSON.stringify({
        type: "message:send",
        conversationId: thread,
        content: "intrusion",
        clientMessageId: crypto.randomUUID(),
      }),
    );
    expect((await forbidden).error.code).toBe(404);
    const input = {
      content: "socket editable",
      clientMessageId: crypto.randomUUID(),
    };
    const created = await api(
      `/conversations/${thread}/messages`,
      "POST",
      input,
      alice.accessToken,
    );
    const ownership = event(b, "error");
    b.send(
      JSON.stringify({
        type: "message:edit",
        messageId: created.data.id,
        content: "forbidden",
      }),
    );
    expect((await ownership).error.code).toBe(403);
    const updated = event(b, "message:updated");
    a.send(
      JSON.stringify({
        type: "message:edit",
        messageId: created.data.id,
        content: "socket edited",
      }),
    );
    expect((await updated).message.content).toBe("socket edited");
    const deleted = event(b, "message:deleted");
    a.send(
      JSON.stringify({ type: "message:delete", messageId: created.data.id }),
    );
    expect((await deleted).message.deletedAt).toBeTruthy();
    a.close();
    b.close();
    o.close();
  });
  test("private voice upload, retry, access isolation and deletion", async () => {
    const data = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...new Array(20).fill(0)]);
    const clientMessageId = crypto.randomUUID();
    const upload = (token: string, body = data) => fetch(`${base}/api/conversations/${thread}/voice?clientMessageId=${clientMessageId}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "audio/webm" }, body,
    });
    expect((await upload(outsider.accessToken)).status).toBe(404);
    expect((await upload(alice.accessToken, new Uint8Array(20))).status).toBe(400);
    const response = await upload(alice.accessToken);
    expect(response.status).toBe(200);
    const saved = messageResponseSchema.parse(await response.json());
    expect(saved.attachments?.[0]?.key).toStartWith("voice:");
    const { ObjectId } = await import("mongodb");
    const stored = await db.collection("voice_clips").findOne({ _id: new ObjectId(saved.attachments![0]!.key.slice(6)) });
    expect(stored?.encrypted).toBe(true);
    expect(Buffer.from(stored?.data.value()).equals(Buffer.from(data))).toBe(false);
    const retried = messageResponseSchema.parse(await (await upload(alice.accessToken)).json());
    expect(retried.id).toBe(saved.id);
    const download = (token?: string) => fetch(`${base}/api/messages/${saved.id}/voice`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    expect((await download()).status).toBe(401);
    expect((await download(outsider.accessToken)).status).toBe(404);
    const audio = await download(bob.accessToken);
    expect(audio.status).toBe(200);
    expect(audio.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(data);
    const forged = await api(`/conversations/${thread}/messages`, "POST", {
      content: "forged", clientMessageId: crypto.randomUUID(), attachments: saved.attachments,
    }, bob.accessToken);
    expect(forged.status).toBe(400);
    expect((await api(`/messages/${saved.id}`, "DELETE", undefined, alice.accessToken)).status).toBe(200);
    expect((await download(bob.accessToken)).status).toBe(404);
  });
  test("stickers persist, retry safely and support participant reactions", async () => {
    const input = { clientMessageId: crypto.randomUUID(), sticker: { provider: "gather", id: "hehe" } };
    const sent = await api(`/conversations/${thread}/messages`, "POST", input, alice.accessToken);
    expect(sent.status).toBe(201);
    expect(sent.data.sticker).toEqual(input.sticker);
    expect(sent.data.text).toBe("Sticker · Hehe!");
    const retry = await api(`/conversations/${thread}/messages`, "POST", input, alice.accessToken);
    expect(retry.data.id).toBe(sent.data.id);
    expect((await api(`/messages/${sent.data.id}`, "PATCH", { content: "changed" }, alice.accessToken)).status).toBe(400);
    expect((await api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: "❤️" }, outsider.accessToken)).status).toBe(404);
    await Promise.all([
      api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: "❤️" }, alice.accessToken),
      api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: "😂" }, bob.accessToken),
    ]);
    const saved = (await api(`/conversations/${thread}/messages`, "GET", undefined, bob.accessToken)).data.items.find((m: any) => m.id === sent.data.id);
    expect(saved.sticker).toEqual(input.sticker);
    expect(saved.reactions).toHaveLength(2);
    const removed = await api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: null }, alice.accessToken);
    expect(removed.data.reactions).toEqual([{ userId: bob.id, emoji: "😂" }]);
    const replaced = await api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: "🔥" }, bob.accessToken);
    expect(replaced.data.reactions).toEqual([{ userId: bob.id, emoji: "🔥" }]);
    await api(`/messages/${sent.data.id}`, "DELETE", undefined, alice.accessToken);
    expect((await api(`/messages/${sent.data.id}/reaction`, "POST", { emoji: "❤️" }, bob.accessToken)).status).toBe(404);
  });
  test("device vault isolation, encrypted file chunks, safe playback ranges and deletion", async () => {
    const vaults = await Promise.all([
      api('/conversations/vault', 'POST', undefined, alice.accessToken),
      api('/conversations/vault', 'POST', undefined, alice.accessToken),
    ]);
    expect(vaults[0]!.data.id).toBe(vaults[1]!.data.id);
    expect(vaults[0]!.data.type).toBe('vault');
    expect((await api(`/conversations/${vaults[0]!.data.id}`, 'GET', undefined, bob.accessToken)).status).toBe(404);
    const data = Buffer.from('private attachment contents');
    const input = { name: '../private.txt', size: data.length, clientMessageId: crypto.randomUUID() };
    const session = await api(`/conversations/${thread}/uploads`, 'POST', input, alice.accessToken);
    expect(session.status).toBe(200);
    const id = session.data.id;
    const upload = (token: string, bytes = data) => fetch(`${base}/api/uploads/${id}/chunks/0`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, body: bytes });
    expect((await upload(outsider.accessToken)).status).toBe(404);
    expect((await upload(alice.accessToken, Buffer.from('short'))).status).toBe(400);
    expect((await upload(alice.accessToken)).status).toBe(200);
    expect((await upload(alice.accessToken)).status).toBe(200);
    const resumed = await api(`/conversations/${thread}/uploads`, 'POST', input, alice.accessToken);
    expect(resumed.data.received).toEqual([0]);
    const stored = await db.collection('file_chunks').findOne({ uploadId: new (await import('mongodb')).ObjectId(id) });
    expect(Buffer.from(stored!.data.buffer).includes(data)).toBe(false);
    const completed = await api(`/uploads/${id}/complete`, 'POST', undefined, alice.accessToken);
    expect(completed.status).toBe(200);
    expect(completed.data.attachments[0].key).toBe(`media:${id}`);
    const again = await api(`/uploads/${id}/complete`, 'POST', undefined, alice.accessToken);
    expect(again.data.id).toBe(completed.data.id);
    const download = (token: string, range?: string) => fetch(`${base}/api/messages/${completed.data.id}/file?inline=1`, { headers: { Authorization: `Bearer ${token}`, ...(range ? { Range: range } : {}) } });
    expect((await download(outsider.accessToken)).status).toBe(404);
    const whole = await download(bob.accessToken);
    expect(whole.headers.get('content-type')).toBe('application/octet-stream');
    expect(whole.headers.get('content-disposition')).toStartWith('attachment');
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(data);
    const partial = await download(bob.accessToken, 'bytes=0-6');
    expect(partial.status).toBe(206);
    expect(await partial.text()).toBe('private');
    expect((await download(bob.accessToken, 'bytes=999-')).status).toBe(416);
    const forged = await api(`/conversations/${thread}/messages`, 'POST', { content: 'forged', clientMessageId: crypto.randomUUID(), attachments: completed.data.attachments }, bob.accessToken);
    expect(forged.status).toBe(400);
    await api(`/messages/${completed.data.id}`, 'DELETE', undefined, alice.accessToken);
    expect((await download(bob.accessToken)).status).toBe(404);
    expect(await db.collection('file_chunks').countDocuments({ uploadId: new (await import('mongodb')).ObjectId(id) })).toBe(0);
  });
  test("retention hides and purges old messages, previews and attachments in My devices", async () => {
    const { ObjectId } = await import("mongodb");
    const { conversations } = await import("./database");
    const { purgeExpiredMessages } = await import("./messaging");
    const vault = await api("/conversations/vault", "POST", undefined, outsider.accessToken);
    const path = `/conversations/${vault.data.id}`;
    const recent = await api(`${path}/messages`, "POST", {
      content: "Keep this message", clientMessageId: crypto.randomUUID(),
    }, outsider.accessToken);
    expect(recent.status).toBe(201);
    const recentId = new ObjectId(recent.data.id);
    const message = await messages.findOne({ _id: recentId });
    const expiredId = new ObjectId();
    const clipId = new ObjectId();
    const uploadId = new ObjectId();
    const createdAt = new Date(Date.now() - MESSAGE_RETENTION_MS - 1000);
    const content = "Expired recording";
    const clips = db.collection("voice_clips");
    const uploads = db.collection("file_uploads");
    const chunks = db.collection("file_chunks");
    await clips.insertOne({ _id: clipId });
    await uploads.insertOne({ _id: uploadId, ownerId: message!.senderId, clientMessageId: crypto.randomUUID(), reserved: 65536 });
    await chunks.insertOne({ uploadId, index: 0 });
    const ownerBeforeUpload = await users.findOneAndUpdate({ _id: message!.senderId }, { $inc: { fileBytes: 65536 } });
    await messages.insertOne({
      ...message!, _id: expiredId, createdAt, content, type: "file",
      clientMessageId: crypto.randomUUID(),
      attachments: [
        { key: `voice:${clipId}`, name: content, mimeType: "audio/webm", size: 1 },
        { key: `media:${uploadId}`, name: "old-file", mimeType: "application/octet-stream", size: 1 },
      ],
    });
    const conversationId = new ObjectId(vault.data.id);
    const preview = { messageId: expiredId, createdAt, content, senderId: message!.senderId };
    await conversations.updateOne({ _id: conversationId }, { $set: { lastMessage: preview } });

    const history = await api(`${path}/messages`, "GET", undefined, outsider.accessToken);
    expect(history.data.items.map(({ id }: { id: string }) => id)).toEqual([recent.data.id]);
    expect((await api(path, "GET", undefined, outsider.accessToken)).data.lastMessage).toBeNull();
    expect((await api(`/messages/${expiredId}/voice`, "GET", undefined, outsider.accessToken)).status).toBe(404);

    await purgeExpiredMessages();
    expect(await messages.findOne({ _id: expiredId })).toBeNull();
    expect(await clips.findOne({ _id: clipId })).toBeNull();
    expect(await uploads.findOne({ _id: uploadId })).toBeNull();
    expect(await chunks.countDocuments({ uploadId })).toBe(0);
    expect((await users.findOne({ _id: message!.senderId }))?.fileBytes).toBe(ownerBeforeUpload?.fileBytes ?? 0);
    expect(await messages.findOne({ _id: recentId })).not.toBeNull();
    expect((await conversations.findOne({ _id: conversationId }))?.lastMessage).toBeUndefined();
  });
  test("logout revokes only that session, invalid refresh stays JSON", async () => {
    const login = await api("/auth/login", "POST", {
      identifier: "alice",
      password: identity("alice").password,
    });
    expect(
      (await api("/auth/logout", "POST", undefined, login.data.accessToken))
        .status,
    ).toBe(200);
    expect(
      (await api("/auth/me", "GET", undefined, login.data.accessToken)).status,
    ).toBe(401);
    expect(
      (await api("/auth/me", "GET", undefined, alice.accessToken)).status,
    ).toBe(200);
    expect(
      (
        await api("/auth/refresh", "POST", {
          refreshToken: login.data.refreshToken,
        })
      ).status,
    ).toBe(401);
    expect(
      (await api("/auth/refresh", "POST", { refreshToken: "not-a-token" }))
        .status,
    ).toBe(401);
  });
  test("refresh rotation and session revocation", async () => {
    const refresh = await api("/auth/refresh", "POST", {
      refreshToken: alice.refreshToken,
    });
    expect(refresh.status).toBe(200);
    expect(
      (await api("/auth/refresh", "POST", { refreshToken: alice.refreshToken }))
        .status,
    ).toBe(401);
    expect(
      (
        await api(
          "/auth/logout-all",
          "POST",
          undefined,
          refresh.data.accessToken,
        )
      ).status,
    ).toBe(200);
    expect(
      (await api("/auth/me", "GET", undefined, refresh.data.accessToken))
        .status,
    ).toBe(401);
  });
});
