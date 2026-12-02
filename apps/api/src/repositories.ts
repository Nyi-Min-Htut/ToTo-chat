import { profilePhotos } from "./profile-photo";
import { newPasswordHash } from "./account";
import { openText } from "./private-storage";
import { ObjectId, type ClientSession } from "mongodb";
import { legoAvatars } from "@chat/contracts/avatars";
import {
  contacts,
  conversations,
  messageCutoff,
  messages,
  mongo,
  users,
  type Account,
  type Thread,
} from "./database";
import { HttpError, peerProfile, peerProjection, publicUser, type PeerAccount } from "./auth";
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
      passwordHash: await newPasswordHash(input.password),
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
        .find<PeerAccount>({
          _id: { $ne: me },
          isActive: true,
          username: { $regex: `^${escaped}` },
        }, { projection: peerProjection })
        .limit(20)
        .toArray()
    ).map(peerProfile);
  },
  async update(
    id: ObjectId,
    patch: Partial<Pick<Account, "displayName" | "avatarUrl" | "bio">>,
  ) {
    async function update(session?: ClientSession) {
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
        { session, returnDocument: "after" },
      );
      if (!u) throw new HttpError(404, "User not found");
      if (session) await profilePhotos.deleteOne({ _id: id }, { session });
      return publicUser(u);
    }
    return patch.avatarUrl === undefined
      ? update()
      : mongo.withSession(session => session.withTransaction(() => update(session)));
  },
  async require(ids: ObjectId[]) {
    if (
      (await users.countDocuments({ _id: { $in: ids }, isActive: true })) !==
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
export async function serializeThread(t: Thread, me: ObjectId, peers?: ReadonlyMap<string, PeerAccount>) {
  const peerId = t.participants.find((p) => !p.userId.equals(me))?.userId;
  const peer = peerId ? (peers ? peers.get(peerId.toHexString()) ?? null : await users.findOne<PeerAccount>({ _id: peerId }, { projection: peerProjection })) : null;
  return {
    id: t._id.toHexString(),
    type: t.type,
    name: t.name,
    avatarUrl: t.avatarUrl,
    participants: t.participants.map((p) => ({
      userId: p.userId.toHexString(),
      joinedAt: p.joinedAt.toISOString(),
      lastReadAt: p.lastReadAt?.toISOString() ?? null,
      lastReadSequence: p.lastReadSequence ?? 0,
    })),
    createdBy: t.createdBy.toHexString(),
    lastSequence: t.sequence,
    lastMessage: t.lastMessage && t.lastMessage.createdAt > messageCutoff()
      ? {
          content: openText(t.lastMessage, `preview:${t._id}:${t.lastMessage.messageId}:${t.lastMessage.senderId}`),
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
  const peers = new Map((ids.length ? await users.find<PeerAccount>({ _id: { $in: ids } }, { projection: peerProjection }).toArray() : []).map(user => [user._id.toHexString(), user]));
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
    await userRepository.require(all);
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
  async read(thread: Thread, me: ObjectId, through?: ObjectId) {
    const id = thread._id;
    const message = through && await messages.findOne(
      { _id: through, conversationId: id }, { projection: { sequence: 1 } },
    );
    if (through && !message) throw new HttpError(404, "Message not found");
    const sequence = message ? message.sequence : thread.sequence;
    const readAt = new Date();
    await conversations.updateOne(
      { _id: id, "participants.userId": me },
      { $max: { "participants.$.lastReadAt": readAt, "participants.$.lastReadSequence": sequence } },
    );
    return {
      conversationId: id.toHexString(),
      userId: me.toHexString(),
      readAt: readAt.toISOString(),
      sequence,
    };
  },
  async audience(me: ObjectId) {
    const threads = await conversations
      .find<Pick<Thread, "participants">>({ "participants.userId": me }, {
        projection: { _id: 0, "participants.userId": 1 },
      })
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
