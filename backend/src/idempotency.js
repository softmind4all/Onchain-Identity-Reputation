/**
 * Request idempotency for authenticated oracle submissions.
 *
 * A client that retries `POST /signals/:address` (network timeout, proxy retry,
 * operator script re-run) can otherwise sign and submit the same update twice.
 * The reputation contract only keeps an oracle's latest submission, so the
 * on-chain effect is small, but a duplicate still costs a transaction and makes
 * audit logs ambiguous.
 *
 * Callers opt in with an `Idempotency-Key` header:
 *
 * - first request: runs, and a 2xx/4xx result is remembered for `ttlMs`
 * - same key while in flight: HTTP 409
 * - same key after completion: the stored status/body is replayed with
 *   `Idempotent-Replayed: true`
 * - a 5xx is *not* remembered, so a transient upstream failure can be retried
 * - no header: no behaviour change
 *
 * The default store is process-local. A multi-replica deployment needs a shared
 * store (the same constraint as the rate limiter); this module exposes the
 * store interface so one can be supplied.
 */

const CLEANUP_INTERVAL_MS = 60_000;

export class MemoryIdempotencyStore {
  /**
   * @param {{ now?: () => number, ttlMs?: number, maxEntries?: number }} [options]
   */
  constructor({ now = Date.now, ttlMs = 300_000, maxEntries = 10_000 } = {}) {
    this.now = now;
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.entries = new Map();

    const cleanup = setInterval(() => this.prune(), CLEANUP_INTERVAL_MS);
    if (typeof cleanup.unref === "function") cleanup.unref();
  }

  prune() {
    const current = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= current) this.entries.delete(key);
    }
  }

  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  setPending(key) {
    this.evict();
    this.entries.set(key, {
      state: "pending",
      expiresAt: this.now() + this.ttlMs,
    });
  }

  setDone(key, result) {
    this.entries.set(key, {
      state: "done",
      result,
      status: result.status,
      body: result.body,
      expiresAt: this.now() + this.ttlMs,
    });
  }

  clear(key) {
    this.entries.delete(key);
  }

  evict() {
    if (this.entries.size < this.maxEntries) return;
    this.prune();
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }
}

function send(res, result) {
  if (!result) {
    if (!res.headersSent) res.status(500).json({ error: "no response" });
    return;
  }
  res.status(result.status).json(result.body);
}

/**
 * Build an idempotency runner.
 *
 * `handler()` must return `{ status, body }` and must not write to `res`.
 *
 * @param {object} [options]
 * @param {MemoryIdempotencyStore} [options.store]
 * @param {() => number} [options.now]
 * @param {number} [options.ttlMs]
 * @param {string} [options.headerName]
 * @param {number} [options.maxKeyLength]
 * @param {(event: string, fields?: object) => void} [options.onEvent]
 */
export function createIdempotency({
  store,
  now = Date.now,
  ttlMs,
  headerName = "idempotency-key",
  maxKeyLength = 200,
  onEvent = () => {},
} = {}) {
  const resolvedStore = store ?? new MemoryIdempotencyStore({ now, ttlMs });

  async function run(req, res, handler) {
    const raw = req.header(headerName);

    if (raw === undefined) {
      const result = await handler();
      send(res, result);
      return result;
    }

    const key = String(raw).trim();
    if (!key || key.length > maxKeyLength) {
      res.status(400).json({
        error: `invalid ${headerName} header (1-${maxKeyLength} characters)`,
      });
      return undefined;
    }

    // Scope includes method and path so one key cannot replay across endpoints.
    const scope = `${req.method} ${req.baseUrl ?? ""}${req.path} ${key}`;
    const existing = resolvedStore.get(scope);

    if (existing?.state === "pending") {
      onEvent("conflict", { key });
      res.status(409).json({
        error: "a request with this idempotency key is already in progress",
      });
      return undefined;
    }

    if (existing?.state === "done") {
      onEvent("replayed", { key, status: existing.status });
      res.set("Idempotent-Replayed", "true");
      res.status(existing.status).json(existing.body);
      return existing.result;
    }

    resolvedStore.setPending(scope);
    try {
      const result = await handler();
      if (result && result.status < 500) {
        resolvedStore.setDone(scope, result);
      } else {
        // Let a transient 5xx be retried with the same key.
        resolvedStore.clear(scope);
      }
      send(res, result);
      return result;
    } catch (err) {
      resolvedStore.clear(scope);
      throw err;
    }
  }

  run.store = resolvedStore;
  return run;
}
