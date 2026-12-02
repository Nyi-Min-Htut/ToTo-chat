import { randomBytes } from "node:crypto";
import { emailSchema } from "@chat/contracts";
import { ObjectId } from "mongodb";
import { hash, HttpError } from "./auth";
import { config } from "./config";
import { users, type Account } from "./database";
import { logError } from "./log";

type Challenge = "emailChallenge" | "resetChallenge";
export const accountTokenPattern = "^[0-9a-f]{24}\\.[A-Za-z0-9_-]{43}$";
const invalidLink = () => new HttpError(400, "This link is invalid or expired. Request a new one.");

export function validateAccountEmail(value: string) {
  const result = emailSchema.safeParse(value);
  if (!result.success) throw new HttpError(400, "Enter a valid email address");
  return result.data;
}

export function requireAccountMail() {
  if (!config.RESEND_API_KEY) throw new HttpError(503, "Account email is currently unavailable");
}

export async function sendAccountLink(user: Account, field: Challenge, email: string) {
  requireAccountMail();
  const now = new Date();
  const minutes = field === "resetChallenge" ? 30 : 60;
  const token = `${user._id}.${randomBytes(32).toString("base64url")}`;
  const digest = hash(token);
  const filter = { _id: user._id, [`${field}.digest`]: digest };
  const result = await users.updateOne(
    {
      _id: user._id,
      email: user.email,
      passwordHash: user.passwordHash,
      isActive: true,
      [`${field}.sentAt`]: { $not: { $gt: new Date(now.getTime() - 60_000) } },
    },
    { $set: { [field]: { digest, email, sentAt: now, expiresAt: new Date(now.getTime() + minutes * 60_000) } } },
  );
  if (!result.modifiedCount) throw new HttpError(429, "Please wait a minute before requesting another link");

  const reset = field === "resetChallenge";
  const link = new URL(reset ? "/account/reset" : "/app", config.FRONTEND_URL);
  link.hash = `${reset ? "reset" : "verify"}=${token}`;
  const action = reset ? "Reset your password" : "Verify your email address";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: config.ACCOUNT_EMAIL_FROM,
        to: [email],
        subject: `${action} for TOTO`,
        text: `${action}:\n${link.href}\n\nThis link expires in ${minutes} minutes. If you didn't request it, you can ignore this email.`,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error(`Email provider returned HTTP ${response.status}`);
  } catch (error) {
    logError("api.account", "send-email", error);
    await users.updateOne(filter, { $unset: { [field]: "" } });
    throw new HttpError(503, "Could not send account email. Try again shortly.");
  }
}

export async function requestPasswordReset(email: string) {
  const user = await users.findOne({ email, isActive: true, emailVerifiedAt: { $exists: true } });
  if (user) await sendAccountLink(user, "resetChallenge", email);
}

export async function confirmAccountEmail(user: Account, token: string) {
  const challenge = user.emailChallenge;
  if (!challenge || challenge.digest !== hash(token)) throw invalidLink();
  const now = new Date();
  const updated = await users.findOneAndUpdate(
    {
      _id: user._id,
      email: user.email,
      passwordHash: user.passwordHash,
      isActive: true,
      "emailChallenge.digest": challenge.digest,
      "emailChallenge.expiresAt": { $gt: now },
    },
    {
      $set: { email: challenge.email, emailVerifiedAt: now, updatedAt: now },
      $unset: { emailChallenge: "", ...(challenge.email !== user.email ? { resetChallenge: "" } : {}) },
    },
    { returnDocument: "after" },
  );
  if (!updated) throw invalidLink();
  return updated;
}

const passwordMemoryKiB = 19 * 1024;
// Unknown accounts still pay the cost of a password check.
const dummyHash = "$argon2id$v=19$m=19456,t=3,p=1$BPoD7G0igA1IDwbnfYvn6bjylSSnwmHybCf0fFwUHJM$4h9Vlpl11TlJ4D7rFa5GXubBPV4LUOsyKcFx15ckyuw";
const previousHashPrefix = "$argon2id$v=19$m=65536,t=3,p=1$";

export function newPasswordHash(password: string) {
  return Bun.password.hash(password, { algorithm: "argon2id", memoryCost: passwordMemoryKiB, timeCost: 3 });
}

export async function verifyLoginPassword(user: Account | null, password: string) {
  const valid = await Bun.password.verify(password, user?.passwordHash ?? dummyHash);
  if (!user || !valid) return false;
  if (!user.passwordHash.startsWith(previousHashPrefix)) return true;

  const passwordHash = await newPasswordHash(password);
  const result = await users.updateOne(
    { _id: user._id, passwordHash: user.passwordHash, isActive: true },
    { $set: { passwordHash } },
  );
  return !!result.matchedCount;
}

export async function resetPassword(token: string, password: string) {
  const filter = {
    _id: new ObjectId(token.slice(0, 24)),
    "resetChallenge.digest": hash(token),
    isActive: true,
  };
  const user = await users.findOne({
    ...filter, "resetChallenge.expiresAt": { $gt: new Date() },
  });
  if (!user || user.email !== user.resetChallenge?.email) throw invalidLink();
  return replacePassword(user, password, filter["resetChallenge.digest"]);
}

export async function replacePassword(user: Account, password: string, resetDigest?: string) {
  const passwordHash = await newPasswordHash(password);
  const now = new Date();
  const result = await users.updateOne(
    {
      _id: user._id,
      email: user.email,
      passwordHash: user.passwordHash,
      isActive: true,
      ...(resetDigest ? {
        "resetChallenge.digest": resetDigest,
        "resetChallenge.expiresAt": { $gt: now },
      } : {}),
    },
    {
      $set: { passwordHash, credentialVersion: crypto.randomUUID(), updatedAt: now },
      $unset: { resetChallenge: "", emailChallenge: "" },
    },
  );
  if (!result.modifiedCount) throw invalidLink();
  return user._id.toHexString();
}
