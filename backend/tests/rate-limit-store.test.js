import {
  MemoryRateLimitStore,
  parseTrustProxy,
} from "../src/rate-limit.js";
import { createRedisRateLimitStore } from "../src/redis-rate-limit-store.js";

describe("MemoryRateLimitStore", () => {
  it("counts per key and resets when the window expires", () => {
    const clock = { now: 1_000 };
    const store = new MemoryRateLimitStore({ now: () => clock.now });

    expect(store.increment("a", 1_000)).toEqual({
      count: 1,
      resetAt: 2_000,
    });
    expect(store.increment("a", 1_000).count).toBe(2);
    expect(store.increment("b", 1_000).count).toBe(1);

    clock.now = 2_001;
    const reset = store.increment("a", 1_000);
    expect(reset.count).toBe(1);
    expect(reset.resetAt).toBe(3_001);
  });

  it("clears all buckets", () => {
    const store = new MemoryRateLimitStore({ now: () => 1_000 });
    store.increment("a", 1_000);
    store.reset();
    expect(store.increment("a", 1_000).count).toBe(1);
  });
});

describe("createRedisRateLimitStore", () => {
  function fakeClient() {
    const values = new Map();
    const ttls = new Map();
    const calls = { incr: [], pExpire: [], pTTL: [] };
    return {
      calls,
      values,
      ttls,
      async incr(key) {
        calls.incr.push(key);
        const next = (values.get(key) ?? 0) + 1;
        values.set(key, next);
        return next;
      },
      async pExpire(key, ms) {
        calls.pExpire.push([key, ms]);
        ttls.set(key, ms);
        return 1;
      },
      async pTTL(key) {
        calls.pTTL.push(key);
        return ttls.get(key) ?? -1;
      },
    };
  }

  it("increments a shared key and sets the expiry once", async () => {
    const client = fakeClient();
    const store = createRedisRateLimitStore({
      client,
      now: () => 1_000,
    });

    const first = await store.increment("1.2.3.4", 60_000);
    expect(first.count).toBe(1);
    expect(first.resetAt).toBe(61_000);
    expect(client.calls.pExpire).toHaveLength(1);

    const second = await store.increment("1.2.3.4", 60_000);
    expect(second.count).toBe(2);
    expect(client.calls.pExpire).toHaveLength(1);
  });

  it("namespaces keys per fixed window bucket", async () => {
    const clock = { now: 1_000 };
    const client = fakeClient();
    const store = createRedisRateLimitStore({ client, now: () => clock.now });

    await store.increment("client", 1_000);
    clock.now = 2_500;
    const next = await store.increment("client", 1_000);

    expect(next.count).toBe(1);
    expect(client.calls.incr).toHaveLength(2);
    expect(client.calls.incr[0]).not.toBe(client.calls.incr[1]);
  });

  it("re-applies an expiry when a key has no TTL", async () => {
    const client = fakeClient();
    const store = createRedisRateLimitStore({ client, now: () => 1_000 });

    await store.increment("client", 60_000);
    // Simulate a key that lost its expiry (e.g. a crashed first writer).
    client.ttls.clear();

    const result = await store.increment("client", 60_000);
    expect(result.count).toBe(2);
    expect(client.calls.pExpire).toHaveLength(2);
  });
});

describe("parseTrustProxy", () => {
  it("trusts no proxy by default", () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy(0)).toBe(false);
  });

  it("accepts a boolean, hop count or CIDR list", () => {
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy(2)).toBe(2);
    expect(parseTrustProxy("2")).toBe(2);
    expect(parseTrustProxy("loopback, 10.0.0.0/8")).toEqual([
      "loopback",
      "10.0.0.0/8",
    ]);
    expect(parseTrustProxy("::1")).toEqual(["::1"]);
  });

  it("rejects values Express would not understand", () => {
    expect(() => parseTrustProxy("not-a-proxy")).toThrow(
      "invalid TRUST_PROXY entry"
    );
    expect(() => parseTrustProxy(-1)).toThrow("invalid TRUST_PROXY hop count");
  });
});
