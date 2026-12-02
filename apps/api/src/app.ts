import type { ElysiaWS } from "elysia/ws";
import type { Static } from "elysia";
import { $ZodError } from "zod/v4/core";
import { logError } from "./log";
import { databaseUnavailable } from "./errors";
import { Elysia } from "elysia";
import { authenticate, authenticateSession, HttpError, requireOrigin, requireSocketOrigin, isAllowedOrigin } from "./auth";
import { config } from "./config";
import { db } from "./database";
import { createRoutes } from "./routes";
import { presence, rateLimit } from "./realtime";
import {
  conversationRepository,
  objectId,
  requireMember,
} from "./repositories";
import { changeMessage, sendMessage } from "./messaging";
import { socketEvent } from "./schemas";
export function createApp(serveStatic?: (pathname: string, method: string) => Promise<Response>) {
  const sockets = new Map<
    string,
    {
      disconnect: () => boolean;
      userId: string;
      sessionId: string;
      close: () => void;
      timer: ReturnType<typeof setInterval>;
    }
  >();
  function closeSessions(userId: string, sessionId?: string) {
    for (const socket of sockets.values()) {
      if (socket.userId === userId && (!sessionId || socket.sessionId === sessionId)) socket.close();
    }
  }
  const socketOptions = {
    body: socketEvent,
    maxPayloadLength: 20000,
    idleTimeout: 60,
    backpressureLimit: 1024 * 1024,
    closeOnBackpressureLimit: true,
    error() {
      logError("api.websocket", "validation", undefined, { status: 400 });
      return {
        type: "error",
        error: { code: 400, message: "Invalid WebSocket event" },
      };
    },
    async beforeHandle({ request }: { request: Request }) {
      requireSocketOrigin(request);
      await authenticate(request);
    },
    async open(ws: ElysiaWS<{ request: Request }>) {
      try {
        const { user, sessionId } = await authenticateSession(ws.data.request);
        const userId = user._id.toHexString();
        const compactEvents = new URL(ws.data.request.url).searchParams.get("events") === "canonical";
        const connection = presence.connect(userId, event => {
          if (compactEvents && event && typeof event === "object" && "type" in event && event.type === "message:new")
            return;
          ws.send(event);
        });
        const timer = setInterval(async () => {
          try {
            await authenticate(ws.data.request);
            ws.ping();
          } catch (error) {
            logError("api.websocket", "heartbeat", error);
            ws.close(1008, "Session expired");
          }
        }, 15000);
        sockets.set(ws.id, {
          disconnect: connection.disconnect,
          userId,
          sessionId: sessionId.toHexString(),
          close: () => ws.close(1008, "Session revoked"),
          timer,
        });
        const audience = await conversationRepository.audience(user._id);
        if (connection.first)
          presence.broadcast(audience, { type: "presence:online", userId });
        ws.send({
          type: "ready",
          onlineUserIds: audience.filter((id) => presence.online(id)),
        });
      } catch (error) {
        logError("api.websocket", "open", error);
        ws.close(1008, "Please sign in");
      }
    },
    async message(
      ws: ElysiaWS<{ request: Request }>,
      event: Static<typeof socketEvent>,
    ) {
      try {
        const me = await authenticate(ws.data.request);
        rateLimit(`ws:${me._id}`, 120);
        switch (event.type) {
          case "ping":
            ws.send({ type: "pong" });
            break;
          case "message:send": {
            await sendMessage(objectId(event.conversationId), me._id, {
              ...event,
              type: event.messageType,
            });
            break;
          }
          case "message:edit":
            await changeMessage(objectId(event.messageId), me, event.content);
            break;
          case "message:delete":
            await changeMessage(objectId(event.messageId), me);
            break;
          default: {
            const id = objectId(event.conversationId);
            const thread = await requireMember(id, me._id);
            const audience = thread.participants.map((p) =>
              p.userId.toHexString(),
            );
            if (event.type === "message:read")
              presence.broadcast(audience, {
                type: "message:read",
                ...(await conversationRepository.read(thread, me._id, event.messageId ? objectId(event.messageId) : undefined)),
              });
            else
              presence.type(
                me._id.toHexString(),
                event.conversationId,
                audience,
                event.type === "typing:start",
              );
          }
        }
      } catch (e) {
        logError("api.websocket", "message", e);
        ws.send({
          type: "error",
          error: {
            code:
              e instanceof HttpError
                ? e.status
                : e instanceof Error && e.message === "RATE_LIMIT"
                  ? 429
                  : 500,
            message:
              e instanceof HttpError
                ? e.message
                : e instanceof Error && e.message === "RATE_LIMIT"
                  ? "Too many requests"
                  : "Request failed",
          },
        });
      }
    },
    async close(ws: ElysiaWS<{ request: Request }>) {
      const socket = sockets.get(ws.id);
      if (!socket) return;
      clearInterval(socket.timer);
      sockets.delete(ws.id);
      if (socket.disconnect()) {
        try {
          presence.broadcast(
            await conversationRepository.audience(objectId(socket.userId)),
            { type: "presence:offline", userId: socket.userId },
          );
        } catch (error) {
          logError("api.websocket", "close", error);
        }
      }
    },
  };
  return new Elysia({ normalize: false, serve: { maxRequestBodySize: 2 * 1024 * 1024 + 32768 } })
    .onRequest(({ request, set, server }) => {
      const path = new URL(request.url).pathname;
      if (serveStatic && path !== "/api" && !path.startsWith("/api/") &&
          path !== "/ws" && path !== "/health" && !path.startsWith("/health/")) {
        return serveStatic(path, request.method);
      }

      set.headers["x-content-type-options"] = "nosniff";
      set.headers["cache-control"] = "no-store";
      set.headers["referrer-policy"] = "no-referrer";
      set.headers["x-frame-options"] = "DENY";
      set.headers["cross-origin-resource-policy"] = "same-origin";
      if (config.NODE_ENV === "production")
        set.headers["strict-transport-security"] = "max-age=31536000";
      requireOrigin(request);
      const origin = request.headers.get("origin");
      if (origin && isAllowedOrigin(origin)) {
        set.headers["access-control-allow-origin"] = origin;
        set.headers["access-control-allow-credentials"] = "true";
        set.headers.vary = "Origin";
      }
      if (request.method === "OPTIONS") {
        set.headers["access-control-allow-methods"] =
          "GET,POST,PATCH,DELETE,OPTIONS";
        set.headers["access-control-allow-headers"] =
          "Content-Type,Authorization,X-Chunk-Sha256,X-Session-Mode,Range";
        set.status = 204;
        return "";
      }
      const ip = server?.requestIP(request)?.address ?? "local";
      try {
        rateLimit(`http:${ip}`, 300);
        if (/\/auth\/(login|register|refresh|forgot-password|reset-password)$/.test(path))
          rateLimit(`auth:${ip}`, 30);
      } catch {
        throw new HttpError(429, "Too many requests");
      }
    })
    .onError(({ error, code, set, request }) => {
      let status = 500;
      let message = "Internal server error";
      if (error instanceof HttpError) {
        status = error.status;
        message = status < 500 || status === 503 ? error.message : message;
      } else if (error instanceof Error && error.message === "RATE_LIMIT") {
        status = 429;
        message = "Too many requests";
      } else if (databaseUnavailable(error)) {
        status = 503;
        message = "The database is temporarily unavailable. Please try again shortly.";
      } else if ((error as { code?: number }).code === 11000) {
        status = 409;
        message = "Email, username, or identifier already exists";
      } else if (code === "VALIDATION" || code === "PARSE" || error instanceof $ZodError) {
        status = 400;
        message = "Invalid request fields";
      } else if (code === "NOT_FOUND") {
        status = 404;
        message = error instanceof Error ? error.message : "Request failed";
      }
      logError("api.http", "request", error, { status, method: request.method });
      set.status = status;
      return { error: message, code: status };
    })
    .get("/", () => ({ service: "chat-api", readiness: "/health/ready" }))
    .get("/health", async () => {
      await db.command({ ping: 1 });
      return { ok: true };
    })
    .get("/api/v1/health", async () => {
      await db.command({ ping: 1 });
      return { ok: true };
    })
    .get("/health/live", () => ({ ok: true }))
    .get("/health/ready", async () => {
      await db.command({ ping: 1 });
      return { ok: true };
    })
    .use(createRoutes("/api/v1", closeSessions))
    .use(createRoutes("/api", closeSessions))
    .ws("/ws", socketOptions)
    .ws("/api/ws", socketOptions)
    .onStop(() => {
      for (const s of sockets.values()) {
        clearInterval(s.timer);
        s.disconnect();
      }
      sockets.clear();
      presence.close();
    });
}
