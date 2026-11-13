import { describe, expect, test } from "bun:test";
import { directSchema, messageSchema, registerSchema } from "./index";

describe("public input boundaries", () => {
  test("normalizes identities before uniqueness checks", () => {
    const user = registerSchema.parse({
      email: "Person@Example.com",
      username: "Person_1",
      password: "long-enough-password",
    });
    expect(user.email).toBe("person@example.com");
    expect(user.username).toBe("person_1");
  });
  test("rejects weak passwords and unsafe usernames", () => {
    expect(
      registerSchema.safeParse({
        email: "person@example.com",
        username: "$operator",
        password: "short",
      }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        email: "person@example.com",
        username: "valid",
        password: "short",
      }).success,
    ).toBe(false);
  });
  test("rejects blank and oversized messages", () => {
    for (const text of ["   ", "a".repeat(4001)])
      expect(
        messageSchema.safeParse({ text, clientMessageId: crypto.randomUUID() })
          .success,
      ).toBe(false);
  });
  test("preserves a retry identifier and trims text", () => {
    const clientMessageId = crypto.randomUUID();
    expect(messageSchema.parse({ text: " hello ", clientMessageId })).toEqual({
      text: "hello",
      clientMessageId,
    });
    expect(
      messageSchema.safeParse({ text: "hello", clientMessageId: "not-a-uuid" })
        .success,
    ).toBe(false);
  });
  test("rejects malformed database identifiers", () => {
    expect(directSchema.safeParse({ userId: "$ne" }).success).toBe(false);
    expect(directSchema.safeParse({ userId: "a".repeat(24) }).success).toBe(
      true,
    );
  });
});

describe("login input contract", () => {
  test("accepts username or email and preserves exact password bytes", async () => {
    const { loginSchema } = await import("./index");
    for (const input of [
      { identifier: " ALICE " },
      { identifier: " ALICE@EXAMPLE.COM " },
      { username: "ALICE" },
      { email: "ALICE@EXAMPLE.COM" },
    ]) {
      const parsed = loginSchema.parse({
        ...input,
        password: " password with spaces ",
      });
      expect(parsed.identifier).toBe(
        "email" in input ||
          ("identifier" in input && input.identifier.includes("@"))
          ? "alice@example.com"
          : "alice",
      );
      expect(parsed.password).toBe(" password with spaces ");
    }
  });
});
