import { t } from "elysia";
import { stickerIds, reactionEmoji, profileAvatars } from "@chat/contracts";
export const strictObject: typeof t.Object = (properties, options) =>
  t.Object(properties, { ...options, additionalProperties: false });
export const id = t.String({ pattern: "^[a-fA-F0-9]{24}$" });
export const text = t.String({ minLength: 1, maxLength: 4000, pattern: "\\S" });
export const profile = {
  displayName: t.Optional(
    t.String({ minLength: 1, maxLength: 80, pattern: "\\S" }),
  ),
  avatarUrl: t.Optional(
    t.Union([
      t.String({ format: "uri", maxLength: 2048, pattern: "^https?://" }),
      ...profileAvatars.map(avatar => t.Literal(avatar.url)),
      t.Null(),
    ]),
  ),
  bio: t.Optional(t.Union([t.String({ maxLength: 500 }), t.Null()])),
};
export const register = strictObject({
  email: t.String({ format: "email", maxLength: 254 }),
  username: t.String({ pattern: "^[a-zA-Z0-9_]{3,30}$" }),
  password: t.String({ minLength: 12, maxLength: 128 }),
  displayName: profile.displayName,
});
const loginPassword = t.String({ minLength: 1, maxLength: 128 });
export const login = t.Union([
  strictObject(
    {
      identifier: t.String({ minLength: 1, maxLength: 254 }),
      password: loginPassword,
    },
    { additionalProperties: false },
  ),
  strictObject(
    {
      username: t.String({ pattern: "^[a-zA-Z0-9_]{3,30}$" }),
      password: loginPassword,
    },
    { additionalProperties: false },
  ),
  strictObject(
    {
      email: t.String({ format: "email", maxLength: 254 }),
      password: loginPassword,
    },
    { additionalProperties: false },
  ),
]);
/** Normalize identities before TypeBox validation; never trim or modify passwords. */
export function normalizeIdentity({ body }: { body: unknown }) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const fields = body as Record<string, unknown>;
  for (const key of ["email", "username", "identifier", "displayName"]) {
    const value = fields[key];
    if (typeof value === "string")
      fields[key] =
        key === "displayName" ? value.trim() : value.trim().toLowerCase();
  }
}
export const message = strictObject({
  content: t.Optional(text),
  text: t.Optional(text),
  clientMessageId: t.String({ format: "uuid" }),
  sticker: t.Optional(t.Union([
    strictObject({ provider: t.Literal("gather"), id: t.Union(stickerIds.map(id => t.Literal(id))) }),
    strictObject({ provider: t.Literal("giphy"), id: t.String({ pattern: "^[a-zA-Z0-9]{1,80}$" }) }),
  ])),
  type: t.Optional(
    t.Union([t.Literal("text"), t.Literal("image"), t.Literal("file")]),
  ),
  replyTo: t.Optional(t.Union([id, t.Null()])),
  attachments: t.Optional(
    t.Array(
      strictObject({
        key: t.String({ minLength: 1, maxLength: 512 }),
        name: t.String({ minLength: 1, maxLength: 255 }),
        mimeType: t.String({ minLength: 1, maxLength: 100 }),
        size: t.Integer({ minimum: 0, maximum: 100000000 }),
      }),
      { maxItems: 10 },
    ),
  ),
});
export const conversationParams = strictObject({ conversationId: id });
export const messageParams = strictObject({ messageId: id });
export const userParams = strictObject({ userId: id });
const { type: messageType, ...sendProperties } = message.properties;
export const socketEvent = t.Union([
  strictObject({
    type: t.Literal("message:send"),
    conversationId: id,
    ...sendProperties,
    messageType,
  }),
  strictObject({
    type: t.Literal("message:edit"),
    messageId: id,
    content: text,
  }),
  strictObject({ type: t.Literal("message:delete"), messageId: id }),
  strictObject({ type: t.Literal("message:read"), conversationId: id, messageId: t.Optional(id) }),
  ...(["typing:start", "typing:stop"] as const).map((type) =>
    strictObject({ type: t.Literal(type), conversationId: id }),
  ),
  strictObject({ type: t.Literal("ping") }),
]);

export const reaction = strictObject({ emoji: t.Union([t.Null(), ...reactionEmoji.map(emoji => t.Literal(emoji))]) });
