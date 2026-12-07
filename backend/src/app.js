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
 */

import { randomUUID, timingSafeEqual } from "node:crypto";
import express from "express";
import { createAuditLogger } from "./audit-log.js";
import { createIdempotency } from "./idempotency.js";
import {
  fetchAccount,
  fetchFirstTransactionTime,
  fetchOperations,
  fetchTransactions,
} from "./horizon.js";
import { computeSignals } from "./signals.js";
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
      ttlMs: idempotencyTtlMs,
      onEvent: (event, fields) => audit(`idempotency.${event}`, fields),
    });

  // Only trust forwarded client addresses from proxies we configure. Without
  // this, a caller could spoof X-Forwarded-For and evade rate limiting.
  const trustedProxies = parseTrustProxy(trustProxy);
  if (trustedProxies !== false) {
    app.set("trust proxy", trustedProxies);
  }

  app.use(express.json({ limit: "64kb" }));
  // Throttle every endpoint except the unauthenticated liveness probe.
  app.use(rateLimit ?? createRateLimiter());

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

  function requireApiKey(req, res, envName) {
    const expected = process.env[envName];
    if (!expected) {
      // Distinguish "not configured" (503, operator error) from a bad key
      // (401, caller error) so a deployment misconfiguration is obvious.
      res.status(503).json({ error: `${envName} is not configured` });
      return false;
    }
    if (!safeEqual(req.header("x-api-key"), expected)) {
      res.status(401).json({ error: "unauthorized" });
      return false;
    }
    return true;
  }

  function validAddress(value) {
    return typeof value === "string" && STELLAR_ADDRESS.test(value);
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
    });
  });

  app.get("/signals/:address", async (req, res) => {
    const { address } = req.params;
    if (!validAddress(address)) {
      return res.status(400).json({ error: "invalid Stellar address" });
    }
    try {
      const signals = await collectSignals(address);
      if (!signals) {
        return res.status(404).json({ error: "account not found" });
      }
      return res.json({ address, signals });
    } catch (err) {
      console.error(err);
      return res.status(502).json({ error: "oracle pipeline error" });
    }
  });

  app.post("/signals/:address", async (req, res) => {
    if (!requireApiKey(req, res, "ORACLE_API_KEY")) return;
    const { address } = req.params;
    const requestId = req.header("x-request-id") ?? randomUUID();
    if (!validAddress(address)) {
      audit("oracle.submission.rejected", {
        requestId,
        reason: "invalid_address",
      });
      return res.status(400).json({ error: "invalid Stellar address" });
    }

    const startedAt = Date.now();
    await idempotent(req, res, async () => {
      try {
        const signals = await collectSignals(address);
        if (!signals) {
          audit("oracle.submission.rejected", {
            requestId,
            address,
            reason: "account_not_found",
          });
          return { status: 404, body: { error: "account not found" } };
        }
        const result = await submitSignals(address, signals);
        audit("oracle.submission.accepted", {
          requestId,
          address,
          transactionHash: result.hash,
          ledger: result.ledger,
          durationMs: Date.now() - startedAt,
          signals,
        });
        return {
          status: 200,
          body: {
            address,
            signals,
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
