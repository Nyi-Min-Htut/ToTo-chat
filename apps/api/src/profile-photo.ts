import { Binary, type ObjectId } from "mongodb";
import { HttpError, publicUser } from "./auth";
import { db, mongo, users } from "./database";
import { boundedBody, detectMedia } from "./file-utils";

export const profilePhotos = db.collection<{ _id: ObjectId; version: string; image: Binary }>("profile_photos");
const maxBytes = 96 * 1024;

export function isProfileJpeg(data: Buffer) {
  if (detectMedia(data) !== "image/jpeg" || data.at(-2) !== 0xff || data.at(-1) !== 0xd9) return false;
  for (let offset = 2; offset + 4 <= data.length;) {
    if (data[offset] !== 0xff) return false;
    const marker = data[offset + 1];
    if (marker === 0xff) { offset++; continue; }
    const length = data.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > data.length || marker === 0xda) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      if (length < 8) return false;
      const height = data.readUInt16BE(offset + 5);
      const width = data.readUInt16BE(offset + 7);
      return height > 0 && width > 0 && height <= 320 && width <= 320;
    }
    offset += 2 + length;
  }
  return false;
}

export async function uploadProfilePhoto(request: Request, userId: ObjectId) {
  if (request.headers.get("content-type") !== "image/jpeg")
    throw new HttpError(415, "Choose a supported photo");
  const image = await boundedBody(request, maxBytes).catch(error => {
    if (error instanceof Error && error.message === "TOO_LARGE")
      throw new HttpError(413, "Profile photo is too large");
    throw error;
  });
  if (!isProfileJpeg(image)) throw new HttpError(400, "Could not read this profile photo");

  const version = crypto.randomUUID();
  const avatarUrl = `/api/users/${userId}/avatar/${version}`;
  return mongo.withSession(session => session.withTransaction(async () => {
    const user = await users.findOneAndUpdate(
      { _id: userId, isActive: true },
      { $set: { avatarUrl, updatedAt: new Date() } },
      { session, returnDocument: "after" },
    );
    if (!user) throw new HttpError(404, "User not found");
    await profilePhotos.updateOne(
      { _id: userId }, { $set: { version, image: new Binary(image) } }, { session, upsert: true },
    );
    return publicUser(user);
  }));
}

export async function getProfilePhoto(userId: ObjectId, version: string) {
  const photo = await profilePhotos.findOne({ _id: userId, version });
  if (!photo) throw new HttpError(404, "Profile photo not found");
  return new Response(new Uint8Array(photo.image.value()), {
    headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" },
  });
}
