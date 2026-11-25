import { logError } from "./log";
import { getSticker, stickerSchema, type Sticker, reactionEmoji } from "@chat/contracts";
import { ObjectId } from "mongodb";
import {
  conversations,
  db,
  messageCutoff,
  messages,
  mongo,
  type StoredMessage,
  type Account,
  type Attachment,
} from "./database";
import { HttpError } from "./auth";
import { contactRepository, objectId, requireMember } from "./repositories";
import { presence } from "./realtime";
import { openText, sealText } from "./private-storage";
import { notifyNewMessage } from "./push";
export { objectId, requireMember } from "./repositories";
export const messageText = (message: StoredMessage) => openText(message, `message:${message.conversationId}:${message._id}:${message.senderId}`);
export const serializeMessage = (m: StoredMessage) => {
  const content = m.deletedAt ? "" : messageText(m);
  return {
    id: m._id.toHexString(),
    conversationId: m.conversationId.toHexString(),
    senderId: m.senderId.toHexString(),
    type: m.type,
    content,
    text: content,
    attachments: m.deletedAt ? [] : m.attachments,
    sticker: m.deletedAt ? null : m.sticker ?? null,
    reactions: m.deletedAt ? [] : (m.reactions ?? []).map(r => ({ userId: r.userId.toHexString(), emoji: r.emoji })),
    replyTo: m.replyTo?.toHexString() ?? null,
    editedAt: m.editedAt?.toISOString() ?? null,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    clientMessageId: m.clientMessageId,
    sequence: m.sequence,
    createdAt: m.createdAt.toISOString(),
  };
};
export interface SendInput {
  content?: string;
  text?: string;
  sticker?: Sticker;
  clientMessageId: string;
  type?: "text" | "image" | "file";
  attachments?: Attachment[];
  replyTo?: string | null;
}
async function removeMessageAttachment(attachment: Attachment) {
  const match = /^(media|voice):([a-f0-9]{24})$/.exec(attachment.key);
  if (!match) return;
  const id = objectId(match[2]!);
  if (match[1] === "media") await (await import("./files")).removeStoredFile(id);
  else await db.collection("voice_clips").deleteOne({ _id: id });
}

