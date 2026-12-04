/**
 * Redis-backed rate limit store.
 *
 * Counters live in Redis so every replica enforces one shared budget. The key
 * includes the fixed window bucket; `INCR` is atomic and the first increment
 * sets the expiry, so a burst across processes cannot over-admit.
 *
 * Enable with `RATE_LIMIT_STORE=redis` and `REDIS_URL=redis://...`.
 * `redis` is an optional dependency: memory-only deployments do not load it.
 */

const DEFAULT_PREFIX = "ratelimit:";

/**
 * Wrap an already-connected Redis client. Exported separately so the logic can
 * be tested with a fake client, without a Redis server.
 *
 * @param {object} options
 * @param {{ incr: (key: string) => Promise<number>, pExpire: (key: string, ms: number) => Promise<unknown>, pTTL: (key: string) => Promise<number> }} options.client
 * @param {string} [options.prefix]
 * @param {() => number} [options.now]
 */
export function createRedisRateLimitStore({
  client,
  prefix = DEFAULT_PREFIX,
  now = Date.now,
} = {}) {
  if (!client) throw new Error("a connected Redis client is required");

  return {
    async increment(key, windowMs) {
      const bucket = Math.floor(now() / windowMs);
      const redisKey = `${prefix}${key}:${bucket}`;

      const count = await client.incr(redisKey);
      let ttl = await client.pTTL(redisKey);

      // New bucket, or a key that lost its expiry: (re)set the window. Do this
      // after INCR so a crash cannot leave a counter that never expires.
      if (count === 1 || ttl < 0) {
        await client.pExpire(redisKey, windowMs);
        ttl = windowMs;
      }

      return { count, resetAt: now() + ttl };
    },
  };
}

/**
 * Open a Redis client and return a rate limit store. Call once at startup.
 *
 * @param {object} [options]
 * @param {string} [options.url] defaults to `REDIS_URL`
 * @param {string} [options.prefix]
 * @param {(err: Error) => void} [options.onError]
 */
export async function openRedisRateLimitStore({
  url = process.env.REDIS_URL,
  prefix = DEFAULT_PREFIX,
  onError = (err) => console.error("rate limit redis error", err),
} = {}) {
  if (!url) {
    throw new Error("REDIS_URL is required when RATE_LIMIT_STORE=redis");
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

  const store = createRedisRateLimitStore({ client, prefix });
  store.close = async () => {
    await client.quit();
  };
  return store;
}
