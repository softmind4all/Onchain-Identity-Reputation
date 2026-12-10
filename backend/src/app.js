/**
 * Oracle & Issuer REST API
 *
 * GET  /health              — liveness & readiness check
 * GET  /signals/:address    — compute reputation signals for a Stellar address
 * POST /signals/:address    — compute & submit signals on-chain (API key protected)
 * POST /credentials/issue   — issue a verifiable credential on-chain (API key protected)
 */

import crypto from "node:crypto";
import express from "express";
import {
  fetchAccount,
  fetchAccountCreationTime,
  fetchOperations,
  fetchTransactions,
} from "./horizon.js";
import { computeSignals } from "./signals.js";
import { issueCredentialOnChain, submitSignalsOnChain } from "./soroban.js";

export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));

function logEvent(level, event, meta = {}) {
  if (process.env.NODE_ENV === "test") return;
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      level,
      event,
      ...meta,
    })
  );
}

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  next();
});

// Bounded sliding-window in-memory rate limiter per IP
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX ?? 60);
const MAX_RATE_BUCKETS = 10_000;
const rateBuckets = new Map();

function pruneRateBuckets(now) {
  if (rateBuckets.size <= MAX_RATE_BUCKETS) return;
  for (const [k, v] of rateBuckets.entries()) {
    if (now - v.windowStart >= RATE_LIMIT_WINDOW_MS) {
      rateBuckets.delete(k);
    }
  }
}

export function rateLimitMiddleware(req, res, next) {
  if (process.env.NODE_ENV === "test" && req.header("x-test-rate-limit") !== "1") {
    return next();
  }
  const ip = req.ip || "unknown";
  const now = Date.now();
  pruneRateBuckets(now);

  const entry = rateBuckets.get(ip);
  if (!entry || now - entry.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(ip, { windowStart: now, count: 1 });
    return next();
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX) {
    return res.status(429).json({ error: "rate limit exceeded" });
  }
  return next();
}

app.use(rateLimitMiddleware);

const STELLAR_ADDR_RE = /^G[A-Z2-7]{55}$/;
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireApiKey(req, res, next) {
  const expected = process.env.ORACLE_API_KEY;
  if (!expected) {
    return res.status(503).json({ error: "write endpoints not configured" });
  }
  const provided = req.header("x-api-key");
  if (!provided || !timingSafeMatch(provided, expected)) {
    logEvent("warn", "auth_failed", { path: req.path, ip: req.ip });
    return res.status(401).json({ error: "unauthorized" });
  }
  return next();
}

function parseNonNegInt(val, max) {
  if (val === undefined || val === null) return 0;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 0 || n > max) return null;
  return n;
}

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    uptimeSeconds: Math.floor(process.uptime()),
    writeEnabled: Boolean(process.env.ORACLE_API_KEY),
  });
});

app.get("/signals/:address", async (req, res) => {
  const { address } = req.params;
  if (!STELLAR_ADDR_RE.test(address)) {
    return res.status(400).json({ error: "invalid Stellar address" });
  }

  try {
    const account = await fetchAccount(address);
    if (!account) {
      return res.status(404).json({ error: "account not found" });
    }

    const [createdAt, transactions, operations] = await Promise.all([
      fetchAccountCreationTime(address),
      fetchTransactions(address),
      fetchOperations(address),
    ]);

    const signals = computeSignals(account, transactions, operations, { createdAt });
    return res.json({ address, signals });
  } catch (err) {
    logEvent("error", "signals_fetch_failed", { address, message: err.message });
    return res.status(502).json({ error: "upstream error" });
  }
});

app.post("/signals/:address", requireApiKey, async (req, res) => {
  const { address } = req.params;
  if (!STELLAR_ADDR_RE.test(address)) {
    return res.status(400).json({ error: "invalid Stellar address" });
  }

  const activeCredentials = parseNonNegInt(req.body?.activeCredentials, 1000);
  const governanceVotes = parseNonNegInt(req.body?.governanceVotes, 10_000);
  if (activeCredentials === null || governanceVotes === null) {
    return res.status(400).json({ error: "invalid activeCredentials or governanceVotes" });
  }

  try {
    const account = await fetchAccount(address);
    if (!account) {
      return res.status(404).json({ error: "account not found" });
    }

    const [createdAt, transactions, operations] = await Promise.all([
      fetchAccountCreationTime(address),
      fetchTransactions(address),
      fetchOperations(address),
    ]);

    const signals = computeSignals(account, transactions, operations, {
      createdAt,
      activeCredentials,
      governanceVotes,
    });

    const tx = await submitSignalsOnChain(address, signals);
    logEvent("info", "signals_submitted", { address, txHash: tx.hash });
    return res.json({ address, signals, txHash: tx.hash });
  } catch (err) {
    logEvent("error", "signals_submit_failed", { address, message: err.message });
    return res.status(502).json({ error: err.message ?? "submission failed" });
  }
});

app.post("/credentials/issue", requireApiKey, async (req, res) => {
  const { subject, credentialType, contentHashHex, expiresAt = 0 } = req.body ?? {};
  if (!subject || !STELLAR_ADDR_RE.test(subject)) {
    return res.status(400).json({ error: "invalid subject address" });
  }
  if (
    !credentialType ||
    typeof credentialType !== "string" ||
    credentialType.trim().length === 0 ||
    credentialType.length > 64
  ) {
    return res.status(400).json({ error: "invalid credentialType" });
  }
  if (!contentHashHex || !SHA256_HEX_RE.test(contentHashHex)) {
    return res.status(400).json({ error: "contentHashHex must be 64 hex characters (SHA-256)" });
  }

  const exp = Number(expiresAt);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(exp) || exp < 0 || (exp !== 0 && exp <= nowSec)) {
    return res.status(400).json({ error: "invalid expiresAt timestamp" });
  }

  try {
    const tx = await issueCredentialOnChain(subject, credentialType, contentHashHex, BigInt(exp));
    logEvent("info", "credential_issued", { subject, credentialType, txHash: tx.hash });
    return res.json({ subject, credentialType, txHash: tx.hash });
  } catch (err) {
    logEvent("error", "credential_issue_failed", { subject, message: err.message });
    return res.status(502).json({ error: err.message ?? "issuance failed" });
  }
});
