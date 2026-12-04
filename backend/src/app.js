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

import express from "express";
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
} = {}) {
  const app = express();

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

  function requireApiKey(req, res, envName) {
    const expected = process.env[envName];
    if (!expected) {
      res.status(503).json({ error: `${envName} is not configured` });
      return false;
    }
    if (req.header("x-api-key") !== expected) {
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
    if (!validAddress(address)) {
      return res.status(400).json({ error: "invalid Stellar address" });
    }
    try {
      const signals = await collectSignals(address);
      if (!signals) {
        return res.status(404).json({ error: "account not found" });
      }
      const result = await submitSignals(address, signals);
      return res.json({
        address,
        signals,
        transactionHash: result.hash,
        ledger: result.ledger,
      });
    } catch (err) {
      console.error(err);
      return res.status(502).json({
        error: err instanceof Error ? err.message : "oracle submission failed",
      });
    }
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
