import { type ObjectId } from "mongodb";
import type { PushSubscription } from "web-push";
import { hash } from "./auth";
import { config } from "./config";
import { db } from "./database";
import { HttpError } from "./errors";
import { logError } from "./log";

type StoredSubscription = PushSubscription & {
  _id: string;
  userId: ObjectId;
  sessionId: ObjectId;
};

const subscriptions = db.collection<StoredSubscription>("push_subscriptions");
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = config;
const vapidDetails = VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT
  ? { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT }
  : undefined;

function allowedEndpoint(endpoint: string) {
  const url = URL.parse(endpoint);
  if (!url || url.protocol !== "https:" || url.username || url.password ||
      url.port || url.search || url.hash || url.href !== endpoint) return false;
  if (url.hostname === "fcm.googleapis.com") return /^\/fcm\/send\/[\w:-]+$/.test(url.pathname);
  if (url.hostname === "updates.push.services.mozilla.com") return /^\/wpush\/v2\/[\w-]+$/.test(url.pathname);
  return /^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname) && /^\/[\w-]+$/.test(url.pathname);
}

export async function pushStatus(userId: ObjectId, sessionId: ObjectId) {
  return {
    publicKey: vapidDetails?.publicKey ?? null,
    enabled: !!vapidDetails && !!await subscriptions.findOne({ userId, sessionId }, { projection: { _id: 1 } }),
  };
}

export async function savePushSubscription(userId: ObjectId, sessionId: ObjectId, subscription: PushSubscription) {
  if (!vapidDetails) throw new HttpError(503, "Push notifications are unavailable");
  if (!allowedEndpoint(subscription.endpoint)) throw new HttpError(400, "Unsupported browser push service");
  await subscriptions.updateOne(
    { _id: hash(subscription.endpoint) },
    { $set: { ...subscription, userId, sessionId } },
    { upsert: true },
  );
}

export async function removePushSubscriptions(userId: ObjectId, sessionId: ObjectId) {
  await subscriptions.deleteOne({ userId, sessionId });
}

export async function notifyNewMessage(recipients: ObjectId[], conversationId: string) {
  if (!vapidDetails || !recipients.length) return;
  const payload = JSON.stringify({ conversationId });
  const deliveries = subscriptions.aggregate<StoredSubscription>([
    { $match: { userId: { $in: recipients } } },
    { $lookup: { from: "sessions", localField: "sessionId", foreignField: "_id", as: "session" } },
    { $match: { session: { $elemMatch: { revokedAt: null, expiresAt: { $gt: new Date() } } } } },
    { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "account" } },
    { $match: {
      "account.isActive": true,
      $expr: { $eq: [
        { $ifNull: [{ $arrayElemAt: ["$session.credentialVersion", 0] }, null] },
        { $ifNull: [{ $arrayElemAt: ["$account.credentialVersion", 0] }, null] },
      ] },
    } },
    { $unset: ["session", "account"] },
  ]);
  const options = { vapidDetails, TTL: 300, timeout: 5000, urgency: "high" as const };
  async function deliver(subscription: StoredSubscription) {
    if (!allowedEndpoint(subscription.endpoint)) return;
    try {
      const { sendNotification } = await import("web-push");
      await sendNotification(subscription, payload, options);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await subscriptions.deleteOne({ _id: subscription._id, sessionId: subscription.sessionId });
      } else {
        // Provider errors can contain a private subscription endpoint.
        logError("api.push", "delivery", undefined, { status });
      }
    }
  }
  const batch: Promise<void>[] = [];
  for await (const subscription of deliveries) {
    batch.push(deliver(subscription).catch(error => logError("api.push", "cleanup", error)));
    if (batch.length === 8) {
      await Promise.all(batch);
      batch.length = 0;
    }
  }
  await Promise.all(batch);
}
