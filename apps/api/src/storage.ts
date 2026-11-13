import type { Attachment } from "./database";
/** Optional future object-storage adapter. Current encrypted file chunks use files.ts; voice clips use voice.ts. */
export interface AttachmentStorage {
  put(
    key: string,
    data: ReadableStream<Uint8Array>,
    metadata: Omit<Attachment, "key">,
  ): Promise<Attachment>;
  signedDownloadUrl(key: string): Promise<string>;
  remove(key: string): Promise<void>;
}