export async function purgeExpiredMessages(cutoff = messageCutoff()) {
  await conversations.updateMany(
    { "lastMessage.createdAt": { $lte: cutoff } },
    { $unset: { lastMessage: "" } },
  );
  const expired = messages.find(
    { createdAt: { $lte: cutoff } },
    { projection: { _id: 1, attachments: 1 } },
  ).batchSize(100);
  let removable: ObjectId[] = [];
  for await (const message of expired) {
    try {
      // Retain the attachment references until storage cleanup succeeds.
      for (const attachment of message.attachments ?? [])
        await removeMessageAttachment(attachment);
    } catch (error) {
      logError("api.messaging", "retention.attachment", error);
      continue;
    }
    removable.push(message._id);
    if (removable.length === 100) {
      await messages.deleteMany({ _id: { $in: removable }, createdAt: { $lte: cutoff } });
      removable = [];
    }
  }
  if (removable.length)
    await messages.deleteMany({ _id: { $in: removable }, createdAt: { $lte: cutoff } });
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
    messageText(m) === content &&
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
    if (existing.createdAt <= messageCutoff())
      throw new HttpError(410, "Message expired");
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
      createdAt: { $gt: messageCutoff() },
    }))
  )
    throw new HttpError(400, "Reply target not found");
  const session = mongo.startSession();
  let result: StoredMessage | undefined;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const messageId = new ObjectId();
      const t = await conversations.findOneAndUpdate(
        { _id: conversationId, "participants.userId": senderId },
        {
          $inc: { sequence: 1 },
          $set: {
            updatedAt: now,
            lastMessage: { messageId, content: "", sealedContent: sealText(content.slice(0, 160), `preview:${conversationId}:${messageId}:${senderId}`), senderId, createdAt: now },
          },
        },
        { session, returnDocument: "after", projection: { sequence: 1 } },
      );
      if (!t) throw new HttpError(404, "Conversation not found");
      result = {
        _id: messageId,
        conversationId,
        senderId,
        type: input.type ?? "text",
        content: "",
        sealedContent: sealText(content, `message:${conversationId}:${messageId}:${senderId}`),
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
    });
  } catch (e) {
    if ((e as { code: number }).code === 11000) {
      const duplicate = await messages.findOne({
        senderId,
        clientMessageId: input.clientMessageId,
      });
      if (duplicate && duplicate.createdAt <= messageCutoff())
        throw new HttpError(410, "Message expired");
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
  const recipients = thread.participants.map(p => p.userId).filter(id => !id.equals(senderId));
  void notifyNewMessage(recipients, message.conversationId)
    .catch(error => logError("api.push", "dispatch", error));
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
      createdAt: { $gt: messageCutoff() },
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
  const m = await messages.findOne({ _id: id, createdAt: { $gt: messageCutoff() } });
  if (!m) throw new HttpError(404, "Message not found");
  const thread = await requireMember(m.conversationId, user._id);
  if (!m.senderId.equals(user._id))
    throw new HttpError(403, "You do not own this message");
  if (m.deletedAt) throw new HttpError(409, "Message already deleted");
  if (m.sticker && content !== undefined) throw new HttpError(400, "Stickers cannot be edited");
  const now = new Date();
  const text = content?.trim();
  if (text !== undefined && (!text || text.length > 4000))
    throw new HttpError(400, "Message must contain 1–4000 characters");
  const session = mongo.startSession();
  let result: StoredMessage | undefined;
  try {
    await session.withTransaction(async () => {
      const update = text === undefined
        ? { $set: { deletedAt: now, content: "", sticker: null, reactions: [] }, $unset: { sealedContent: "" as const } }
        : { $set: { content: "", sealedContent: sealText(text, `message:${m.conversationId}:${id}:${m.senderId}`), editedAt: now } };
      const changed = await messages.findOneAndUpdate(
        { _id: id, senderId: user._id, deletedAt: null, createdAt: { $gt: messageCutoff() } },
        update,
        { session, returnDocument: "after" },
      );
      if (!changed) throw new HttpError(409, "Message already deleted");
      await conversations.updateOne(
        { _id: m.conversationId, "lastMessage.messageId": id },
        {
          $set: {
            "lastMessage.content": "",
            updatedAt: now,
            ...(text === undefined ? {} : {
              "lastMessage.sealedContent": sealText(text.slice(0, 160), `preview:${m.conversationId}:${id}:${m.senderId}`),
            }),
          },
          ...(text === undefined ? { $unset: { "lastMessage.sealedContent": "" } } : {}),
        },
        { session },
      );
      result = changed;
    });
  } finally {
    await session.endSession();
  }
  if (!result) throw Error("Message update failed");
  if (content === undefined) {
    try {
      for (const attachment of m.attachments) await removeMessageAttachment(attachment);
      if (m.attachments.length) await messages.updateOne({ _id: id }, { $set: { attachments: [] } });
    } catch (error) {
      // Keep the references for the retention job if storage cleanup fails.
      logError("api.messaging", "attachment.cleanup", error);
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
  const m = await messages.findOne({ _id: id, deletedAt: null, createdAt: { $gt: messageCutoff() } });
  if (!m) throw new HttpError(404, "Message not found");
  const thread = await requireMember(m.conversationId, userId);
  await contactRepository.checkBlocked(userId, thread.participants.map(p => p.userId).filter(id => !id.equals(userId)));
  // One reaction per member, replaced atomically so concurrent taps cannot duplicate it.
  const result = await messages.findOneAndUpdate({ _id: id, deletedAt: null, createdAt: { $gt: messageCutoff() } }, [{ $set: {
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
