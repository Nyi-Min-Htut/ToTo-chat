import { describe, test, expect } from "bun:test";
import { Elysia } from "elysia";
import { registerSchema, loginSchema } from "@chat/contracts";
import * as s from "./schemas";
const app = new Elysia({ normalize: false })
  .onError(({ set }) => {
    set.status = 400;
    return { error: "Invalid input", code: 400 };
  })
  .post(
    "/register",
    ({ body }) => {
      const input = registerSchema.parse(body);
      return { username: input.username, email: input.email };
    },
    { body: s.register, transform: s.normalizeIdentity },
  )
  .post(
    "/login",
    ({ body }) => ({ identifier: loginSchema.parse(body).identifier }),
    { body: s.login, transform: s.normalizeIdentity },
  )
  .post("/profile", ({ body }) => body, {
    body: s.strictObject(s.profile, { minProperties: 1 }),
  })
  .post("/message", ({ body }) => body, { body: s.message });
const post = (path: string, body: unknown) =>
  app.handle(
    new Request(`http://localhost${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
describe("TypeBox request boundaries", () => {
  test("normalizes username/email before registration validation", async () => {
    const response = await post("/register", {
      username: "  ALICE  ",
      email: " ALICE@Example.com ",
      password: "long-password-123",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      username: "alice",
      email: "alice@example.com",
    });
  });
  test("accepts canonical and legacy login fields and never changes passwords", async () => {
    for (const field of ["identifier", "username", "email"]) {
      const value = field === "email" ? " ALICE@EXAMPLE.COM " : " ALICE ";
      const response = await post("/login", {
        [field]: value,
        password: "short",
      });
      expect(response.status).toBe(200);
      expect((await response.json()).identifier).toBe(
        field === "email" ? "alice@example.com" : "alice",
      );
    }
  });
  test("rejects missing, ambiguous, object, null and injected identity inputs", async () => {
    for (const input of [
      {},
      { identifier: null, password: "abc" },
      { identifier: { $ne: null }, password: "abc" },
      { identifier: "alice", email: "a@b.com", password: "abc" },
      { identifier: "bad name", password: "abc" },
      { username: "alice", password: 123 },
      { username: "alice", password: "abc", role: "admin" },
    ])
      expect((await post("/login", input)).status).toBe(400);
  });
  test("rejects privilege fields, weak passwords, and invalid registrations", async () => {
    for (const change of [
      { password: "short" },
      { username: "a b" },
      { email: "wrong" },
      { role: "admin" },
      { username: null },
    ])
      expect(
        (
          await post("/register", {
            username: "alice",
            email: "alice@example.com",
            password: "long-password-123",
            ...change,
          })
        ).status,
      ).toBe(400);
  });
  test("rejects empty profile changes, mass assignment, and unsafe URLs", async () => {
    for (const input of [
      {},
      { role: "admin" },
      { avatarUrl: "javascript:alert(1)" },
      { avatarUrl: "/avatars/unlisted.jpg" },
      { displayName: "  " },
      { bio: "a".repeat(501) },
    ])
      expect((await post("/profile", input)).status).toBe(400);
  });
  test("accepts built-in profile pictures and clearing the selection", async () => {
    for (const avatarUrl of ["/avatars/fox.jpg", "/avatars/cat.jpg", "/avatars/bear.jpg", "/avatars/frog.jpg", null])
      expect((await post("/profile", { avatarUrl })).status).toBe(200);
  });
  test("rejects malformed message types, IDs, attachments, and unknown properties", async () => {
    const valid = { content: "Hello", clientMessageId: crypto.randomUUID() };
    for (const change of [
      { content: "  " },
      { content: 123 },
      { clientMessageId: "bad" },
      { replyTo: "bad" },
      { type: "system" },
      { attachments: [{ key: "x", name: "x", mimeType: "x", size: -1 }] },
      { senderId: "a".repeat(24) },
    ])
      expect((await post("/message", { ...valid, ...change })).status).toBe(
        400,
      );
  });
  test("malformed JSON returns a JSON error response", async () => {
    const response = await app.handle(
      new Request("http://localhost/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"broken":',
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid input",
      code: 400,
    });
  });
});
