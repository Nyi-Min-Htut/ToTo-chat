import { MongoClient, ObjectId } from "mongodb";
import { MESSAGE_RETENTION_MS, type Sticker } from "@chat/contracts";
import { config } from "./config";
export const mongo = new MongoClient(config.MONGODB_URI, {
  ...(config.NODE_ENV === "production" ? {
    maxPoolSize: 5,
    maxIdleTimeMS: 60_000,
    tls: true,
    tlsAllowInvalidCertificates: false,
    tlsAllowInvalidHostnames: false,
  } : { maxPoolSize: 20 }),
  serverSelectionTimeoutMS: 10000,
  connectTimeoutMS: 10000,
  socketTimeoutMS: 15000,
});
export const db = mongo.db(config.MONGODB_DATABASE);
export interface Account {
  _id: ObjectId;
  fileBytes?: number;
  username: string;
  email: string;
  passwordHash: string;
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
  participants: { userId: ObjectId; joinedAt: Date; lastReadAt: Date | null }[];
  participantKey: string | null;
  createdBy: ObjectId;
  lastMessage?: {
    messageId: ObjectId;
    content: string;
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
  await Promise.all([
    conversations.createIndex({ createdBy: 1 }, { name: "unique_device_vault", unique: true, partialFilterExpression: { type: "vault" } }),
    db.collection("file_uploads").createIndex({ ownerId: 1, clientMessageId: 1 }, { unique: true }),
    db.collection("file_chunks").createIndex({ uploadId: 1, index: 1 }, { unique: true }),
    users.createIndex({ email: 1 }, { unique: true }),
    users.createIndex({ username: 1 }, { unique: true }),
    conversations.createIndex({ "participants.userId": 1 }),
    conversations.createIndex(
      { participantKey: 1 },
      { unique: true, partialFilterExpression: { type: "direct" } },
    ),
    messages.createIndex({ conversationId: 1, createdAt: -1, _id: -1 }),
    messages.createIndex({ createdAt: 1 }),
    conversations.createIndex({ "lastMessage.createdAt": 1 }, { sparse: true }),
    messages.createIndex({ senderId: 1 }),
    messages.createIndex({ senderId: 1, clientMessageId: 1 }, { unique: true }),
    contacts.createIndex({ ownerId: 1, contactUserId: 1 }, { unique: true }),
    sessions.createIndex({ userId: 1 }),
    db.collection("push_subscriptions").createIndex({ userId: 1, sessionId: 1 }),
    db.collection("push_subscriptions").createIndex({ sessionId: 1 }, { unique: true }),
    sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
}
