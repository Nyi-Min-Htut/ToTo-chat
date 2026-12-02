import { registerSchema, loginSchema } from "@chat/contracts";
import { Elysia, t } from "elysia";
import {
  authenticate,
  authenticateSession,
  browserSession,
  cookie,
  cookies,
  createSession,
  HttpError,
  publicUser,
  refreshCookie,
  revoke,
  rotate,
} from "./auth";
import {
  userRepository,
  contactRepository,
  conversationRepository,
  objectId,
  requireMember,
  serializeThread,
  serializeThreads,
} from "./repositories";
import { getProfilePhoto, uploadProfilePhoto } from "./profile-photo";
import { changeMessage, history, sendMessage, reactToMessage } from "./messaging";
import { presence, rateLimit } from "./realtime";
import * as s from "./schemas";
import { beginUpload, putChunk, finishUpload, cancelUpload, downloadFile } from "./files";
import { sendVoice, getVoice } from "./voice";
import { logError } from "./log";
import { pushStatus, removePushSubscriptions, savePushSubscription } from "./push";
import {
  accountTokenPattern, confirmAccountEmail, replacePassword, requestPasswordReset,
  requireAccountMail, resetPassword, sendAccountLink, validateAccountEmail, verifyLoginPassword,
} from "./account";

const emailInput = t.String({ format: "email", maxLength: 254 });
const newPassword = t.String({ minLength: 12, maxLength: 128 });
const currentPassword = t.String({ minLength: 1, maxLength: 128 });
const accountToken = t.String({ pattern: accountTokenPattern });
// Serialize password operations so their working memory cannot stack up.
let passwordTail = Promise.resolve();
let passwordQueueSize = 0;
function withPasswordBudget<T>(operation: () => Promise<T>): Promise<T> {
  if (passwordQueueSize >= 4)
    throw new HttpError(429, "Too many password requests. Try again shortly.");
  passwordQueueSize++;
  const result = passwordTail.then(operation);
  passwordTail = result.then(() => {}, () => {}).finally(() => { passwordQueueSize--; });
  return result;
}

