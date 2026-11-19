import { z } from "zod";
import { stickerIds } from "./stickers";
export * from "./stickers";
export * from "./avatars";
export const MESSAGE_RETENTION_MS = 24 * 60 * 60 * 1000;
export const PLAZA_VISITOR_COUNT = 5;
export const PLAZA_BOUNDS = { minX: -4.65, maxX: 4.65, minZ: -3.28, maxZ: 5.15, maxJump: .85 } as const;
export const stickerSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("gather"), id: z.enum(stickerIds) }),
  z.object({ provider: z.literal("giphy"), id: z.string().regex(/^[a-zA-Z0-9]{1,80}$/) }),
]);
export type Sticker = z.infer<typeof stickerSchema>;
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9_]+$/);
const identifier = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (value) =>
      email.safeParse(value).success || username.safeParse(value).success,
    "Enter a valid username or email address",
  );
export const registerSchema = z.strictObject({
  email,
  username,
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(80).optional(),
});
const password = z.string().min(1).max(128);
export const loginSchema = z
  .union([
    z.strictObject({ identifier, password }),
    z.strictObject({ username, password }),
    z.strictObject({ email, password }),
  ])
  .transform((input) => ({
    identifier:
      "identifier" in input
        ? input.identifier
        : "username" in input
          ? input.username
          : input.email,
    password: input.password,
  }));
export const messageSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  clientMessageId: z.uuid(),
});
export const directSchema = z.object({
  userId: z.string().regex(/^[a-f\d]{24}$/i),
});
const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const date = z.iso.datetime();
const plazaVisitorSchema = z.object({
  id: objectId,
  username: z.string().min(1).max(30),
  avatarUrl: z.string().nullable(),
});
export type PlazaVisitor = z.infer<typeof plazaVisitorSchema>;
export const plazaVisitorsSchema = z.array(plazaVisitorSchema).max(PLAZA_VISITOR_COUNT);
export const userResponseSchema = z.object({
  id: objectId,
  username: z.string().min(1),
  email: z.email().optional(),
  displayName: z.string().optional(),
  avatarUrl: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  role: z.enum(["user", "admin"]).optional(),
  createdAt: date.optional(),
});
export const authResponseSchema = userResponseSchema.extend({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  user: userResponseSchema,
});
export const conversationResponseSchema = z.object({
  id: objectId,
  type: z.enum(["direct", "group", "vault"]),
  name: z.string().nullable().optional(),
  peer: userResponseSchema,
  updatedAt: date,
  lastMessage: z
    .object({ content: z.string(), senderId: objectId, createdAt: date.optional() })
    .nullable()
    .optional(),
  participants: z.array(z.object({ userId: objectId })).optional(),
});
export const messageResponseSchema = z.object({
  id: objectId,
  conversationId: objectId,
  senderId: objectId,
  text: z.string(),
  content: z.string().optional(),
  sticker: stickerSchema.nullable().optional(),
  reactions: z.array(z.object({ userId: objectId, emoji: z.string() })).optional(),
  attachments: z.array(z.object({ key: z.string(), name: z.string(), mimeType: z.string(), size: z.number() })).optional(),
  clientMessageId: z.uuid(),
  sequence: z.number().int().positive(),
  createdAt: date,
  editedAt: date.nullable().optional(),
  deletedAt: date.nullable().optional(),
  replyTo: objectId.nullable().optional(),
});
export const historyResponseSchema = z.object({
  items: z.array(messageResponseSchema),
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});
export const userListResponseSchema = z.array(userResponseSchema);
export const conversationListResponseSchema = z.array(
  conversationResponseSchema,
);
export type User = z.infer<typeof userResponseSchema>;
export type Conversation = z.infer<typeof conversationResponseSchema>;
export type Message = z.infer<typeof messageResponseSchema>;
export type ServerEvent =
  | { type: "message.created"; message: Message }
  | { type: "ready"; onlineUserIds?: string[] };

export type ResponseSchema<T> = z.ZodType<T>;
export const serverEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ready"),
    onlineUserIds: z.array(objectId).optional(),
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
  }),
  z.object({ type: z.literal("pong") }),
  z.object({
    type: z.literal("error"),
    error: z.object({ code: z.number(), message: z.string() }),
  }),
]);

export const uploadResponseSchema = z.object({ id: objectId, chunkSize: z.number().int().positive(), received: z.array(z.number().int().nonnegative()), status: z.enum(["uploading", "sealing", "sent"]) });
export type UploadSession = z.infer<typeof uploadResponseSchema>;
