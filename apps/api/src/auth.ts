import { allowedOrigins } from "./origins";
import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { sessions, users, type Account } from "./database";
import { config, duration } from "./config";
import { HttpError } from "./errors";
export { HttpError } from "./errors";
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export const cookieName =
  config.NODE_ENV === "production" ? "__Host-access" : "access";
export const refreshCookie =
  config.NODE_ENV === "production" ? "__Host-refresh" : "refresh";
export function cookie(request: Request, name: string) {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}
const keys: Partial<Record<"access" | "refresh", Promise<CryptoKey>>> = {};
function key(kind: "access" | "refresh") {
  return keys[kind] ??= crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(kind === "access" ? config.JWT_ACCESS_SECRET : config.JWT_REFRESH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function verify(token: string, kind: "access" | "refresh") {
  try {
    const { payload } = await jwtVerify(token, await key(kind), {
      algorithms: ["HS256"],
      issuer: "chat-api",
      audience: kind,
      requiredClaims: ["exp", "iat", "jti", "sub"],
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      !ObjectId.isValid(payload.sub) ||
      !ObjectId.isValid(payload.sid)
    )
      throw Error();
    return payload as typeof payload & { sub: string; sid: string };
  } catch {
    throw new HttpError(401, "Invalid or expired token");
  }
}
export async function authenticate(request: Request) {
  return (await authenticateSession(request)).user;
}
export async function authenticateSession(request: Request) {
  const token =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ??
    cookie(request, cookieName);
  if (!token) throw new HttpError(401, "Please sign in");
  const p = await verify(token, "access");
  const sessionId = new ObjectId(p.sid);
  const session = await sessions.aggregate<{ user: Account; credentialVersion?: string }>([
    { $match: {
      _id: sessionId,
      userId: new ObjectId(p.sub),
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    } },
    { $limit: 1 },
    { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "user" } },
    { $unwind: "$user" },
    { $match: { "user.isActive": true } },
    { $project: { _id: 0, user: 1, credentialVersion: 1 } },
  ]).next();
  if (!session || session.user.credentialVersion !== session.credentialVersion)
    throw new HttpError(401, "Please sign in");
  return { user: session.user, sessionId };
}
async function sign(
  userId: ObjectId,
  sid: ObjectId,
  kind: "access" | "refresh",
) {
  return new SignJWT({ sid: sid.toHexString() })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId.toHexString())
    .setIssuer("chat-api")
    .setAudience(kind)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(
      kind === "access"
        ? config.JWT_ACCESS_EXPIRES_IN
        : config.JWT_REFRESH_EXPIRES_IN,
    )
    .sign(await key(kind));
}
export async function createSession(
  user: Account,
  deviceName: string | null = null,
) {
  const userId = user._id;
  const sid = new ObjectId();
  const refreshToken = await sign(userId, sid, "refresh");
  await sessions.insertOne({
    _id: sid,
    userId,
    refreshTokenHash: hash(refreshToken),
    ...(user.credentialVersion ? { credentialVersion: user.credentialVersion } : {}),
    deviceName,
    expiresAt: new Date(Date.now() + duration(config.JWT_REFRESH_EXPIRES_IN)),
    revokedAt: null,
    createdAt: new Date(),
  });
  return { accessToken: await sign(userId, sid, "access"), refreshToken };
}
export async function rotate(token: string) {
  const p = await verify(token, "refresh");
  const now = new Date();
  const user = await users.findOne({
    _id: new ObjectId(p.sub),
    isActive: true,
  });
  if (!user) throw new HttpError(401, "Please sign in");
  const next = await sign(user._id, new ObjectId(p.sid), "refresh");
  const session = await sessions.findOneAndUpdate(
    {
      _id: new ObjectId(p.sid),
      userId: user._id,
      refreshTokenHash: hash(token),
      credentialVersion: user.credentialVersion ?? { $exists: false },
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        refreshTokenHash: hash(next),
        expiresAt: new Date(
          Date.now() + duration(config.JWT_REFRESH_EXPIRES_IN),
        ),
      },
    },
    { returnDocument: "after" },
  );
  if (!session)
    throw new HttpError(401, "Refresh token already used or revoked");
  return {
    accessToken: await sign(user._id, session._id, "access"),
    refreshToken: next,
  };
}
export function cookies(
  tokens: { accessToken: string; refreshToken: string } | null,
) {
  return [
    [cookieName, tokens?.accessToken, config.JWT_ACCESS_EXPIRES_IN],
    [refreshCookie, tokens?.refreshToken, config.JWT_REFRESH_EXPIRES_IN],
  ].map(
    ([name, value, ttl]) =>
      `${name}=${value ?? ""}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${tokens ? Math.floor(duration(ttl!) / 1000) : 0}${config.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
}
const origins = allowedOrigins(config.FRONTEND_URL, config.NODE_ENV === "development");
export const isAllowedOrigin = (origin: string) => origins.has(origin);
export function browserSession(request: Request) {
  return request.headers.has("sec-fetch-site") || request.headers.get("x-session-mode") === "cookie";
}
export function requireOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const crossSite = request.headers.get("sec-fetch-site") === "cross-site";
  const browserWrite = browserSession(request) && !["GET", "HEAD", "OPTIONS"].includes(request.method);
  if (origin ? !isAllowedOrigin(origin) : crossSite || browserWrite)
    throw new HttpError(403, "Invalid origin");
}
export function requireSocketOrigin(request: Request) {
  requireOrigin(request);
  if (cookie(request, cookieName) && !request.headers.get("origin"))
    throw new HttpError(403, "WebSocket origin required");
}
export const peerProjection = { _id: 1, username: 1, displayName: 1, avatarUrl: 1, bio: 1 } as const;
export type PeerAccount = Pick<Account, keyof typeof peerProjection>;
export const peerProfile = (u: PeerAccount) => ({
  id: u._id.toHexString(),
  username: u.username,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  bio: u.bio,
});
export const publicUser = (u: Account) => ({
  id: u._id.toHexString(),
  username: u.username,
  email: u.email,
  emailVerified: !!u.emailVerifiedAt,
  accountEmailEnabled: !!config.RESEND_API_KEY,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  bio: u.bio,
  role: u.role,
  createdAt: u.createdAt.toISOString(),
});
export async function revoke(userId: ObjectId, request?: Request) {
  if (!request) {
    await sessions.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    return;
  }
  const token =
    request.headers.get("authorization")?.replace(/^Bearer /, "") ??
    cookie(request, cookieName);
  if (token) {
    const p = await verify(token, "access");
    await sessions.updateOne(
      { _id: new ObjectId(p.sid), userId },
      { $set: { revokedAt: new Date() } },
    );
  }
}
