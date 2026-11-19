import { logError } from "./log";
// Replace this interface with a distributed adapter when running multiple instances.
export interface PresenceAdapter {
  broadcast(users: string[], event: unknown): void;
  online(userId: string): boolean;
}
export class MemoryPresence implements PresenceAdapter {
  private listeners = new Map<string, Set<(event: unknown) => void>>();
  private typing = new Map<
    string,
    {
      timer: ReturnType<typeof setTimeout>;
      users: string[];
      userId: string;
      conversationId: string;
    }
  >();
  online(userId: string) {
    return !!this.listeners.get(userId)?.size;
  }
  broadcast(users: string[], event: unknown) {
    for (const id of new Set(users))
      for (const send of this.listeners.get(id) ?? []) {
        try {
          send(event);
        } catch (error) {
          logError("api.realtime", "broadcast", error);
        }
      }
  }
  connect(userId: string, send: (event: unknown) => void) {
    const first = !this.online(userId);
    const bucket = this.listeners.get(userId) ?? new Set();
    bucket.add(send);
    this.listeners.set(userId, bucket);
    return {
      first,
      disconnect: () => {
        bucket.delete(send);
        if (bucket.size) return false;
        this.listeners.delete(userId);
        for (const [key, value] of this.typing)
          if (value.userId === userId) {
            clearTimeout(value.timer);
            this.typing.delete(key);
            this.broadcast(value.users, {
              type: "typing:stop",
              conversationId: value.conversationId,
              userId,
            });
          }
        return true;
      },
    };
  }
  type(
    userId: string,
    conversationId: string,
    users: string[],
    active: boolean,
  ) {
    const key = `${userId}:${conversationId}`;
    const old = this.typing.get(key);
    if (old) clearTimeout(old.timer);
    this.typing.delete(key);
    this.broadcast(
      users.filter((id) => id !== userId),
      { type: active ? "typing:start" : "typing:stop", userId, conversationId },
    );
    if (active) {
      const timer = setTimeout(
        () => this.type(userId, conversationId, users, false),
        5000,
      );
      timer.unref();
      this.typing.set(key, { timer, users, userId, conversationId });
    }
  }
  close() {
    for (const v of this.typing.values()) clearTimeout(v.timer);
    this.typing.clear();
    this.listeners.clear();
  }
}
export const presence = new MemoryPresence();
const windows = new Map<string, { count: number; until: number }>();
const rateLimitCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, value] of windows) {
    if (value.until <= now) windows.delete(key);
  }
}, 60_000);
rateLimitCleanup.unref();

export function rateLimit(key: string, max = 120, ms = 60000) {
  const now = Date.now();
  const value = windows.get(key);
  if (!value || value.until <= now) {
    windows.set(key, { count: 1, until: now + ms });
    return;
  }
  if (++value.count > max) throw new Error("RATE_LIMIT");
}
