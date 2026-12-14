/**
 * Oracle REST API
 *
 * GET  /health                  — liveness and configuration readiness
 * GET  /signals/:address        — compute (but do not submit) signals
 * POST /signals/:address       — compute + submit signals (oracle API key)
 * POST /issuers                — whitelist an issuer (admin API key)
 * DELETE /issuers/:address     — remove an issuer (admin API key)
 * POST /oracles                — whitelist an oracle (admin API key)
 * DELETE /oracles/:address     — remove an oracle (admin API key)
 * GET  /v1/...                 — read-only protocol API for integrators
 *                                (see protocol-api.js and docs/api.md)
 */

import { randomUUID, timingSafeEqual } from "node:crypto";
import express from "express";
import { createAlerter } from "./alerting.js";
import { createAuditLogger } from "./audit-log.js";
import { createIdempotency } from "./idempotency.js";
import {
  buildEvidenceBundle,
  hashEvidenceBundle,
} from "./evidence.js";
import {
  fetchAccount,
  fetchFirstTransactionTime,
  fetchOperations,
  fetchTransactions,
} from "./horizon.js";
import { computeSignals } from "./signals.js";
import { createMetrics } from "./metrics.js";
import { createProtocolRouter } from "./protocol-api.js";
import { createProtocolReader } from "./protocol-reader.js";
import { createRateLimiter, parseTrustProxy } from "./rate-limit.js";
import {
  addIssuer,
  addOracle,
  readCredentialCount,
  removeIssuer,
  removeOracle,
  submitSignals,
} from "./soroban.js";

