import { app, createApp } from "./app.js";
import { createRateLimiter } from "./rate-limit.js";
import { openRedisRateLimitStore } from "./redis-rate-limit-store.js";
import { openRedisIdempotencyStore } from "./redis-idempotency-store.js";

const PORT = process.env.PORT ?? 3001;

function storeKind(envName) {
  const value = (process.env[envName] ?? "memory").toLowerCase();
  if (value !== "memory" && value !== "redis") {
    throw new Error(`${envName} must be "memory" or "redis", got "${value}"`);
  }
  return value;
}

const RATE_LIMIT_STORE = storeKind("RATE_LIMIT_STORE");
const IDEMPOTENCY_STORE = storeKind("IDEMPOTENCY_STORE");

const options = {};
let rateLimitRedis;
let idempotencyRedis;
let server;

try {
  if (RATE_LIMIT_STORE === "redis") {
    // Fail fast: if the shared store cannot be reached at startup, do not start
    // a replica that would silently fall back to per-instance quotas.
    rateLimitRedis = await openRedisRateLimitStore();
    options.rateLimit = createRateLimiter({ store: rateLimitRedis });
    options.rateLimitStore = "redis";
  }

  if (IDEMPOTENCY_STORE === "redis") {
    // Same fail-fast rule: per-instance idempotency would let two replicas
    // both submit the same retried request on chain.
    idempotencyRedis = await openRedisIdempotencyStore();
    options.idempotencyStore = idempotencyRedis;
    options.idempotencyStoreKind = "redis";
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}

const instance =
  Object.keys(options).length > 0 ? createApp(options) : app;
server = instance.listen(PORT, () =>
  console.log(
    `Oracle service listening on :${PORT} (rate limit: ${RATE_LIMIT_STORE}, idempotency: ${IDEMPOTENCY_STORE})`
  )
);

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    if (rateLimitRedis && typeof rateLimitRedis.close === "function") {
      await rateLimitRedis.close();
    }
    if (idempotencyRedis && typeof idempotencyRedis.close === "function") {
      await idempotencyRedis.close();
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
