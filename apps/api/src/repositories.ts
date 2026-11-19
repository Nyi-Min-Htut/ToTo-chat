import { ObjectId } from "mongodb";
import { PLAZA_VISITOR_COUNT } from "@chat/contracts";
import { legoAvatars } from "@chat/contracts/avatars";
import {
  contacts,
  conversations,
  messageCutoff,
  users,
  type Account,
  type Thread,
} from "./database";
import { HttpError, peerProfile, publicUser } from "./auth";
export function objectId(value: string) {
  if (!/^[a-f\d]{24}$/i.test(value))
    throw new HttpError(400, "Invalid identifier");
  return new ObjectId(value);
}
export const userRepository = {
  async register(input: {
    email: string;
    username: string;
    password: string;
    displayName?: string;
  }) {
    const now = new Date();
    const user: Account = {
      _id: new ObjectId(),
      email: input.email.trim().toLowerCase(),
      username: input.username.trim().toLowerCase(),
      passwordHash: await Bun.password.hash(input.password, {
        algorithm: "argon2id",
        memoryCost: 65536,
        timeCost: 3,
      }),
      displayName: input.displayName?.trim() || input.username,
      avatarUrl: legoAvatars[Math.floor(Math.random() * legoAvatars.length)]!.url,
      bio: null,
      role: "user",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    await users.insertOne(user);
    return user;
  },
  byIdentity: (identifier: string) => {
    const value = identifier.trim().toLowerCase();
    return users.findOne({
      ...(value.includes("@") ? { email: value } : { username: value }),
      isActive: true,
    });
  },
  async search(q: string, me: ObjectId) {
    const escaped = q
      .trim()
      .toLowerCase()
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (
      await users
        .find({
          _id: { $ne: me },
          isActive: true,
          username: { $regex: `^${escaped}` },
        })
        .limit(20)
        .toArray()
    ).map(peerProfile);
  },
  async plazaVisitors(me: ObjectId) {
    const blocked = await contacts.find({
      status: "blocked",
      $or: [{ ownerId: me }, { contactUserId: me }],
    }, { projection: { ownerId: 1, contactUserId: 1 } }).toArray();
    const excluded = [me, ...blocked.map(contact => contact.ownerId.equals(me) ? contact.contactUserId : contact.ownerId)];
    const visitors = await users.aggregate<Pick<Account, "_id" | "username" | "avatarUrl">>([
      { $match: { _id: { $nin: excluded } } },
      { $project: { username: 1, avatarUrl: 1 } },
      { $sample: { size: PLAZA_VISITOR_COUNT } },
    ]).toArray();
    return visitors.map(visitor => ({
      id: visitor._id.toHexString(),
      username: visitor.username,
      avatarUrl: legoAvatars.find(avatar => avatar.url === visitor.avatarUrl)?.url ?? null,
    }));
  },
  async update(
    id: ObjectId,
    patch: Partial<Pick<Account, "displayName" | "avatarUrl" | "bio">>,
  ) {
    const u = await users.findOneAndUpdate(
      { _id: id },
      {
        $set: {
          ...(patch.displayName !== undefined
            ? { displayName: patch.displayName.trim() }
            : {}),
          ...(patch.avatarUrl !== undefined
            ? { avatarUrl: patch.avatarUrl }
            : {}),
          ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );
    if (!u) throw new HttpError(404, "User not found");
    return publicUser(u);
  },
  async require(ids: ObjectId[], includeInactive = false) {
    if (
      (await users.countDocuments({ _id: { $in: ids }, ...(includeInactive ? {} : { isActive: true }) })) !==
      ids.length
    )
      throw new HttpError(400, "Unknown participant");
  },
};
export const contactRepository = {
  async list(ownerId: ObjectId) {
    return (await contacts.find({ ownerId }).limit(100).toArray()).map((c) => ({
      id: c._id.toHexString(),
      userId: c.contactUserId.toHexString(),
      status: c.status,
    }));
  },
  async set(
    ownerId: ObjectId,
    contactUserId: ObjectId,
    status: "accepted" | "blocked",
  ) {
    if (ownerId.equals(contactUserId))
      throw new HttpError(400, "Choose another user");
    await userRepository.require([contactUserId]);
    await contacts.updateOne(
      { ownerId, contactUserId },
      {
        $set: { status, updatedAt: new Date() },
        $setOnInsert: { _id: new ObjectId(), createdAt: new Date() },
      },
      { upsert: true },
    );
    return { userId: contactUserId.toHexString(), status };
  },
  async remove(ownerId: ObjectId, contactUserId: ObjectId) {
    await contacts.deleteOne({ ownerId, contactUserId });
    return { ok: true };
  },
  async checkBlocked(sender: ObjectId, participants: ObjectId[]) {
    if (
      await contacts.findOne({
        $or: [
          { ownerId: sender, contactUserId: { $in: participants } },
          { ownerId: { $in: participants }, contactUserId: sender },
        ],
        status: "blocked",
      })
    )
      throw new HttpError(403, "Messaging is blocked");
  },
};
export async function requireMember(id: ObjectId, userId: ObjectId) {
  const thread = await conversations.findOne({
    _id: id,
    "participants.userId": userId,
  });
  if (!thread) throw new HttpError(404, "Conversation not found");
  return thread;
}
export async function serializeThread(t: Thread, me: ObjectId, peers?: ReadonlyMap<string, Account>) {
  const peerId = t.participants.find((p) => !p.userId.equals(me))?.userId;
  const peer = peerId ? (peers ? peers.get(peerId.toHexString()) ?? null : await users.findOne({ _id: peerId })) : null;
  return {
    id: t._id.toHexString(),
    type: t.type,
    name: t.name,
    avatarUrl: t.avatarUrl,
    participants: t.participants.map((p) => ({
      userId: p.userId.toHexString(),
      joinedAt: p.joinedAt.toISOString(),
      lastReadAt: p.lastReadAt?.toISOString() ?? null,
    })),
    createdBy: t.createdBy.toHexString(),
    lastMessage: t.lastMessage && t.lastMessage.createdAt > messageCutoff()
      ? {
          ...t.lastMessage,
          messageId: t.lastMessage.messageId.toHexString(),
          senderId: t.lastMessage.senderId.toHexString(),
          createdAt: t.lastMessage.createdAt.toISOString(),
        }
      : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    peer: peer
      ? peerProfile(peer)
      : { id: me.toHexString(), username: t.name ?? "Group" },
  };
}
export async function serializeThreads(threads: Thread[], me: ObjectId) {
  const ids = [...new Map(threads.flatMap(thread => {
    const peer = thread.participants.find(p => !p.userId.equals(me));
    return peer ? [[peer.userId.toHexString(), peer.userId] as const] : [];
  })).values()];
  const peers = new Map((ids.length ? await users.find({ _id: { $in: ids } }).toArray() : []).map(user => [user._id.toHexString(), user]));
  return Promise.all(threads.map(thread => serializeThread(thread, me, peers)));
}
export const conversationRepository = {
  async vault(me: ObjectId) {
    const now = new Date();
    const initial: Thread = { _id: new ObjectId(), type: "vault", name: "My devices", avatarUrl: null,
      participants: [{ userId: me, joinedAt: now, lastReadAt: null }], participantKey: null,
      createdBy: me, createdAt: now, updatedAt: now, sequence: 0 };
    try {
      const result = await conversations.findOneAndUpdate({ type: "vault", createdBy: me }, { $setOnInsert: initial }, { upsert: true, returnDocument: "after" });
      return result!;
    } catch (error) {
      if ((error as { code: number }).code === 11000) {
        const result = await conversations.findOne({ type: "vault", createdBy: me });
        if (result) return result;
      }
      throw error;
    }
  },
  async create(
    me: ObjectId,
    ids: ObjectId[],
    type: "direct" | "group",
    name: string | null = null,
  ) {
    const all = [
      ...new Map([me, ...ids].map((id) => [id.toHexString(), id])).values(),
    ];
    if (type === "direct" && all.length !== 2)
      throw new HttpError(400, "Choose another user");
    await userRepository.require(all, type === "direct");
    await contactRepository.checkBlocked(
      me,
      all.filter((id) => !id.equals(me)),
    );
    const now = new Date();
    const participantKey =
      type === "direct"
        ? all
            .map((id) => id.toHexString())
            .sort()
            .join(":")
        : null;
    const thread: Thread = {
      _id: new ObjectId(),
      type,
      name,
      avatarUrl: null,
      participants: all.map((userId) => ({
        userId,
        joinedAt: now,
        lastReadAt: null,
      })),
      participantKey,
      createdBy: me,
      createdAt: now,
      updatedAt: now,
      sequence: 0,
    };
    try {
      await conversations.insertOne(thread);
      return thread;
    } catch (e) {
      if (type === "direct" && (e as { code: number }).code === 11000) {
        const existing = await conversations.findOne({ type, participantKey });
        if (existing) return existing;
      }
      throw e;
    }
  },
  list: (me: ObjectId) =>
    conversations
      .find({ "participants.userId": me })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray(),
  async update(
    id: ObjectId,
    me: ObjectId,
    patch: { name?: string; avatarUrl?: string | null },
  ) {
    const t = await requireMember(id, me);
    if (t.type !== "group" || !t.createdBy.equals(me))
      throw new HttpError(403, "Only the group creator may update this group");
    await conversations.updateOne(
      { _id: id },
      {
        $set: {
          ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
          ...(patch.avatarUrl !== undefined
            ? { avatarUrl: patch.avatarUrl }
            : {}),
          updatedAt: new Date(),
        },
      },
    );
    return requireMember(id, me);
  },
  async add(id: ObjectId, me: ObjectId, ids: ObjectId[]) {
    const t = await requireMember(id, me);
    if (t.type !== "group" || !t.createdBy.equals(me))
      throw new HttpError(403, "Only the group creator may add participants");
    await userRepository.require(ids);
    const fresh = [
      ...new Map(ids.map((i) => [i.toHexString(), i])).values(),
    ].filter((i) => !t.participants.some((p) => p.userId.equals(i)));
    if (t.participants.length + fresh.length > 100)
      throw new HttpError(400, "Group is full");
    await conversations.updateOne(
      { _id: id },
      {
        $addToSet: {
          participants: {
            $each: fresh.map((userId) => ({
              userId,
              joinedAt: new Date(),
              lastReadAt: null,
            })),
          },
        },
        $set: { updatedAt: new Date() },
      },
    );
    return requireMember(id, me);
  },
  async read(id: ObjectId, me: ObjectId) {
    await requireMember(id, me);
    const readAt = new Date();
    await conversations.updateOne(
      { _id: id, "participants.userId": me },
      { $set: { "participants.$.lastReadAt": readAt } },
    );
    return {
      conversationId: id.toHexString(),
      userId: me.toHexString(),
      readAt: readAt.toISOString(),
    };
  },
  async audience(me: ObjectId) {
    const threads = await conversations
      .find({ "participants.userId": me })
      .toArray();
    return [
      ...new Set(
        threads.flatMap((t) =>
          t.participants.map((p) => p.userId.toHexString()),
        ),
      ),
    ];
  },
};
