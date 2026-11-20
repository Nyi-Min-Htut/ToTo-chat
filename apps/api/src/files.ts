import { logError } from "./log";
import { Binary, ObjectId } from 'mongodb';
import { createHash, hkdfSync } from 'node:crypto';
import { db, users, messages, mongo, messageCutoff } from './database';
import { config } from './config';
import { HttpError } from './auth';
import { requireMember, contactRepository } from './repositories';
import { sendMessage, serializeMessage } from './messaging';
import { rateLimit } from './realtime';
import { FILE_CHUNK_SIZE, MAX_FILE_SIZE, FILE_QUOTA, cleanFilename, detectMedia, encryptChunk, decryptChunk, byteRange, boundedBody } from './file-utils';
const key = config.FILE_ENCRYPTION_KEY ? Buffer.from(config.FILE_ENCRYPTION_KEY, 'hex') : Buffer.from(hkdfSync('sha256', config.JWT_REFRESH_SECRET, 'gather-development', 'file-chunks-v1', 32));
type Upload = { _id: ObjectId; ownerId: ObjectId; conversationId: ObjectId; name: string; size: number; reserved: number; clientMessageId: string; status: 'uploading' | 'sealing' | 'sent'; expiresAt?: Date };
type Chunk = { _id: ObjectId; uploadId: ObjectId; index: number; digest: string; size: number; data: Binary; iv: Binary; tag: Binary };
const uploads = db.collection<Upload>('file_uploads'), chunks = db.collection<Chunk>('file_chunks');
async function own(id: ObjectId, ownerId: ObjectId) {
  const item = await uploads.findOne({ _id: id, ownerId });
  if (!item) throw new HttpError(404, 'Upload not found');
  await requireMember(item.conversationId, ownerId);
  if (item.expiresAt && item.expiresAt < new Date()) throw new HttpError(410, 'Upload expired. Please select the file again.');
  return item;
}
async function canSend(conversationId: ObjectId, ownerId: ObjectId) {
  const thread = await requireMember(conversationId, ownerId);
  await contactRepository.checkBlocked(ownerId, thread.participants.map(p => p.userId).filter(id => !id.equals(ownerId)));
}
async function describe(item: Upload) {
  return { id: item._id.toHexString(), chunkSize: FILE_CHUNK_SIZE, status: item.status,
    received: (await chunks.find({ uploadId: item._id }, { projection: { index: 1 } }).toArray()).map(c => c.index) };
}
export async function removeStoredFile(id: ObjectId, ownerId?: ObjectId, status?: 'uploading', expiredOnly = false) {
  const transaction = mongo.startSession();
  let removed = false;
  try {
    await transaction.withTransaction(async () => {
      const item = await uploads.findOneAndDelete({ _id: id, ...(ownerId ? { ownerId } : {}), ...(status ? { status } : {}), ...(expiredOnly ? { expiresAt: { $lt: new Date() } } : {}) }, { session: transaction });
      removed = !!item;
      if (item) {
        await chunks.deleteMany({ uploadId: id }, { session: transaction });
        await users.updateOne({ _id: item.ownerId }, { $inc: { fileBytes: -item.reserved } }, { session: transaction });
      }
    });
  } finally { await transaction.endSession(); }
  return removed;
}
async function cleanExpired(ownerId: ObjectId) {
  const expired = await uploads.find({ ownerId, expiresAt: { $lt: new Date() } }).limit(20).toArray();
  for (const item of expired) {
    if (await messages.findOne({ senderId: ownerId, 'attachments.key': `media:${item._id}`, deletedAt: null })) {
      await uploads.updateOne({ _id: item._id }, { $set: { status: 'sent' }, $unset: { expiresAt: '' } });
    } else await removeStoredFile(item._id, undefined, undefined, true);
  }
}
export async function beginUpload(conversationId: ObjectId, ownerId: ObjectId, input: { name: string; size: number; clientMessageId: string }) {
  await canSend(conversationId, ownerId);
  try { rateLimit(`upload-start:${ownerId}`, 15); } catch { throw new HttpError(429, 'Too many uploads. Try again in a minute.'); }
  if (!Number.isInteger(input.size) || input.size < 1 || input.size > MAX_FILE_SIZE) throw new HttpError(400, 'Choose a file between 1 byte and 100 MB');
  await cleanExpired(ownerId);
  const name = cleanFilename(input.name);
  const existing = await uploads.findOne({ ownerId, clientMessageId: input.clientMessageId });
  if (existing) {
    if (!existing.conversationId.equals(conversationId) || existing.name !== name || existing.size !== input.size) throw new HttpError(409, 'Upload identifier already used');
    return describe(existing);
  }
  const reserved = Math.max(input.size, 65536);
  const item: Upload = { _id: new ObjectId(), ownerId, conversationId, name, size: input.size, reserved, clientMessageId: input.clientMessageId, status: 'uploading', expiresAt: new Date(Date.now() + 86400000) };
  const transaction = mongo.startSession();
  try {
    await transaction.withTransaction(async () => {
      const quota = await users.updateOne({ _id: ownerId, $expr: { $lte: [{ $add: [{ $ifNull: ['$fileBytes', 0] }, reserved] }, FILE_QUOTA] } }, { $inc: { fileBytes: reserved } }, { session: transaction });
      if (!quota.modifiedCount) throw new HttpError(413, 'Your 1 GB file storage is full. Delete old attachments to free space.');
      await uploads.insertOne(item, { session: transaction });
    });
  } catch (error) {
    if ((error as { code: number }).code === 11000) {
      const found = await uploads.findOne({ ownerId, clientMessageId: input.clientMessageId });
      if (found && found.name === name && found.size === input.size && found.conversationId.equals(conversationId)) return describe(found);
    }
    throw error;
  } finally { await transaction.endSession(); }
  return describe(item);
}
export async function putChunk(id: ObjectId, ownerId: ObjectId, index: number, request: Request) {
  const item = await own(id, ownerId);
  await canSend(item.conversationId, ownerId);
  if (item.status !== 'uploading') throw new HttpError(409, 'Upload is already finishing');
  const count = Math.ceil(item.size / FILE_CHUNK_SIZE);
  if (!Number.isInteger(index) || index < 0 || index >= count) throw new HttpError(400, 'Invalid chunk index');
  const expectedSize = Math.min(FILE_CHUNK_SIZE, item.size - index * FILE_CHUNK_SIZE);
  let data: Buffer;
  try { data = await boundedBody(request, FILE_CHUNK_SIZE, expectedSize); } catch { throw new HttpError(413, 'Upload chunk is too large'); }
  if (data.length !== expectedSize) throw new HttpError(400, 'Incomplete upload chunk');
  const digest = createHash('sha256').update(data).digest('hex');
  if (request.headers.has('x-chunk-sha256') && request.headers.get('x-chunk-sha256') !== digest) throw new HttpError(400, 'Upload checksum did not match. Retry this file.');
  const encrypted = encryptChunk(data, key, `${id}:${index}`);
  try { await chunks.insertOne({ _id: new ObjectId(), uploadId: id, index, digest, size: data.length, data: new Binary(encrypted.encrypted), iv: new Binary(encrypted.iv), tag: new Binary(encrypted.tag) }); }
  catch (error) {
    if ((error as { code: number }).code !== 11000) throw error;
    const previous = await chunks.findOne({ uploadId: id, index }, { projection: { digest: 1 } });
    if (previous?.digest !== digest) throw new HttpError(409, 'This chunk belongs to different file content');
  }
  // Cancellation may have raced the streamed read. Do not leave detached data behind.
  if (!await uploads.findOne({ _id: id, status: 'uploading' })) {
    if (!await uploads.findOne({ _id: id })) await chunks.deleteMany({ uploadId: id });
  }
  return { ok: true };
}
function decode(chunk: Chunk) { return decryptChunk(chunk.data.buffer, key, `${chunk.uploadId}:${chunk.index}`, chunk.iv.buffer, chunk.tag.buffer); }
export async function finishUpload(id: ObjectId, ownerId: ObjectId) {
  const item = await own(id, ownerId);
  await canSend(item.conversationId, ownerId);
  const existing = await messages.findOne({ senderId: ownerId, clientMessageId: item.clientMessageId });
  if (existing) {
    if (existing.createdAt <= messageCutoff()) throw new HttpError(410, 'Attachment expired');
    if (!existing.conversationId.equals(item.conversationId) || existing.attachments[0]?.key !== `media:${id}`) throw new HttpError(409, 'Message identifier already used');
    if (existing.deletedAt) throw new HttpError(410, 'Attachment was deleted');
    await uploads.updateOne({ _id: id }, { $set: { status: 'sent' }, $unset: { expiresAt: '' } });
    return serializeMessage(existing);
  }
  const count = Math.ceil(item.size / FILE_CHUNK_SIZE);
  const stored = await chunks.find({ uploadId: id }, { projection: { index: 1, size: 1 } }).sort({ index: 1 }).toArray();
  if (stored.length !== count || stored.some((c, i) => c.index !== i || c.size !== Math.min(FILE_CHUNK_SIZE, item.size - i * FILE_CHUNK_SIZE))) throw new HttpError(409, 'Upload is incomplete. Retry to resume.');
  const sealed = await uploads.findOneAndUpdate({ _id: id, status: { $in: ['uploading', 'sealing'] } }, { $set: { status: 'sealing', expiresAt: new Date(Date.now() + 86400000) } }, { returnDocument: 'after' });
  if (!sealed) throw new HttpError(409, 'Upload was cancelled');
  const first = await chunks.findOne({ uploadId: id, index: 0 });
  if (!first) throw new HttpError(409, 'Upload is incomplete');
  const mimeType = detectMedia(decode(first));
  const result = await sendMessage(item.conversationId, ownerId, {
    clientMessageId: item.clientMessageId, content: item.name, type: mimeType.startsWith('image/') ? 'image' : 'file',
    attachments: [{ key: `media:${id}`, name: item.name, mimeType, size: item.size }],
  }, true);
  await uploads.updateOne({ _id: id }, { $set: { status: 'sent' }, $unset: { expiresAt: '' } });
  return result;
}
export async function cancelUpload(id: ObjectId, ownerId: ObjectId) {
  await own(id, ownerId);
  if (!await removeStoredFile(id, ownerId, 'uploading')) throw new HttpError(409, 'Upload already finished. Delete the message to remove it.');
  return { ok: true };
}
export async function downloadFile(messageId: ObjectId, userId: ObjectId, request: Request) {
  const message = await messages.findOne({ _id: messageId, deletedAt: null, createdAt: { $gt: messageCutoff() } });
  if (!message) throw new HttpError(404, 'Attachment not found');
  await requireMember(message.conversationId, userId);
  const attachment = message.attachments[0];
  if (!attachment || !/^media:[a-f0-9]{24}$/.test(attachment.key)) throw new HttpError(404, 'Attachment not found');
  const id = new ObjectId(attachment.key.slice(6));
  const item = await uploads.findOne({ _id: id });
  if (!item) throw new HttpError(404, 'File not found');
  const range = byteRange(request.headers.get('range'), item.size);
  if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${item.size}` } });
  const startChunk = Math.floor(range.start / FILE_CHUNK_SIZE), endChunk = Math.floor(range.end / FILE_CHUNK_SIZE);
  // Authenticate/decrypt first chunk before committing headers so damaged storage does not return a false success.
  const first = await chunks.findOne({ uploadId: id, index: startChunk });
  if (!first) throw new HttpError(503, 'File is temporarily unavailable');
  let firstData: Buffer | undefined = decode(first);
  let next = startChunk;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (next > endChunk) { controller.close(); return; }
        const data = firstData ?? decode((await chunks.findOne({ uploadId: id, index: next }))!);
        firstData = undefined;
        const start = next === startChunk ? range.start % FILE_CHUNK_SIZE : 0;
        const end = next === endChunk ? range.end % FILE_CHUNK_SIZE + 1 : data.length;
        next++; controller.enqueue(data.subarray(start, end));
      } catch (error) {
        logError("api.files", "download.stream", error);
        controller.error(error);
      }
    },
    cancel() { firstData = undefined; },
  }, { highWaterMark: 0 });
  const inline = new URL(request.url).searchParams.get('inline') === '1' && /^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm))$/.test(attachment.mimeType);
  const headers: Record<string, string> = { 'Content-Type': inline ? attachment.mimeType : 'application/octet-stream', 'Content-Length': String(range.end - range.start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(item.name).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}` };
  if (range.partial) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${item.size}`;
  return new Response(stream, { status: range.partial ? 206 : 200, headers });
}
