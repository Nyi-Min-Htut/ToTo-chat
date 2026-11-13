import { describe, test, expect } from "bun:test";
import { MemoryPresence, rateLimit } from "./realtime";
describe("single-instance presence", () => {
  test("tracks multiple connections and cleans up the final connection", () => {
    const p = new MemoryPresence();
    const received: unknown[] = [];
    const first = p.connect("alice", (e) => received.push(e));
    const second = p.connect("alice", (e) => received.push(e));
    expect(first.first).toBe(true);
    expect(second.first).toBe(false);
    p.broadcast(["alice", "alice"], { type: "message:new" });
    expect(received).toHaveLength(2);
    expect(first.disconnect()).toBe(false);
    expect(p.online("alice")).toBe(true);
    expect(second.disconnect()).toBe(true);
    expect(p.online("alice")).toBe(false);
    p.close();
  });
  test("broadcasts only to the requested audience", () => {
    const p = new MemoryPresence();
    const received: string[] = [];
    p.connect("alice", () => received.push("alice"));
    p.connect("bob", () => received.push("bob"));
    p.broadcast(["alice"], {});
    expect(received).toEqual(["alice"]);
    p.close();
  });
  test("typing automatically stops", async () => {
    const p = new MemoryPresence();
    const events: unknown[] = [];
    p.connect("bob", (e) => events.push(e));
    p.type("alice", "thread", ["alice", "bob"], true);
    await Bun.sleep(5100);
    expect(events).toEqual([
      { type: "typing:start", userId: "alice", conversationId: "thread" },
      { type: "typing:stop", userId: "alice", conversationId: "thread" },
    ]);
    p.close();
  }, 6000);
  test("enforces rate limits", () => {
    const key = crypto.randomUUID();
    rateLimit(key, 1);
    expect(() => rateLimit(key, 1)).toThrow("RATE_LIMIT");
  });
});
