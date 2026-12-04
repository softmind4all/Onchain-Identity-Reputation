/**
 * In-memory fixed-window rate limiter.
 *
 * It is intentionally dependency-free and process-local: a single oracle
 * instance is the deployment model today. If the service is scaled
 * horizontally, move the counters to a shared store (e.g. Redis) so each
 * instance does not enforce its own quota.
 */

const CLEANUP_INTERVAL_MS = 60_000;

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * @param {object} [options]
 * @param {number} [options.windowMs] window length in milliseconds
 * @param {number} [options.max] requests allowed per window per key
 * @param {(req: import("express").Request) => string} [options.keyGenerator]
 * @param {() => number} [options.now] clock, replaceable in tests
 * @param {string[]} [options.skipPaths] paths excluded from limiting
 */
export function createRateLimiter({
  windowMs = positiveInteger(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  max = positiveInteger(process.env.RATE_LIMIT_MAX, 120),
  keyGenerator = (req) => req.ip ?? "unknown",
  now = Date.now,
  skipPaths = ["/health"],
} = {}) {
  const buckets = new Map();

  function prune() {
    const current = now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= current) buckets.delete(key);
    }
  }

  const cleanup = setInterval(prune, CLEANUP_INTERVAL_MS);
  // Do not keep the process alive just for cleanup.
  if (typeof cleanup.unref === "function") cleanup.unref();

  function middleware(req, res, next) {
    if (skipPaths.includes(req.path)) return next();

    const current = now();
    const key = keyGenerator(req);
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }

    const remaining = Math.max(0, max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - current) / 1000));
    res.set("RateLimit-Limit", String(max));
    res.set("RateLimit-Remaining", String(remaining));
    res.set("RateLimit-Reset", String(resetSeconds));

    if (bucket.count >= max) {
      res.set("Retry-After", String(resetSeconds));
      return res.status(429).json({
        error: "rate limit exceeded",
        retryAfterSeconds: resetSeconds,
      });
    }

    bucket.count += 1;
    return next();
  }

  middleware.reset = () => buckets.clear();
  return middleware;
}
