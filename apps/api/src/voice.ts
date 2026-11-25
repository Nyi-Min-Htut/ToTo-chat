import { Binary, ObjectId } from 'mongodb';
import { db, messages, messageCutoff } from './database';
import { HttpError } from './auth';
import { requireMember, contactRepository } from './repositories';
import { openPrivate, sealPrivate } from './private-storage';
import { messageText, sendMessage } from './messaging';
import { validVoice, MAX_VOICE_BYTES } from './voice-validation';
import { rateLimit } from './realtime';
type Clip = { _id: ObjectId; data: Binary; mime: string; encrypted?: true };
const clips = db.collection<Clip>('voice_clips');
function clipData(clip: Clip) {
  const data = clip.data.value();
  return clip.encrypted ? openPrivate(data, `voice:${clip._id}:${clip.mime}`) : data;
}
export async function sendVoice(request: Request, conversationId: ObjectId, senderId: ObjectId, clientMessageId: string) {
  const thread = await requireMember(conversationId, senderId);
  await contactRepository.checkBlocked(senderId, thread.participants.map(p => p.userId).filter(id => !id.equals(senderId)));
  try { rateLimit(`voice:${senderId}`, 12); } catch { throw new HttpError(429, "Too many voice messages. Try again in a minute."); }
  const declared = Number(request.headers.get('content-length'));
  if (declared > MAX_VOICE_BYTES) throw new HttpError(413, 'Voice note must be smaller than 2 MB');
  // Bound streaming reads even when Content-Length is absent or misleading.
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Recording is empty');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_VOICE_BYTES) { await reader.cancel(); throw new HttpError(413, 'Voice note must be smaller than 2 MB'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const first = chunks[0];
  const data = chunks.length === 1 && first
    ? Buffer.from(first.buffer, first.byteOffset, first.byteLength)
    : Buffer.concat(chunks, size);
  const mime = (request.headers.get('content-type') ?? '').split(';')[0]!.trim();
  if (!validVoice(data, mime)) throw new HttpError(400, 'Unsupported or invalid audio recording');
  const existing = await messages.findOne({ senderId, clientMessageId });
  if (existing) {
    if (existing.createdAt <= messageCutoff()) throw new HttpError(410, 'Voice message expired');
    const key = existing.attachments[0]?.key;
    const clip = key?.startsWith('voice:') ? await clips.findOne({ _id: new ObjectId(key.slice(6)) }) : null;
    if (!existing.conversationId.equals(conversationId) || !clip || clip.mime !== mime || !data.equals(clipData(clip)))
      throw new HttpError(409, 'Message identifier already used');
    return sendMessage(conversationId, senderId, { content: messageText(existing), type: 'file', clientMessageId, attachments: existing.attachments }, true);
  }
  const id = new ObjectId();
  await clips.insertOne({ _id: id, data: new Binary(sealPrivate(data, `voice:${id}:${mime}`)), mime, encrypted: true });
  try {
    return await sendMessage(conversationId, senderId, {
      content: 'Voice message', type: 'file', clientMessageId,
      attachments: [{ key: `voice:${id}`, name: 'Voice message', mimeType: mime, size }],
    }, true);
  } catch (error) {
    // Preserve a clip if persistence succeeded but the response failed.
    if (!await messages.findOne({ senderId, clientMessageId, 'attachments.key': `voice:${id}` })) await clips.deleteOne({ _id: id });
    throw error;
  }
}
export async function getVoice(messageId: ObjectId, userId: ObjectId) {
  const message = await messages.findOne({ _id: messageId, deletedAt: null, createdAt: { $gt: messageCutoff() } });
  if (!message) throw new HttpError(404, 'Voice message not found');
  await requireMember(message.conversationId, userId);
  const key = message.attachments[0]?.key;
  if (!key?.startsWith('voice:')) throw new HttpError(404, 'Voice message not found');
  const clip = await clips.findOne({ _id: new ObjectId(key.slice(6)) });
  if (!clip) throw new HttpError(404, 'Recording not found');
  const data = clipData(clip);
  const body = data.buffer instanceof ArrayBuffer
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  return new Response(body, { headers: {
    'Content-Type': clip.mime, 'Content-Length': String(data.byteLength),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="voice-message"',
    'Cross-Origin-Resource-Policy': 'same-origin',
  } });
}
