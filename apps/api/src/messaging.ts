import { getSticker, stickerSchema, type Sticker, reactionEmoji } from "@chat/contracts";
import { ObjectId } from "mongodb";
import {
  conversations,
  messages,
  mongo,
  type StoredMessage,
  type Account,
  type Attachment,
} from "./database";
import { HttpError } from "./auth";
import { contactRepository, objectId, requireMember } from "./repositories";
import { presence } from "./realtime";
export { objectId, requireMember } from "./repositories";
export const serializeMessage = (m: StoredMessage) => ({
  id: m._id.toHexString(),
  conversationId: m.conversationId.toHexString(),
  senderId: m.senderId.toHexString(),
  type: m.type,
  content: m.deletedAt ? "" : m.content,
  text: m.deletedAt ? "" : m.content,
  attachments: m.deletedAt ? [] : m.attachments,
  sticker: m.deletedAt ? null : m.sticker ?? null,
  reactions: m.deletedAt ? [] : (m.reactions ?? []).map(r => ({ userId: r.userId.toHexString(), emoji: r.emoji })),
  replyTo: m.replyTo?.toHexString() ?? null,
  editedAt: m.editedAt?.toISOString() ?? null,
  deletedAt: m.deletedAt?.toISOString() ?? null,
  clientMessageId: m.clientMessageId,
  sequence: m.sequence,
  createdAt: m.createdAt.toISOString(),
});
export interface SendInput {
  content?: string;
  text?: string;
  sticker?: Sticker;
  clientMessageId: string;
  type?: "text" | "image" | "file";
  attachments?: Attachment[];
  replyTo?: string | null;
}
export async function sendMessage(
  conversationId: ObjectId,
  senderId: ObjectId,
  input: SendInput,
  managedVoice = false,
) {
  if (!managedVoice && input.attachments?.some(a => /^(voice|media):/.test(a.key)))
    throw new HttpError(400, "Managed attachments must use an upload endpoint");
  const thread = await requireMember(conversationId, senderId);
  await contactRepository.checkBlocked(
    senderId,
    thread.participants
      .map((p) => p.userId)
      .filter((id) => !id.equals(senderId)),
  );
  const sticker = input.sticker ? stickerSchema.parse(input.sticker) : undefined;
  if (sticker && (input.attachments?.length || (input.type && input.type !== "text")))
    throw new HttpError(400, "Send stickers separately from attachments");
  const content = sticker
    ? `Sticker · ${sticker.provider === "gather" ? getSticker(sticker.id)!.label : "GIPHY"}`
    : (input.content ?? input.text ?? "").trim();
  if (!content || content.length > 4000)
    throw new HttpError(400, "Message must contain 1–4000 characters");
  const same = (m: StoredMessage) =>
    m.conversationId.equals(conversationId) &&
    m.content === content &&
    m.type === (input.type ?? "text") &&
    JSON.stringify(m.sticker ?? null) === JSON.stringify(sticker ?? null) &&
    JSON.stringify(m.attachments) === JSON.stringify(input.attachments ?? []) &&
    (m.replyTo?.toHexString() ?? null) ===
      (input.replyTo ? objectId(input.replyTo).toHexString() : null);
  const existing = await messages.findOne({
    senderId,
    clientMessageId: input.clientMessageId,
  });
  if (existing) {
    if (!same(existing))
      throw new HttpError(409, "Message identifier already used");
    return serializeMessage(existing);
  }
  if (
    input.replyTo &&
    !(await messages.findOne({
      _id: objectId(input.replyTo),
      conversationId,
      deletedAt: null,
    }))
  )
    throw new HttpError(400, "Reply target not found");
  const session = mongo.startSession();
  let result: StoredMessage | undefined;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const t = await conversations.findOneAndUpdate(
        { _id: conversationId, "participants.userId": senderId },
        { $inc: { sequence: 1 }, $set: { updatedAt: now } },
        { session, returnDocument: "after" },
      );
      if (!t) throw new HttpError(404, "Conversation not found");
      result = {
        _id: new ObjectId(),
        conversationId,
        senderId,
        type: input.type ?? "text",
        content,
        attachments: input.attachments ?? [],
        sticker: sticker ?? null,
        reactions: [],
        replyTo: input.replyTo ? objectId(input.replyTo) : null,
        editedAt: null,
        deletedAt: null,
        createdAt: now,
        clientMessageId: input.clientMessageId,
        sequence: t.sequence,
      };
      await messages.insertOne(result, { session });
      await conversations.updateOne(
        { _id: conversationId },
        {
          $set: {
            lastMessage: {
              messageId: result._id,
              content: content.slice(0, 160),
              senderId,
              createdAt: now,
            },
          },
        },
        { session },
      );
    });
  } catch (e) {
    if ((e as { code: number }).code === 11000) {
      const duplicate = await messages.findOne({
        senderId,
        clientMessageId: input.clientMessageId,
      });
      if (duplicate && same(duplicate)) return serializeMessage(duplicate);
      throw new HttpError(409, "Message identifier already used");
    }
    throw e;
  } finally {
    await session.endSession();
  }
  if (!result) throw Error("Message persistence failed");
  const message = serializeMessage(result);
  const audience = thread.participants.map((p) => p.userId.toHexString());
  presence.broadcast(audience, { type: "message:new", message });
  presence.broadcast(audience, { type: "message.created", message });
  return message;
}
export async function history(
  conversationId: ObjectId,
  userId: ObjectId,
  cursor?: string,
  limit = 50,
) {
  await requireMember(conversationId, userId);
  let before: { createdAt: Date; _id: ObjectId } | undefined;
  if (cursor) {
    try {
      const value = JSON.parse(Buffer.from(cursor, "base64url").toString());
      const date = new Date(value.date);
      if (!Number.isFinite(date.getTime())) throw Error();
      before = { createdAt: date, _id: objectId(value.id) };
    } catch {
      throw new HttpError(400, "Invalid cursor");
    }
  }
  const page = await messages
    .find({
      conversationId,
      ...(before
        ? {
            $or: [
              { createdAt: { $lt: before.createdAt } },
              { createdAt: before.createdAt, _id: { $lt: before._id } },
            ],
          }
        : {}),
    })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray();
  const hasMore = page.length > limit;
  const selected = page.slice(0, limit);
  const last = selected.at(-1);
  return {
    items: selected.reverse().map(serializeMessage),
    hasMore,
    nextCursor:
      hasMore && last
        ? Buffer.from(
            JSON.stringify({
              date: last.createdAt.toISOString(),
              id: last._id.toHexString(),
            }),
          ).toString("base64url")
        : null,
  };
}
export async function changeMessage(
  id: ObjectId,
  user: Account,
  content?: string,
) {
  const m = await messages.findOne({ _id: id });
  if (!m) throw new HttpError(404, "Message not found");
  const thread = await requireMember(m.conversationId, user._id);
  if (!m.senderId.equals(user._id) && user.role !== "admin")
    throw new HttpError(403, "You do not own this message");
  if (m.deletedAt) throw new HttpError(409, "Message already deleted");
  if (m.sticker && content !== undefined) throw new HttpError(400, "Stickers cannot be edited");
  const now = new Date();
  const result = await messages.findOneAndUpdate(
    { _id: id, deletedAt: null },
    {
      $set:
        content === undefined
          ? { deletedAt: now, content: "", attachments: [], sticker: null, reactions: [] }
          : { content: content.trim(), editedAt: now },
    },
    { returnDocument: "after" },
  );
  if (!result) throw new HttpError(409, "Message already deleted");
  await conversations.updateOne(
    { _id: m.conversationId, "lastMessage.messageId": id },
    {
      $set: {
        "lastMessage.content":
          content === undefined ? "" : content.trim().slice(0, 160),
        updatedAt: now,
      },
    },
  );
  if (content === undefined) {
    for (const attachment of m.attachments) {
      if (/^media:[a-f0-9]{24}$/.test(attachment.key)) {
        try { await (await import("./files")).removeStoredFile(objectId(attachment.key.slice(6))); }
        catch { console.warn("Deleted attachment is inaccessible; cleanup will need retry."); }
      }
      if (/^voice:[a-f0-9]{24}$/.test(attachment.key)) {
        try { await (await import("./database")).db.collection("voice_clips").deleteOne({ _id: objectId(attachment.key.slice(6)) }); }
        catch { console.warn("Deleted voice message is inaccessible; stored clip cleanup failed."); }
      }
    }
  }
  const message = serializeMessage(result);
  presence.broadcast(
    thread.participants.map((p) => p.userId.toHexString()),
    {
      type: content === undefined ? "message:deleted" : "message:updated",
      message,
    },
  );
  return message;
}

export async function reactToMessage(id: ObjectId, userId: ObjectId, emoji: string | null) {
  if (emoji !== null && !reactionEmoji.includes(emoji as typeof reactionEmoji[number]))
    throw new HttpError(400, "Unsupported reaction");
  const m = await messages.findOne({ _id: id, deletedAt: null });
  if (!m) throw new HttpError(404, "Message not found");
  const thread = await requireMember(m.conversationId, userId);
  await contactRepository.checkBlocked(userId, thread.participants.map(p => p.userId).filter(id => !id.equals(userId)));
  // One reaction per member, replaced atomically so concurrent taps cannot duplicate it.
  const result = await messages.findOneAndUpdate({ _id: id, deletedAt: null }, [{ $set: {
    reactions: { $concatArrays: [
      { $filter: { input: { $ifNull: ["$reactions", []] }, as: "r", cond: { $ne: ["$$r.userId", userId] } } },
      emoji === null ? [] : [{ userId, emoji }],
    ] },
  } }], { returnDocument: "after" });
  if (!result) throw new HttpError(409, "Message already deleted");
  const message = serializeMessage(result);
  presence.broadcast(thread.participants.map(p => p.userId.toHexString()), { type: "message:updated", message });
  return message;
}
