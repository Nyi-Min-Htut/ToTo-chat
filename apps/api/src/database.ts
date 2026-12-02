import { MongoClient, ObjectId } from "mongodb";
import { MESSAGE_RETENTION_MS, type Sticker } from "@chat/contracts";
import { config } from "./config";
export const mongo = new MongoClient(config.MONGODB_URI, {
  ...(config.NODE_ENV === "production" ? {
    maxPoolSize: 2,
    maxConnecting: 1,
    maxIdleTimeMS: 30_000,
    tls: true,
    tlsAllowInvalidCertificates: false,
    tlsAllowInvalidHostnames: false,
  } : { maxPoolSize: 20 }),
  // Local Atlas TLS handshakes can take longer on slower networks.
  serverSelectionTimeoutMS: config.NODE_ENV === "development" ? 45_000 : 10_000,
  connectTimeoutMS: config.NODE_ENV === "development" ? 30_000 : 10_000,
  socketTimeoutMS: config.NODE_ENV === "development" ? 30_000 : 15_000,
});
export const db = mongo.db(config.MONGODB_DATABASE);
export interface AccountChallenge {
  digest: string;
  email: string;
  expiresAt: Date;
  sentAt: Date;
}
export interface Account {
  _id: ObjectId;
  fileBytes?: number;
  username: string;
  email: string;
  passwordHash: string;
  credentialVersion?: string;
  emailVerifiedAt?: Date;
  emailChallenge?: AccountChallenge;
  resetChallenge?: AccountChallenge;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  role: "user" | "admin";
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
export interface Session {
  _id: ObjectId;
  userId: ObjectId;
  refreshTokenHash: string;
  credentialVersion?: string;
  deviceName: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}
export interface Thread {
  _id: ObjectId;
  type: "direct" | "group" | "vault";
  name: string | null;
  avatarUrl: string | null;
  participants: { userId: ObjectId; joinedAt: Date; lastReadAt: Date | null; lastReadSequence?: number }[];
  participantKey: string | null;
  createdBy: ObjectId;
  lastMessage?: {
    messageId: ObjectId;
    content: string;
    sealedContent?: string;
    senderId: ObjectId;
    createdAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
  sequence: number;
}
export interface Attachment {
  key: string;
  name: string;
  mimeType: string;
  size: number;
}
export interface StoredMessage {
  _id: ObjectId;
  conversationId: ObjectId;
  senderId: ObjectId;
  type: "text" | "image" | "file" | "system";
  content: string;
  sealedContent?: string;
  sticker?: Sticker | null;
  reactions?: { userId: ObjectId; emoji: string }[];
  attachments: Attachment[];
  replyTo: ObjectId | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  clientMessageId: string;
  sequence: number;
}
export interface Contact {
  _id: ObjectId;
  ownerId: ObjectId;
  contactUserId: ObjectId;
  status: "accepted" | "blocked";
  createdAt: Date;
  updatedAt: Date;
}
export const users = db.collection<Account>("users");
export const sessions = db.collection<Session>("sessions");
export const conversations = db.collection<Thread>("conversations");
export const messages = db.collection<StoredMessage>("messages");
export const contacts = db.collection<Contact>("contacts");
export const messageCutoff = () => new Date(Date.now() - MESSAGE_RETENTION_MS);
export async function connect() {
  await mongo.connect();
  // Batch each collection's indexes and reuse the connection between commands.
  // Opening many Atlas connections at startup can overwhelm slower TLS links.
  await conversations.createIndexes([
    { key: { createdBy: 1 }, name: "unique_device_vault", unique: true, partialFilterExpression: { type: "vault" } },
    { key: { "participants.userId": 1 } },
    { key: { participantKey: 1 }, unique: true, partialFilterExpression: { type: "direct" } },
    { key: { "lastMessage.createdAt": 1 }, sparse: true },
  ]);
  await messages.createIndexes([
    { key: { conversationId: 1, createdAt: -1, _id: -1 } },
    { key: { createdAt: 1 } },
    { key: { senderId: 1 } },
    { key: { senderId: 1, clientMessageId: 1 }, unique: true },
  ]);
  await users.createIndexes([
    { key: { email: 1 }, unique: true },
    { key: { username: 1 }, unique: true },
  ]);
  await sessions.createIndexes([
    { key: { userId: 1 } },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
  ]);
  await db.collection("push_subscriptions").createIndexes([
    { key: { userId: 1, sessionId: 1 } },
    { key: { sessionId: 1 }, unique: true },
  ]);
  await db.collection("file_uploads").createIndex({ ownerId: 1, clientMessageId: 1 }, { unique: true });
  await db.collection("file_chunks").createIndex({ uploadId: 1, index: 1 }, { unique: true });
  await contacts.createIndex({ ownerId: 1, contactUserId: 1 }, { unique: true });
}