export function createApp({
  rateLimit,
  trustProxy = process.env.TRUST_PROXY,
  rateLimitStore = process.env.RATE_LIMIT_STORE ?? "memory",
  audit = createAuditLogger(),
  idempotency,
  idempotencyStore,
  idempotencyStoreKind = process.env.IDEMPOTENCY_STORE ?? "memory",
  alert = createAlerter(),
  metrics = createMetrics(),
  read = createProtocolReader(),
} = {}) {
  const app = express();
  const configuredTtl = Number(process.env.IDEMPOTENCY_TTL_MS);
  const idempotencyTtlMs =
    Number.isFinite(configuredTtl) && configuredTtl > 0
      ? Math.floor(configuredTtl)
      : undefined;
  const idempotent =
    idempotency ??
    createIdempotency({
      store: idempotencyStore,
      ttlMs: idempotencyTtlMs,
      onEvent: (event, fields) => audit(`idempotency.${event}`, fields),
    });

  // Only trust forwarded client addresses from proxies we configure. Without
  // this, a caller could spoof X-Forwarded-For and evade rate limiting.
  const trustedProxies = parseTrustProxy(trustProxy);
  if (trustedProxies !== false) {
    app.set("trust proxy", trustedProxies);
  }

  // Baseline response headers. Cross-origin reads are opt-in: set
  // CORS_ALLOWED_ORIGINS to a comma-separated list of exact origins (for
  // example the Vercel frontend) when a browser client calls this API. With no
  // list, no Access-Control-Allow-Origin header is sent, so browsers block the
  // read. Wildcards are rejected on purpose.
  const allowedOrigins = String(process.env.CORS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value && value !== "*");

  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const origin = req.headers.origin;
    const allowed = Boolean(origin) && allowedOrigins.includes(origin);
    res.setHeader(
      "Cross-Origin-Resource-Policy",
      allowed ? "cross-origin" : "same-origin",
    );
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        res.setHeader("Access-Control-Max-Age", "600");
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: "64kb" }));
  // Throttle every endpoint except the unauthenticated liveness probe.
  app.use(rateLimit ?? createRateLimiter());
  app.use(metrics.middleware());

  const STELLAR_ADDRESS = /^G[A-Z2-7]{55}$/;

  /**
   * Constant-time string comparison. A plain `!==` exits on the first
   * differing byte, which leaks the shared prefix of an API key to a caller
   * who can measure response timing. Compare equal-length buffers with
   * `timingSafeEqual` and always do a full comparison for mismatched lengths.
   */
  function safeEqual(actual, expected) {
    if (typeof actual !== "string") return false;
    const provided = Buffer.from(actual, "utf8");
    const secret = Buffer.from(expected, "utf8");
    if (provided.length !== secret.length) {
      // Compare the secret with itself so the branch does no less work than
      // the equal-length path; the result is discarded.
      timingSafeEqual(secret, secret);
      return false;
    }
    return timingSafeEqual(provided, secret);
  }

  /**
   * Verify an API key against the current secret and, during a rotation
   * window, the previous one (`<envName>_PREVIOUS`). Accepting both lets an
   * operator roll a key without dropping in-flight clients; removing the
   * previous value completes the rotation. Every comparison is constant-time.
   */
  function requireApiKey(req, res, envName) {
    const current = process.env[envName];
    const previous = process.env[`${envName}_PREVIOUS`];
    if (!current && !previous) {
      // Distinguish "not configured" (503, operator error) from a bad key
      // (401, caller error) so a deployment misconfiguration is obvious.
      void alert("api_key_not_configured", {
        severity: "critical",
        message: `${envName} is not configured`,
        fields: { envName },
      });
      res.status(503).json({ error: `${envName} is not configured` });
      return false;
    }
    const provided = req.header("x-api-key");
    // Evaluate both comparisons so the accept path costs the same whether or
    // not a rotation window is open.
    const matchesCurrent = current ? safeEqual(provided, current) : false;
    const matchesPrevious = previous ? safeEqual(provided, previous) : false;
    if (!matchesCurrent && !matchesPrevious) {
      res.status(401).json({ error: "unauthorized" });
      return false;
    }
    return true;
  }

  function validAddress(value) {
    return typeof value === "string" && STELLAR_ADDRESS.test(value);
  }

  /**
   * Only the five numeric signals are submitted on chain. The breakdown and
   * diagnostics are returned to callers for explainability but never signed
   * into a contract argument.
   */
  function signalPayload(scored) {
    return {
      txVolume: scored.txVolume,
      credentialCount: scored.credentialCount,
      governanceVotes: scored.governanceVotes,
      accountAgeDays: scored.accountAgeDays,
      defiInteractions: scored.defiInteractions,
    };
  }

  async function collectSignals(address) {
    const [account, transactions, operations, firstTransactionTime] =
      await Promise.all([
        fetchAccount(address),
        fetchTransactions(address),
        fetchOperations(address),
        fetchFirstTransactionTime(address),
      ]);

    if (!account) return null;

    const credentialCount = await readCredentialCount(address);
    return computeSignals(
      account,
      transactions,
      operations,
      firstTransactionTime,
      credentialCount
    );
  }

  app.get("/metrics", (_req, res) => {
    res.type("text/plain; version=0.0.4").send(metrics.render());
  });

  app.use("/v1", createProtocolRouter({ read, metrics }));

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      horizonUrl:
        process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org",
      oracleSubmission: Boolean(
        process.env.ORACLE_SECRET && process.env.REPUTATION_CONTRACT
      ),
      issuerManagement: Boolean(
        process.env.ADMIN_SECRET && process.env.CREDENTIAL_CONTRACT
      ),
      rateLimitStore: rateLimitStore === "redis" ? "redis" : "memory",
      idempotencyStore:
        idempotencyStoreKind === "redis" ? "redis" : "memory",
    });
  });

  app.get("/signals/:address", async (req, res) => {
    const { address } = req.params;
    if (!validAddress(address)) {
      return res.status(400).json({ error: "invalid Stellar address" });
    }
    try {
      const scored = await collectSignals(address);
      if (!scored) {
        return res.status(404).json({ error: "account not found" });
      }
      return res.json({
        address,
        signals: signalPayload(scored),
        breakdown: scored.breakdown,
        diagnostics: scored.diagnostics,
      });
    } catch (err) {
      console.error(err);
      void alert("signal_pipeline_error", {
        severity: "warning",
        message: "signal pipeline failed",
        fields: { address },
      });
      return res.status(502).json({ error: "oracle pipeline error" });
    }
  });

  app.post("/signals/:address", async (req, res) => {
    if (!requireApiKey(req, res, "ORACLE_API_KEY")) return;
    const { address } = req.params;
    const headerRequestId = req.header("x-request-id");
    if (
      headerRequestId !== undefined &&
      !/^[A-Za-z0-9._:-]{1,128}$/.test(headerRequestId)
    ) {
      return res.status(400).json({ error: "invalid x-request-id" });
    }
    const requestId = headerRequestId ?? randomUUID();
    if (!validAddress(address)) {
      audit("oracle.submission.rejected", {
        requestId,
        reason: "invalid_address",
      });
      metrics.inc("oracle_submissions_total", { result: "rejected" });
      return res.status(400).json({ error: "invalid Stellar address" });
    }

    const startedAt = Date.now();
    await idempotent(req, res, async () => {
      try {
        const scored = await collectSignals(address);
        if (!scored) {
          audit("oracle.submission.rejected", {
            requestId,
            address,
            reason: "account_not_found",
          });
          metrics.inc("oracle_submissions_total", {
            result: "rejected",
          });
          return { status: 404, body: { error: "account not found" } };
        }
        const signals = signalPayload(scored);
        const evidenceBundle = buildEvidenceBundle({
          address,
          signals,
          breakdown: scored.breakdown,
          diagnostics: scored.diagnostics,
        });
        const evidence = hashEvidenceBundle(evidenceBundle);
        const result = await submitSignals(address, signals, {
          evidenceHash: evidence.hash,
          evidenceUri: evidence.uri,
        });
        audit("oracle.submission.accepted", {
          requestId,
          address,
          transactionHash: result.hash,
          ledger: result.ledger,
          durationMs: Date.now() - startedAt,
          signals,
          evidenceHash: evidence.hex,
          evidenceUri: evidence.uri,
        });
        metrics.inc("oracle_submissions_total", { result: "accepted" });
        return {
          status: 200,
          body: {
            address,
            signals,
            breakdown: scored.breakdown,
            diagnostics: scored.diagnostics,
            evidenceBundle,
            evidenceHash: evidence.hex,
            evidenceUri: evidence.uri,
            nonce: result.nonce?.toString?.() ?? null,
            transactionHash: result.hash,
            ledger: result.ledger,
          },
        };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "oracle submission failed";
        audit("oracle.submission.failed", {
          requestId,
          address,
          durationMs: Date.now() - startedAt,
          error: message,
        });
        metrics.inc("oracle_submissions_total", { result: "failed" });
        void alert("oracle_submission_failed", {
          severity: "critical",
          message: "oracle submission failed",
          fields: { requestId, address, error: message },
        });
        console.error(err);
        return { status: 502, body: { error: message } };
      }
    });
  });

  app.post("/issuers", async (req, res) => {
    if (!requireApiKey(req, res, "ADMIN_API_KEY")) return;
    const { issuer } = req.body ?? {};
    if (!validAddress(issuer)) {
      return res.status(400).json({ error: "invalid issuer address" });
    }
    try {
      const result = await addIssuer(issuer);
      return res
        .status(201)
        .json({ issuer, transactionHash: result.hash });
    } catch (err) {
      console.error(err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : "issuer update failed",
      });
    }
  });

  app.delete("/issuers/:issuer", async (req, res) => {
    if (!requireApiKey(req, res, "ADMIN_API_KEY")) return;
    if (!validAddress(req.params.issuer)) {
      return res.status(400).json({ error: "invalid issuer address" });
    }
    try {
      const result = await removeIssuer(req.params.issuer);
      return res.json({
        issuer: req.params.issuer,
        transactionHash: result.hash,
      });
    } catch (err) {
      console.error(err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : "issuer update failed",
      });
    }
  });

  app.post("/oracles", async (req, res) => {
    if (!requireApiKey(req, res, "ADMIN_API_KEY")) return;
    const { oracle } = req.body ?? {};
    if (!validAddress(oracle)) {
      return res.status(400).json({ error: "invalid oracle address" });
    }
    try {
      const result = await addOracle(oracle);
      return res.status(201).json({ oracle, transactionHash: result.hash });
    } catch (err) {
      console.error(err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : "oracle update failed",
      });
    }
  });

  app.delete("/oracles/:oracle", async (req, res) => {
    if (!requireApiKey(req, res, "ADMIN_API_KEY")) return;
    if (!validAddress(req.params.oracle)) {
      return res.status(400).json({ error: "invalid oracle address" });
    }
    try {
      const result = await removeOracle(req.params.oracle);
      return res.json({
        oracle: req.params.oracle,
        transactionHash: result.hash,
      });
    } catch (err) {
      console.error(err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : "oracle update failed",
      });
    }
  });

  return app;
}

export const app = createApp();
