import { hkdfSync } from "node:crypto";
import { config } from "./config";
import { decryptChunk, encryptChunk } from "./file-utils";

const root = config.FILE_ENCRYPTION_KEY
  ? Buffer.from(config.FILE_ENCRYPTION_KEY, "hex")
  : Buffer.from(config.JWT_REFRESH_SECRET);
const key = Buffer.from(hkdfSync("sha256", root, "toto-private-storage", "aes-256-gcm-v1", 32));

export function sealPrivate(data: Uint8Array, context: string) {
  const { encrypted, iv, tag } = encryptChunk(data, key, context);
  return Buffer.concat([iv, tag, encrypted]);
}

export function openPrivate(data: Uint8Array, context: string) {
  if (data.length < 28) throw new Error("Invalid encrypted value");
  return decryptChunk(data.subarray(28), key, context, data.subarray(0, 12), data.subarray(12, 28));
}

export function sealText(text: string, context: string) {
  return sealPrivate(Buffer.from(text, "utf8"), context).toString("base64");
}

export function openText(record: { content: string; sealedContent?: string }, context: string) {
  return record.sealedContent === undefined
    ? record.content
    : openPrivate(Buffer.from(record.sealedContent, "base64"), context).toString("utf8");
}
