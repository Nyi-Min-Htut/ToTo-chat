import { describe, expect, test } from "bun:test";
import { createApiClient, ApiError } from "../../web/src/api";
import { userResponseSchema } from "@chat/contracts";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const transport = (
  fn: (path: string, init?: RequestInit) => Response | Promise<Response>,
) =>
  ((input: RequestInfo | URL, init?: RequestInit) =>
    fn(String(input), init)) as typeof fetch;
describe("API transport and auth regression tests", () => {
  test("empty proxy errors never cause a JSON SyntaxError", async () => {
    for (const status of [500, 502, 503]) {
      const { api } = createApiClient(
        transport(() => new Response("", { status })),
      );
      await expect(
        api("/auth/login", { method: "POST", body: "{}" }),
      ).rejects.toMatchObject({ name: "ApiError", status, kind: "http" });
    }
  });
  test("HTML and malformed responses are safe, not exposed to users", async () => {
    for (const body of [
      "<html>proxy failure and internal details</html>",
      '{"broken":',
    ]) {
      const { api } = createApiClient(
        transport(() => new Response(body, { status: 502 })),
      );
      await expect(api("/users/me")).rejects.toThrow(
        "chat server is unavailable",
      );
    }
  });
  test("rejects empty or malformed successful responses", async () => {
    for (const body of ["", "   ", "<html>wrong server</html>", "{"]) {
      const { api } = createApiClient(transport(() => new Response(body)));
      await expect(
        api("/auth/login", { method: "POST", body: "{}" }),
      ).rejects.toMatchObject({ kind: "response" });
    }
  });
  test("validates successful response structure before use", async () => {
    const { api } = createApiClient(
      transport(() => json({ unexpected: true })),
    );
    await expect(
      api("/users/me", {}, userResponseSchema),
    ).rejects.toMatchObject({ kind: "response" });
  });
  test("handles JSON error messages and 204 with no body", async () => {
    await expect(
      createApiClient(
        transport(() => json({ error: "Invalid credentials" }, 401)),
      ).api("/auth/login"),
    ).rejects.toThrow("Invalid credentials");
    expect(
      await createApiClient(
        transport(() => new Response(null, { status: 204 })),
      ).api<void>("/nothing"),
    ).toBeUndefined();
  });
  test("preserves false/null JSON and rejects null when a user is expected", async () => {
    expect(
      await createApiClient(transport(() => json(false))).api("/value"),
    ).toBe(false);
    await expect(
      createApiClient(transport(() => json(null))).api(
        "/users/me",
        {},
        userResponseSchema,
      ),
    ).rejects.toThrow("unexpected format");
  });
  test("normalizes network and timeout failures without retrying a mutation", async () => {
    let attempts = 0;
    const { api } = createApiClient(
      transport(() => {
        attempts++;
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(
      api("/auth/register", { method: "POST", body: "{}" }),
    ).rejects.toMatchObject({ status: 0, kind: "network" });
    expect(attempts).toBe(1);
  });
  test("keeps credentials, caller headers, and sets JSON headers only for bodies", async () => {
    const seen: RequestInit[] = [];
    const { api } = createApiClient(
      transport((_path, init) => {
        seen.push(init!);
        return json({ ok: true });
      }),
    );
    await api("/users/me", { headers: new Headers({ "X-Test": "works" }) });
    await api("/auth/login", { method: "POST", body: "{}" });
    expect(seen[0]!.credentials).toBe("include");
    expect(new Headers(seen[0]!.headers).get("X-Test")).toBe("works");
    expect(new Headers(seen[0]!.headers).has("content-type")).toBe(false);
    expect(new Headers(seen[1]!.headers).get("content-type")).toBe(
      "application/json",
    );
  });
  test("shares one refresh across concurrent 401s then retries each once", async () => {
    let refreshed = false,
      rotations = 0;
    const { api } = createApiClient(
      transport(async (path) => {
        if (path === "/api/auth/refresh") {
          rotations++;
          await Bun.sleep(10);
          refreshed = true;
          return json({ accessToken: "new-token" });
        }
        return refreshed ? json({ ok: true }) : json({ error: "Expired" }, 401);
      }),
    );
    const result = await Promise.all([api("/users/me"), api("/conversations")]);
    expect(result).toEqual([{ ok: true }, { ok: true }]);
    expect(rotations).toBe(1);
  });
  test("failed/empty refresh does not recurse or mask the original 401", async () => {
    let requests = 0;
    const { api } = createApiClient(
      transport((path) => {
        requests++;
        return path.endsWith("/refresh")
          ? new Response("", { status: 500 })
          : json({ error: "Please sign in" }, 401);
      }),
    );
    await expect(api("/users/me")).rejects.toThrow("Please sign in");
    expect(requests).toBe(2);
  });
  test("never refreshes on invalid login or logout", async () => {
    for (const path of [
      "/auth/login",
      "/auth/register",
      "/auth/logout",
      "/auth/logout-all",
    ]) {
      let count = 0;
      const { api } = createApiClient(
        transport(() => {
          count++;
          return json({ error: "Not authorized" }, 401);
        }),
      );
      await expect(
        api(path, { method: "POST", body: "{}" }),
      ).rejects.toBeInstanceOf(ApiError);
      expect(count).toBe(1);
    }
  });
});
