/**
 * Redis-backed idempotency store for multi-replica deployments.
 *
 * The in-memory store only de-duplicates within one process. Behind a load
 * balancer, two retries of the same `Idempotency-Key` can land on different
 * replicas and both submit on chain. This store keeps the reservation and the
 * completed result in Redis so every replica sees one shared state.
 *
 * `claimPending` uses `SET key value NX PX ttlMs`, which is atomic: exactly one
 * replica wins the claim and the other returns 409.
 *
 * Enable with `IDEMPOTENCY_STORE=redis` and `REDIS_URL=redis://...`.
 * `redis` is an optional dependency: memory-only deployments do not load it.
 */

const DEFAULT_PREFIX = "idempotency:";

/**
 * Wrap an already-connected Redis client. Exported separately so the logic can
 * be tested with a fake client, without a Redis server.
 *
 * @param {object} options
 * @param {{ get: Function, set: Function, del: Function }} options.client
 * @param {string} [options.prefix]
 * @param {number} [options.ttlMs]
 */
export function createRedisIdempotencyStore({
  client,
  prefix = DEFAULT_PREFIX,
  ttlMs = 300_000,
} = {}) {
  if (!client) throw new Error("a connected Redis client is required");

  const keyFor = (key) => `${prefix}${key}`;

  return {
    async get(key) {
      const raw = await client.get(keyFor(key));
      if (raw === null || raw === undefined) return undefined;
      try {
        return JSON.parse(raw);
      } catch {
        // A corrupt entry must not be replayed as a success.
        return undefined;
      }
    },

    async claimPending(key) {
      const value = JSON.stringify({ state: "pending" });
      const result = await client.set(keyFor(key), value, {
        NX: true,
        PX: ttlMs,
      });
      return result === "OK" || result === true;
    },

    async setDone(key, result) {
      await client.set(
        keyFor(key),
        JSON.stringify({
          state: "done",
          status: result.status,
          body: result.body,
        }),
        { PX: ttlMs }
      );
    },

    async clear(key) {
      await client.del(keyFor(key));
    },
  };
}

/**
 * Open a Redis client and return an idempotency store. Call once at startup.
 *
 * @param {object} [options]
 * @param {string} [options.url] defaults to `REDIS_URL`
 * @param {string} [options.prefix]
 * @param {number} [options.ttlMs]
 * @param {(err: Error) => void} [options.onError]
 */
export async function openRedisIdempotencyStore({
  url = process.env.REDIS_URL,
  prefix = DEFAULT_PREFIX,
  ttlMs,
  onError = (err) => console.error("idempotency redis error", err),
} = {}) {
  if (!url) {
    throw new Error("REDIS_URL is required when IDEMPOTENCY_STORE=redis");
  }

  let createClient;
  try {
    ({ createClient } = await import("redis"));
  } catch (err) {
    throw new Error(
      "the 'redis' package is not installed; run `npm install redis` in backend/",
      { cause: err }
    );
  }

  const client = createClient({ url });
  client.on("error", onError);
  await client.connect();

  const store = createRedisIdempotencyStore({ client, prefix, ttlMs });
  store.close = async () => {
    await client.quit();
  };
  return store;
}
