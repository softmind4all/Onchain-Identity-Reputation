import { jest } from "@jest/globals";
import {
  createRedisIdempotencyStore,
  openRedisIdempotencyStore,
} from "../src/redis-idempotency-store.js";

/** Minimal in-memory stand-in for the node-redis commands we use. */
function fakeRedis() {
  const data = new Map();
  const setCalls = [];
  return {
    data,
    setCalls,
    async get(key) {
      return data.has(key) ? data.get(key) : null;
    },
    async set(key, value, options = {}) {
      setCalls.push({ key, value, options });
      if (options.NX && data.has(key)) return null;
      data.set(key, value);
      return "OK";
    },
    async del(key) {
      data.delete(key);
    },
  };
}

describe("createRedisIdempotencyStore", () => {
  it("claims a key exactly once", async () => {
    const store = createRedisIdempotencyStore({
      client: fakeRedis(),
      ttlMs: 30_000,
    });

    await expect(store.claimPending("k")).resolves.toBe(true);
    await expect(store.claimPending("k")).resolves.toBe(false);
  });

  it("stores and reads a completed result", async () => {
    const client = fakeRedis();
    const store = createRedisIdempotencyStore({ client });

    await store.setDone("k", { status: 200, body: { ok: true } });

    await expect(store.get("k")).resolves.toEqual({
      state: "done",
      status: 200,
      body: { ok: true },
    });
  });

  it("uses SET NX PX for the pending claim", async () => {
    const client = fakeRedis();
    const store = createRedisIdempotencyStore({
      client,
      prefix: "idem:",
      ttlMs: 12_345,
    });
    await store.claimPending("k");

    expect(client.setCalls[0]).toEqual({
      key: "idem:k",
      value: JSON.stringify({ state: "pending" }),
      options: { NX: true, PX: 12_345 },
    });
  });

  it("re-applies the TTL when overwriting a completed result", async () => {
    const client = fakeRedis();
    const store = createRedisIdempotencyStore({ client, ttlMs: 999 });
    await store.setDone("k", { status: 201, body: {} });

    expect(client.setCalls[0].options).toEqual({ PX: 999 });
  });

  it("clears a key so a transient failure can be retried", async () => {
    const store = createRedisIdempotencyStore({ client: fakeRedis() });
    await store.claimPending("k");
    await store.clear("k");
    await expect(store.get("k")).resolves.toBeUndefined();
  });

  it("treats a corrupt entry as absent instead of replaying it", async () => {
    const client = fakeRedis();
    client.data.set("idempotency:k", "not-json");
    const store = createRedisIdempotencyStore({ client });
    await expect(store.get("k")).resolves.toBeUndefined();
  });

  it("requires a connected client", () => {
    expect(() => createRedisIdempotencyStore()).toThrow(/connected Redis client/);
  });

  it("requires REDIS_URL when opening", async () => {
    await expect(openRedisIdempotencyStore({ url: undefined })).rejects.toThrow(
      /REDIS_URL is required/
    );
  });
});
