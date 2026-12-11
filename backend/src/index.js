import { app, createApp } from "./app.js";
import { createRateLimiter } from "./rate-limit.js";
import { openRedisRateLimitStore } from "./redis-rate-limit-store.js";

const PORT = process.env.PORT ?? 3001;
const STORE = (process.env.RATE_LIMIT_STORE ?? "memory").toLowerCase();

if (STORE !== "memory" && STORE !== "redis") {
  throw new Error(
    `RATE_LIMIT_STORE must be "memory" or "redis", got "${STORE}"`
  );
}

let store;
let server;

if (STORE === "redis") {
  // Fail fast: if the shared store cannot be reached at startup, do not start
  // a replica that would silently fall back to per-instance quotas.
  store = await openRedisRateLimitStore();
  server = createApp({
    rateLimit: createRateLimiter({ store }),
    rateLimitStore: STORE,
  }).listen(PORT, () =>
    console.log(`Oracle service listening on :${PORT} (rate limit: redis)`)
  );
} else {
  server = app.listen(PORT, () =>
    console.log(`Oracle service listening on :${PORT} (rate limit: memory)`)
  );
}

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    if (store && typeof store.close === "function") {
      await store.close();
    }
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
