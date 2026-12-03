/**
 * Oracle & Issuer REST API
 *
 * GET  /health              — liveness check
 * GET  /signals/:address    — compute reputation signals for a Stellar address
 * POST /signals/:address    — compute & submit signals on-chain (API key protected)
 * POST /credentials/issue   — issue a verifiable credential on-chain (API key protected)
 */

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

// Security headers
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  next();
});

// Simple sliding-window in-memory rate limiter per IP
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX ?? 60);
const rateBuckets = new Map();

export function rateLimitMiddleware(req, res, next) {
  if (process.env.NODE_ENV === "test" && req.header("x-test-rate-limit") !== "1") {
    return next();
  }
  const ip = req.ip || "unknown";
  const now = Date.now();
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

function requireApiKey(req, res, next) {
  const expected = process.env.ORACLE_API_KEY;
  if (!expected) {
    return res.status(503).json({ error: "write endpoints not configured" });
  }
  const provided = req.header("x-api-key");
  if (!provided || provided !== expected) {
    return res.status(401).json({ error: "unauthorized" });
  }
  return next();
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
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
    console.error(err);
    return res.status(502).json({ error: "upstream error" });
  }
});

app.post("/signals/:address", requireApiKey, async (req, res) => {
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

    const activeCredentials = Number(req.body?.activeCredentials ?? 0);
    const governanceVotes = Number(req.body?.governanceVotes ?? 0);
    const signals = computeSignals(account, transactions, operations, {
      createdAt,
      activeCredentials,
      governanceVotes,
    });

    const tx = await submitSignalsOnChain(address, signals);
    return res.json({ address, signals, txHash: tx.hash });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: err.message ?? "submission failed" });
  }
});

app.post("/credentials/issue", requireApiKey, async (req, res) => {
  const { subject, credentialType, contentHashHex, expiresAt = 0 } = req.body ?? {};
  if (!subject || !STELLAR_ADDR_RE.test(subject)) {
    return res.status(400).json({ error: "invalid subject address" });
  }
  if (!credentialType || typeof credentialType !== "string" || credentialType.length > 64) {
    return res.status(400).json({ error: "invalid credentialType" });
  }
  if (!contentHashHex || !SHA256_HEX_RE.test(contentHashHex)) {
    return res.status(400).json({ error: "contentHashHex must be 64 hex characters (SHA-256)" });
  }

  try {
    const tx = await issueCredentialOnChain(subject, credentialType, contentHashHex, expiresAt);
    return res.json({ subject, credentialType, txHash: tx.hash });
  } catch (err) {
    console.error(err);
    return res.status(502).json({ error: err.message ?? "issuance failed" });
  }
});
