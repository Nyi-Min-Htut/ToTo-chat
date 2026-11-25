import type { ResponseSchema } from "@chat/contracts";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public kind: "http" | "network" | "response" = "http",
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const unavailable =
  "The chat server is unavailable. Please try again shortly.";
export type ApiTransport = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;
export function createApiClient(
  transport: ApiTransport = (input, init) => fetch(input, init),
) {
  let refreshing: Promise<boolean> | undefined;

  async function request(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (["/auth/login", "/auth/register", "/auth/refresh"].includes(path)) {
      headers.set("X-Session-Mode", "cookie");
    }
    if (init.body !== undefined && !headers.has("Content-Type"))
      headers.set("Content-Type", "application/json");
    try {
      return await transport(`/api${path}`, {
        ...init,
        headers,
        credentials: "include",
        signal: init.signal ?? AbortSignal.timeout(15000),
      });
    } catch {
      throw new ApiError(
        init.signal?.aborted
          ? "Request cancelled."
          : "Could not reach the chat server. Check your connection and try again.",
        0,
        "network",
      );
    }
  }

  async function decode(response: Response): Promise<unknown> {
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new ApiError(
        "The connection was interrupted. Please try again.",
        response.status,
        "network",
      );
    }
    let body: unknown;
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        /* Proxy/HTML failures are handled below without exposing their contents. */
      }
    }
    if (!response.ok) {
      const error =
        body && typeof body === "object" && "error" in body
          ? (body as { error: unknown }).error
          : undefined;
      const message =
        typeof error === "string" && error.trim()
          ? error
          : response.status >= 500
            ? unavailable
            : response.status === 401
              ? "Please sign in again."
              : response.status === 429
                ? "Too many attempts. Please wait a minute and try again."
                : `Request failed (${response.status}). Please try again.`;
      throw new ApiError(message, response.status);
    }
    if (response.status === 204) return undefined;
    if (body === undefined)
      throw new ApiError(
        "The server returned an incomplete response. Please try again.",
        response.status,
        "response",
      );
    return body;
  }

  async function performRefresh() {
    try {
      const response = await request("/auth/refresh", {
        method: "POST",
        body: "{}",
      });
      const body = await decode(response);
      return (
        !!body &&
        typeof body === "object" &&
        (("ok" in body && body.ok === true) ||
          ("accessToken" in body && typeof body.accessToken === "string"))
      );
    } catch {
      return false;
    }
  }

  function refreshSession(): Promise<boolean> {
    refreshing ??= (async () => {
      // Serialize rotating cookies across tabs as well as concurrent requests in this tab.
      if (typeof navigator !== "undefined" && navigator.locks) {
        return navigator.locks.request("gather-session-refresh", async () => {
          try {
            if ((await request("/auth/me")).ok) return true;
          } catch {
            return false;
          }
          return performRefresh();
        });
      }
      return performRefresh();
    })().finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  }

  async function api<T>(
    path: string,
    init: RequestInit = {},
    schema?: ResponseSchema<T>,
  ): Promise<T> {
    let response = await request(path, init);
    if (
      response.status === 401 &&
      ![
        "/auth/login",
        "/auth/register",
        "/auth/refresh",
        "/auth/logout",
        "/auth/logout-all",
      ].includes(path) &&
      (await refreshSession())
    ) {
      response = await request(path, init);
    }
    const body = await decode(response);
    if (schema) {
      const parsed = schema.safeParse(body);
      if (!parsed.success)
        throw new ApiError(
          "The server response has an unexpected format. Please reload and try again.",
          response.status,
          "response",
        );
      return parsed.data;
    }
    return body as T;
  }
  return { api, refreshSession };
}
export const { api, refreshSession } = createApiClient();