export function createRoutes(
  prefix = "/api/v1",
  closeSessions?: (userId: string, sessionId?: string) => void,
) {
  return new Elysia({ prefix, normalize: false })
    .post(
      "/auth/register",
      async ({ request, body, set }) => {
        const input = registerSchema.parse(body);
        const user = await withPasswordBudget(() => userRepository.register(input));
        const tokens = await createSession(user);
        set.headers["set-cookie"] = cookies(tokens);
        set.status = 201;
        return { ...publicUser(user), ...(browserSession(request) ? {} : tokens), user: publicUser(user) };
      },
      { body: s.register, transform: s.normalizeIdentity },
    )
    .post(
      "/auth/login",
      async ({ request, body, set }) => {
        const input = loginSchema.parse(body);
        const user = await withPasswordBudget(async () => {
          const account = await userRepository.byIdentity(input.identifier);
          return await verifyLoginPassword(account, input.password) ? account : null;
        });
        if (!user)
          throw new HttpError(401, "Invalid username, email, or password");
        const tokens = await createSession(user);
        set.headers["set-cookie"] = cookies(tokens);
        return { ...publicUser(user), ...(browserSession(request) ? {} : tokens), user: publicUser(user) };
      },
      { body: s.login, transform: s.normalizeIdentity },
    )
    .post(
      "/auth/refresh",
      async ({ request, body, set }) => {
        const token = body?.refreshToken ?? cookie(request, refreshCookie);
        if (!token) throw new HttpError(401, "Refresh token required");
        const tokens = await rotate(token);
        set.headers["set-cookie"] = cookies(tokens);
        return browserSession(request) || !body?.refreshToken ? { ok: true } : tokens;
      },
      {
        body: t.Optional(
          s.strictObject({
            refreshToken: t.Optional(t.String({ maxLength: 4096 })),
          }),
        ),
      },
    )
    .post("/auth/forgot-password", ({ body }) => {
      const email = validateAccountEmail(body.email);
      requireAccountMail();
      void requestPasswordReset(email).catch(error => {
        if (!(error instanceof HttpError)) logError("api.account", "request-reset", error);
      });
      return { ok: true };
    }, { body: s.strictObject({ email: emailInput }), transform: s.normalizeIdentity })
    .post("/auth/reset-password", async ({ body }) => {
      const userId = await withPasswordBudget(() => resetPassword(body.token, body.password));
      closeSessions?.(userId);
      return { ok: true };
    }, { body: s.strictObject({ token: accountToken, password: newPassword }) })
    .post("/auth/email-verification", async ({ request }) => {
      const user = await authenticate(request);
      if (!user.emailVerifiedAt) await sendAccountLink(user, "emailChallenge", user.email);
      return { ok: true };
    })
    .post("/auth/email-verification/confirm", async ({ request, body }) =>
      publicUser(await confirmAccountEmail(await authenticate(request), body.token)),
    { body: s.strictObject({ token: accountToken }) })
    .post("/auth/change-email", async ({ request, body }) => {
      const email = validateAccountEmail(body.email);
      const user = await authenticate(request);
      requireAccountMail();
      rateLimit(`account-email:${user._id}`, 5, 60_000);
      if (email === user.email) throw new HttpError(400, "Enter a different email address");
      const valid = await withPasswordBudget(() => Bun.password.verify(body.currentPassword, user.passwordHash));
      if (!valid) throw new HttpError(400, "Current password is incorrect");
      await sendAccountLink(user, "emailChallenge", email);
      return { ok: true };
    }, { body: s.strictObject({ email: emailInput, currentPassword }), transform: s.normalizeIdentity })
    .post("/auth/change-password", async ({ request, body, set }) => {
      const user = await authenticate(request);
      rateLimit(`account-password:${user._id}`, 5, 60_000);
      const userId = await withPasswordBudget(async () => {
        if (!await Bun.password.verify(body.currentPassword, user.passwordHash))
          throw new HttpError(400, "Current password is incorrect");
        return replacePassword(user, body.password);
      });
      closeSessions?.(userId);
      set.headers["set-cookie"] = cookies(null);
      return { ok: true };
    }, { body: s.strictObject({ currentPassword, password: newPassword }) })
    .post("/auth/logout", async ({ request, set }) => {
      const { user, sessionId } = await authenticateSession(request);
      await revoke(user._id, request);
      closeSessions?.(user._id.toHexString(), sessionId.toHexString());
      await removePushSubscriptions(user._id, sessionId)
        .catch(error => logError("api.push", "logout", error));
      set.headers["set-cookie"] = cookies(null);
      return { ok: true };
    })
    .post("/auth/logout-all", async ({ request, set }) => {
      const user = await authenticate(request);
      await revoke(user._id);
      closeSessions?.(user._id.toHexString());
      set.headers["set-cookie"] = cookies(null);
      return { ok: true };
    })
    .get("/auth/me", async ({ request }) => {
      const user = await authenticate(request);
      const profile = publicUser(user);
      if (new URL(request.url).searchParams.get("include") !== "conversations") return profile;

      try {
        const threads = await conversationRepository.list(user._id);
        return { ...profile, conversations: await serializeThreads(threads, user._id) };
      } catch (error) {
        logError("api.chat", "startup-conversations", error);
        return profile;
      }
    })
    .get("/push", async ({ request }) => {
      const { user, sessionId } = await authenticateSession(request);
      return pushStatus(user._id, sessionId);
    })
    .post("/push", async ({ request, body }) => {
      const { user, sessionId } = await authenticateSession(request);
      await savePushSubscription(user._id, sessionId, body);
      return { ok: true };
    }, {
      body: s.strictObject({
        endpoint: t.String({ maxLength: 2048 }),
        keys: s.strictObject({
          p256dh: t.String({ pattern: "^[A-Za-z0-9_-]{87}$" }),
          auth: t.String({ pattern: "^[A-Za-z0-9_-]{22}$" }),
        }),
      }),
    })
    .delete("/push", async ({ request }) => {
      const { user, sessionId } = await authenticateSession(request);
      await removePushSubscriptions(user._id, sessionId);
      return { ok: true };
    })
    .get("/users/me", async ({ request }) =>
      publicUser(await authenticate(request)),
    )
    .patch(
      "/users/me",
      async ({ request, body }) =>
        userRepository.update((await authenticate(request))._id, body),
      {
        body: s.strictObject(s.profile, { minProperties: 1 }),
        transform: s.normalizeIdentity,
      },
    )
    .post("/users/me/avatar", async ({ request }) => {
      const user = await authenticate(request);
      rateLimit(`profile-photo:${user._id}`, 10);
      return uploadProfilePhoto(request, user._id);
    }, { parse: "none" })
    .get("/users/:userId/avatar/:version", async ({ request, params }) => {
      await authenticate(request);
      return getProfilePhoto(objectId(params.userId), params.version);
    }, { params: s.strictObject({ userId: s.id, version: t.String({ format: "uuid" }) }) })
    .get(
      "/users/search",
      async ({ request, query }) =>
        userRepository.search(query.q, (await authenticate(request))._id),
      {
        query: s.strictObject({ q: t.String({ minLength: 2, maxLength: 30 }) }),
      },
    )
    .get(
      "/users",
      async ({ request, query }) =>
        userRepository.search(query.q, (await authenticate(request))._id),
      {
        query: s.strictObject({ q: t.String({ minLength: 2, maxLength: 30 }) }),
      },
    )
    .get("/contacts", async ({ request }) =>
      contactRepository.list((await authenticate(request))._id),
    )
    .post(
      "/contacts",
      async ({ request, body }) =>
        contactRepository.set(
          (await authenticate(request))._id,
          objectId(body.userId),
          "accepted",
        ),
      { body: s.strictObject({ userId: s.id }) },
    )
    .delete(
      "/contacts/:userId",
      async ({ request, params }) =>
        contactRepository.remove(
          (await authenticate(request))._id,
          objectId(params.userId),
        ),
      { params: s.userParams },
    )
    .post(
      "/contacts/:userId/block",
      async ({ request, params }) =>
        contactRepository.set(
          (await authenticate(request))._id,
          objectId(params.userId),
          "blocked",
        ),
      { params: s.userParams },
    )
    .post(
      "/contacts/:userId/unblock",
      async ({ request, params }) =>
        contactRepository.remove(
          (await authenticate(request))._id,
          objectId(params.userId),
        ),
      { params: s.userParams },
    )
    .post("/conversations/vault", async ({ request }) => {
      const user = await authenticate(request);
      return serializeThread(await conversationRepository.vault(user._id), user._id);
    })
    .post(
      "/conversations/direct",
      async ({ request, body }) => {
        const me = await authenticate(request);
        return serializeThread(
          await conversationRepository.create(
            me._id,
            [objectId(body.userId)],
            "direct",
          ),
          me._id,
        );
      },
      { body: s.strictObject({ userId: s.id }) },
    )
    .post(
      "/conversations/group",
      async ({ request, body, set }) => {
        const me = await authenticate(request);
        set.status = 201;
        return serializeThread(
          await conversationRepository.create(
            me._id,
            body.userIds.map(objectId),
            "group",
            body.name.trim(),
          ),
          me._id,
        );
      },
      {
        body: s.strictObject({
          name: t.String({ minLength: 1, maxLength: 100, pattern: "\\S" }),
          userIds: t.Array(s.id, {
            minItems: 1,
            maxItems: 99,
            uniqueItems: true,
          }),
        }),
      },
    )
    .get("/conversations", async ({ request }) => {
      const me = await authenticate(request);
      return serializeThreads(await conversationRepository.list(me._id), me._id);
    })
    .get(
      "/conversations/:conversationId",
      async ({ request, params }) => {
        const me = await authenticate(request);
        return serializeThread(
          await requireMember(objectId(params.conversationId), me._id),
          me._id,
        );
      },
      { params: s.conversationParams },
    )
    .patch(
      "/conversations/:conversationId",
      async ({ request, params, body }) => {
        const me = await authenticate(request);
        return serializeThread(
          await conversationRepository.update(
            objectId(params.conversationId),
            me._id,
            body,
          ),
          me._id,
        );
      },
      {
        params: s.conversationParams,
        body: s.strictObject({
          name: t.Optional(
            t.String({ minLength: 1, maxLength: 100, pattern: "\\S" }),
          ),
          avatarUrl: s.profile.avatarUrl,
        }),
      },
    )
    .post(
      "/conversations/:conversationId/read",
      async ({ request, params, body }) => {
        const me = await authenticate(request);
        const thread = await requireMember(objectId(params.conversationId), me._id);
        const result = await conversationRepository.read(
          thread,
          me._id,
          body?.messageId ? objectId(body.messageId) : undefined,
        );
        presence.broadcast(
          thread.participants.map((p) => p.userId.toHexString()),
          { type: "message:read", ...result },
        );
        return result;
      },
      { params: s.conversationParams, body: t.Optional(s.strictObject({ messageId: s.id })) },
    )
    .post(
      "/conversations/:conversationId/participants",
      async ({ request, params, body }) => {
        const me = await authenticate(request);
        return serializeThread(
          await conversationRepository.add(
            objectId(params.conversationId),
            me._id,
            body.userIds.map(objectId),
          ),
          me._id,
        );
      },
      {
        params: s.conversationParams,
        body: s.strictObject({
          userIds: t.Array(s.id, {
            minItems: 1,
            maxItems: 99,
            uniqueItems: true,
          }),
        }),
      },
    )
    .get(
      "/conversations/:conversationId/messages",
      async ({ request, params, query }) =>
        history(
          objectId(params.conversationId),
          (await authenticate(request))._id,
          query.cursor ?? query.before,
          query.limit ? Number(query.limit) : 50,
        ),
      {
        params: s.conversationParams,
        query: s.strictObject({
          cursor: t.Optional(t.String({ maxLength: 512 })),
          before: t.Optional(t.String({ maxLength: 512 })),
          limit: t.Optional(t.Numeric({ minimum: 1, maximum: 100 })),
        }),
      },
    )
    .post(
      "/conversations/:conversationId/messages",
      async ({ request, params, body, set }) => {
        set.status = 201;
        return sendMessage(
          objectId(params.conversationId),
          (await authenticate(request))._id,
          body,
        );
      },
      { params: s.conversationParams, body: s.message },
    )
    .post("/conversations/:conversationId/uploads", async ({ request, params, body }) =>
      beginUpload(objectId(params.conversationId), (await authenticate(request))._id, body), {
      params: s.conversationParams,
      body: s.strictObject({ name: t.String({ minLength: 1, maxLength: 255 }), size: t.Integer({ minimum: 1, maximum: 104857600 }), clientMessageId: t.String({ format: "uuid" }) }),
    })
    .post("/uploads/:uploadId/chunks/:index", async ({ request, params }) =>
      putChunk(objectId(params.uploadId), (await authenticate(request))._id, Number(params.index), request), {
      parse: "none", params: s.strictObject({ uploadId: s.id, index: t.String({ pattern: "^[0-9]{1,3}$" }) }),
    })
    .post("/uploads/:uploadId/complete", async ({ request, params }) => finishUpload(objectId(params.uploadId), (await authenticate(request))._id), { params: s.strictObject({ uploadId: s.id }) })
    .delete("/uploads/:uploadId", async ({ request, params }) => cancelUpload(objectId(params.uploadId), (await authenticate(request))._id), { params: s.strictObject({ uploadId: s.id }) })
    .get("/messages/:messageId/file", async ({ request, params }) => downloadFile(objectId(params.messageId), (await authenticate(request))._id, request), { params: s.messageParams })
    .post("/conversations/:conversationId/voice", async ({ request, params, query }) =>
      sendVoice(request, objectId(params.conversationId), (await authenticate(request))._id, query.clientMessageId), {
      parse: "none",
      params: s.conversationParams,
      query: s.strictObject({ clientMessageId: t.String({ format: "uuid" }) }),
    })
    .get("/messages/:messageId/voice", async ({ request, params }) =>
      getVoice(objectId(params.messageId), (await authenticate(request))._id), { params: s.messageParams })
    .post("/messages/:messageId/reaction", async ({ request, params, body }) =>
      reactToMessage(objectId(params.messageId), (await authenticate(request))._id, body.emoji),
      { params: s.messageParams, body: s.reaction })
    .patch(
      "/messages/:messageId",
      async ({ request, params, body }) =>
        changeMessage(
          objectId(params.messageId),
          await authenticate(request),
          body.content,
        ),
      { params: s.messageParams, body: s.strictObject({ content: s.text }) },
    )
    .delete(
      "/messages/:messageId",
      async ({ request, params }) =>
        changeMessage(objectId(params.messageId), await authenticate(request)),
      { params: s.messageParams },
    );
}
