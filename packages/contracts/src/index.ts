import { z } from "zod/mini";
import { stickerIds } from "./stickers";
export * from "./stickers";
export * from "./avatars";
export const MESSAGE_RETENTION_MS = 24 * 60 * 60 * 1000;
export const stickerSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("gather"), id: z.enum(stickerIds) }),
  z.object({ provider: z.literal("giphy"), id: z.string().check(z.regex(/^[a-zA-Z0-9]{1,80}$/)) }),
]);
export type Sticker = z.infer<typeof stickerSchema>;
export const emailSchema = z.pipe(z.string().check(z.trim(), z.toLowerCase()), z.email().check(z.maxLength(254)));
const username = z.string().check(z.trim(), z.toLowerCase(), z.minLength(3), z.maxLength(30), z.regex(/^[a-z0-9_]+$/));
const identifier = z.string().check(
  z.trim(),
  z.toLowerCase(),
  z.refine(
    (value) => emailSchema.safeParse(value).success || username.safeParse(value).success,
    "Enter a valid username or email address",
  ),
);
export const registerSchema = z.strictObject({
  email: emailSchema,
  username,
  password: z.string().check(z.minLength(12), z.maxLength(128)),
  displayName: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(80))),
});
const password = z.string().check(z.minLength(1), z.maxLength(128));
export const loginSchema = z.pipe(
  z.union([
    z.strictObject({ identifier, password }),
    z.strictObject({ username, password }),
    z.strictObject({ email: emailSchema, password }),
  ]),
  z.transform((input) => ({
    identifier:
      "identifier" in input
        ? input.identifier
        : "username" in input
          ? input.username
          : input.email,
    password: input.password,
  })),
);
export const messageSchema = z.object({
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(4000)),
  clientMessageId: z.uuid(),
});
export const directSchema = z.object({
  userId: z.string().check(z.regex(/^[a-f\d]{24}$/i)),
});
const objectId = z.string().check(z.regex(/^[a-f\d]{24}$/i));
const date = z.iso.datetime();
export const userResponseSchema = z.object({
  id: objectId,
  username: z.string().check(z.minLength(1)),
  email: z.optional(z.email()),
  emailVerified: z.optional(z.boolean()),
  accountEmailEnabled: z.optional(z.boolean()),
  displayName: z.optional(z.string()),
  avatarUrl: z.nullish(z.string()),
  bio: z.nullish(z.string()),
  role: z.optional(z.enum(["user", "admin"])),
  createdAt: z.optional(date),
});
export const browserAuthResponseSchema = z.object({ user: userResponseSchema });
export const authResponseSchema = z.extend(userResponseSchema, {
  accessToken: z.string().check(z.minLength(1)),
  refreshToken: z.string().check(z.minLength(1)),
  user: userResponseSchema,
});
export const conversationResponseSchema = z.object({
  id: objectId,
  type: z.enum(["direct", "group", "vault"]),
  name: z.nullish(z.string()),
  peer: userResponseSchema,
  updatedAt: date,
  lastSequence: z.optional(z.int().check(z.nonnegative())),
  lastMessage: z.nullish(z.object({
    content: z.string(), senderId: objectId, createdAt: z.optional(date), messageId: z.optional(objectId),
  })),
  participants: z.optional(z.array(z.object({ userId: objectId, lastReadSequence: z.optional(z.int().check(z.nonnegative())) }))),
});
export const messageResponseSchema = z.object({
  id: objectId,
  conversationId: objectId,
  senderId: objectId,
  text: z.string(),
  content: z.optional(z.string()),
  sticker: z.nullish(stickerSchema),
  reactions: z.optional(z.array(z.object({ userId: objectId, emoji: z.string() }))),
  attachments: z.optional(z.array(z.object({ key: z.string(), name: z.string(), mimeType: z.string(), size: z.number() }))),
  clientMessageId: z.uuid(),
  sequence: z.int().check(z.positive()),
  createdAt: date,
  editedAt: z.nullish(date),
  deletedAt: z.nullish(date),
  replyTo: z.nullish(objectId),
});
export const historyResponseSchema = z.object({
  items: z.array(messageResponseSchema),
  nextCursor: z.nullable(z.string()),
  hasMore: z.boolean(),
});
export const userListResponseSchema = z.array(userResponseSchema);
export const conversationListResponseSchema = z.array(
  conversationResponseSchema,
);
export const startupUserResponseSchema = z.extend(userResponseSchema, {
  conversations: z.optional(conversationListResponseSchema),
});
export type User = z.infer<typeof userResponseSchema>;
export type Conversation = z.infer<typeof conversationResponseSchema>;
export type Message = z.infer<typeof messageResponseSchema>;
export type ServerEvent =
  | { type: "message.created"; message: Message }
  | { type: "ready"; onlineUserIds?: string[] };

export type ResponseSchema<T> = Pick<z.ZodMiniType<T>, "safeParse">;
export const serverEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ready"),
    onlineUserIds: z.optional(z.array(objectId)),
  }),
  ...(
    [
      "message:new",
      "message.created",
      "message:updated",
      "message:deleted",
    ] as const
  ).map((type) =>
    z.object({ type: z.literal(type), message: messageResponseSchema }),
  ),
  ...(["presence:online", "presence:offline"] as const).map((type) =>
    z.object({ type: z.literal(type), userId: objectId }),
  ),
  ...(["typing:start", "typing:stop"] as const).map((type) =>
    z.object({
      type: z.literal(type),
      userId: objectId,
      conversationId: objectId,
    }),
  ),
  z.object({
    type: z.literal("message:read"),
    userId: objectId,
    conversationId: objectId,
    readAt: date,
    sequence: z.optional(z.int().check(z.nonnegative())),
  }),
  z.object({ type: z.literal("pong") }),
  z.object({
    type: z.literal("error"),
    error: z.object({ code: z.number(), message: z.string() }),
  }),
]);

export const uploadResponseSchema = z.object({ id: objectId, chunkSize: z.int().check(z.positive()), received: z.array(z.int().check(z.nonnegative())), status: z.enum(["uploading", "sealing", "sent"]) });
export type UploadSession = z.infer<typeof uploadResponseSchema>;
