/**
 * Fixed-window rate limiting with a pluggable shared store.
 *
 * The default `MemoryRateLimitStore` is process-local: it is correct for a
 * single instance but each replica would enforce its own quota. Deployments
 * with more than one instance should pass a shared store (see
 * `redis-rate-limit-store.js`), so all replicas count against one budget.
 *
 * Store contract: `increment(key, windowMs)` must atomically return the
 * post-increment `{ count, resetAt }` for the current window. The operation
 * must be atomic across instances (Redis `INCR` + expiry does this).
 */

const CLEANUP_INTERVAL_MS = 60_000;

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

/**
 * Process-local store. Bundled cleanup is `unref`'d so it never keeps the
 * process alive on its own.
 */
export class MemoryRateLimitStore {
  /** @param {{ now?: () => number }} [options] */
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.buckets = new Map();

    const cleanup = setInterval(() => this.prune(), CLEANUP_INTERVAL_MS);
    if (typeof cleanup.unref === "function") cleanup.unref();
  }

  prune() {
    const current = this.now();
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= current) this.buckets.delete(key);
    }
  }

  increment(key, windowMs) {
    const current = this.now();
    let bucket = this.buckets.get(key);

    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      this.buckets.set(key, bucket);
    }

    bucket.count += 1;
    return { count: bucket.count, resetAt: bucket.resetAt };
  }

  reset() {
    this.buckets.clear();
  }
}

/**
 * @param {object} [options]
 * @param {{ increment: (key: string, windowMs: number) => ({count: number, resetAt: number}) | Promise<{count: number, resetAt: number}> }} [options.store]
 * @param {number} [options.windowMs] window length in milliseconds
 * @param {number} [options.max] requests allowed per window per key
 * @param {(req: import("express").Request) => string} [options.keyGenerator]
 * @param {() => number} [options.now] clock used for header math
 * @param {string[]} [options.skipPaths] paths excluded from limiting
 */
export function createRateLimiter({
  windowMs = positiveInteger(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  max = positiveInteger(process.env.RATE_LIMIT_MAX, 120),
  keyGenerator = (req) => req.ip ?? "unknown",
  now = Date.now,
  skipPaths = ["/health"],
  // Declared after `now` so the default store shares the injected clock.
  store = new MemoryRateLimitStore({ now }),
} = {}) {
  async function middleware(req, res, next) {
    if (skipPaths.includes(req.path)) return next();

    let result;
    try {
      result = await store.increment(keyGenerator(req), windowMs);
    } catch (err) {
      // Availability over strictness: a store outage must not take the whole
      // API down. Log loudly so the outage is visible, and let the request
      // through without quota headers.
      console.error("rate limit store unavailable; allowing request", err);
      return next();
    }

    const { count, resetAt } = result;
    // `count` includes this request. The headers keep the historical
    // semantics: the first allowed request reports the full budget.
    const remaining = Math.max(0, max - count + 1);
    const resetSeconds = Math.max(1, Math.ceil((resetAt - now()) / 1000));

    res.set("RateLimit-Limit", String(max));
    res.set("RateLimit-Remaining", String(remaining));
    res.set("RateLimit-Reset", String(resetSeconds));

    if (count > max) {
      res.set("Retry-After", String(resetSeconds));
      return res.status(429).json({
        error: "rate limit exceeded",
        retryAfterSeconds: resetSeconds,
      });
    }

    return next();
  }

  middleware.reset = async () => {
    if (typeof store.reset === "function") await store.reset();
  };
  return middleware;
}

const PROXY_KEYWORDS = new Set(["loopback", "linklocal", "uniquelocal"]);

/**
 * Parse `TRUST_PROXY` into an Express `trust proxy` value.
 *
 * Default (`undefined`/`false`) trusts no proxy, so `req.ip` is the socket
 * address and `X-Forwarded-For` cannot be spoofed to evade the limiter.
 * Set it only to the proxies you actually run, e.g.
 * `TRUST_PROXY=loopback` or `TRUST_PROXY=10.0.0.0/8,172.16.0.0/12`.
 *
 * `true` is accepted for compatibility but trusts every hop; prefer an
 * explicit hop count or CIDR list.
 */
export function parseTrustProxy(value) {
  if (
    value === undefined ||
    value === null ||
    value === "" ||
    value === false ||
    value === "false" ||
    value === 0
  ) {
    return false;
  }

  if (value === true || value === "true") return true;

  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`invalid TRUST_PROXY hop count: ${value}`);
    }
    return value;
  }

  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) return Number(raw);

  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0) return false;

  for (const entry of entries) {
    if (PROXY_KEYWORDS.has(entry)) continue;
    // IP or CIDR only. Reject anything Express would not understand so a
    // typo fails at startup instead of silently trusting the wrong hops.
    if (!/^[0-9a-fA-F:.\/]+$/.test(entry)) {
      throw new Error(`invalid TRUST_PROXY entry: ${entry}`);
    }
  }

  return entries;
}
