/**
 * Versioned read-only protocol API.
 *
 * These endpoints expose on-chain identity, credential, reputation, dispute
 * and oracle state to independent integrators. They never write: all calls are
 * Soroban simulations through the SDK. Legacy routes in `app.js` are unchanged.
 *
 * Error contract (stable for integrators):
 *   400 INVALID_ADDRESS          malformed Stellar account address
 *   404 NOT_FOUND                no record for a subject that was queried
 *   502 UPSTREAM_ERROR           RPC, Horizon or contract read failed
 *   503 CONTRACT_NOT_CONFIGURED  endpoint needs a contract ID this deployment lacks
 *   503 RESTORE_REQUIRED         Soroban archived the entry; run the TTL keeper
 *
 * Every response includes the contract/source that produced it so callers can
 * distinguish protocol state from derived explanations.
 */

import express from "express";
import { StrKey } from "@stellar/stellar-sdk";

/** Score weights compiled into reputation-score ABI v3 (`compute`). */
export const SCORE_WEIGHTS = Object.freeze({
  txVolume: 250,
  credentialCount: 300,
  governanceVotes: 150,
  accountAgeDays: 150,
  defiInteractions: 150,
});

export const SCORE_VERSION = 3;

export class ContractNotConfiguredError extends Error {
  constructor(contract) {
    super(`${contract} contract is not configured`);
    this.contract = contract;
    this.code = "CONTRACT_NOT_CONFIGURED";
  }
}

/**
 * Explain an on-chain score from its signal vector.
 *
 * The contract computes `floor(sum(signal * weight) / 100)` and clamps at
 * 1000. Individual `points` below are informational and can differ from the
 * total by up to 4 due to the single integer division, so `total` is always
 * reported from the contract rather than recomputed here.
 */
export function explainScore(signals, score) {
  const factors = Object.entries(SCORE_WEIGHTS).map(([key, weight]) => {
    const value = Number(signals?.[key] ?? 0);
    return {
      signal: key,
      value,
      weight,
      weighted: value * weight,
    };
  });
  const weightedSum = factors.reduce((sum, factor) => sum + factor.weighted, 0);
  const computed = Math.min(1000, Math.floor(weightedSum / 100));
  return {
    score,
    scoreVersion: SCORE_VERSION,
    computedFromSignals: computed,
    weightedSum,
    factors,
    notes: [
      "signals are 0-100; each weight is the maximum points that signal can contribute",
      "total = min(1000, floor(sum(signal * weight) / 100))",
      "a disputed subject scores 0 until the dispute is resolved",
      "if bound to a credential registry, the credential signal is capped at 100*active/(active+20) by on-chain credential state, so revocation, expiry or issuer suspension lowers the score immediately",
      "score is behavioural evidence, not a guarantee of trustworthiness or creditworthiness",
    ],
  };
}

function isAddress(value) {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}

function mapError(error) {
  if (error instanceof ContractNotConfiguredError) {
    return { status: 503, body: { error: error.message, code: error.code } };
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/restored; restore the contract state/i.test(message)) {
    return {
      status: 503,
      body: { error: message, code: "RESTORE_REQUIRED" },
    };
  }
  if (/not found/i.test(message)) {
    return { status: 404, body: { error: message, code: "NOT_FOUND" } };
  }
  if (/not configured/i.test(message)) {
    return {
      status: 503,
      body: { error: message, code: "CONTRACT_NOT_CONFIGURED" },
    };
  }
  return { status: 502, body: { error: message, code: "UPSTREAM_ERROR" } };
}

/**
 * `read` is an adapter (see `protocol-reader.js`); injecting it keeps the API
 * testable without a network. Optional `now` returns unix seconds so expiry
 * checks are deterministic in tests.
 */
export function createProtocolRouter({
  read,
  now = () => Math.floor(Date.now() / 1000),
  metrics,
} = {}) {
  if (!read) throw new Error("protocol router requires a read adapter");

  const router = express.Router();

  function record(req, res, next) {
    res.on("finish", () => {
      metrics?.inc("protocol_reads_total", {
        route: req.route?.path ?? req.path,
        result: res.statusCode < 400 ? "ok" : "error",
      });
    });
    next();
  }

  router.use(record);

  function addressParam(req, res) {
    const { address } = req.params;
    if (!isAddress(address)) {
      res.status(400).json({
        error: "invalid Stellar address",
        code: "INVALID_ADDRESS",
      });
      return null;
    }
    return address;
  }

  async function handle(res, fn) {
    try {
      return res.json(await fn());
    } catch (error) {
      const mapped = mapError(error);
      if (mapped.status >= 500) console.error(error);
      return res.status(mapped.status).json(mapped.body);
    }
  }

  router.get("/contracts", async (_req, res) =>
    handle(res, async () => ({ ...read.metadata() }))
  );

  router.get("/identity/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => ({
      address,
      profile: await read.identityProfile(address),
      source: "identity-aggregator",
    }));
  });

  router.get("/credentials/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => {
      const [activeCount, types] = await Promise.all([
        read.credentialCount(address),
        typeof read.credentialTypes === "function"
          ? read.credentialTypes(address)
          : Promise.resolve(null),
      ]);
      return {
        address,
        activeCount,
        // null means the deployed ABI has no enumeration getter.
        types,
        source: "credential-registry",
      };
    });
  });

  router.get("/credentials/:address/:credentialType", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    const credentialType = req.params.credentialType;
    if (!credentialType || credentialType.length > 64) {
      return res.status(400).json({
        error: "invalid credential type",
        code: "INVALID_CREDENTIAL_TYPE",
      });
    }
    return handle(res, async () => {
      const result = await read.credential(address, credentialType);
      if (!result) {
        return {
          address,
          credentialType,
          status: "absent",
          credential: null,
          checkedAt: now(),
          source: "credential-registry",
        };
      }
      const expired = result.expiresAt !== 0 && result.expiresAt <= now();
      // `issuerSuspended === true` makes the contract's `verify` return false.
      // `null` means the deployed bytecode cannot answer; say so instead of
      // claiming the credential is valid.
      const suspended = result.issuerSuspended === true;
      const status = suspended
        ? "issuer_suspended"
        : expired
          ? "expired"
          : "valid";
      return {
        address,
        credentialType,
        status,
        credential: result,
        checkedAt: now(),
        source: "credential-registry",
      };
    });
  });

  router.get("/issuers/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => ({
      address,
      authorized: await read.isIssuer(address),
      source: "credential-registry",
    }));
  });

  router.get("/disputes/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => {
      const dispute = await read.dispute(address);
      // `undefined` means the deployed bytecode has no dispute method. Report
      // that as unavailable, never as `disputed: false`. `null` is a real
      // answer: no dispute is open.
      const available = dispute !== undefined;
      return {
        address,
        disputeStatus: available
          ? dispute === null
            ? "clear"
            : "open"
          : "unavailable",
        disputed: available ? dispute !== null : null,
        dispute: dispute ?? null,
        source: "reputation-score",
      };
    });
  });

  router.get("/reputation/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => {
      const snapshot = await read.reputation(address);
      return {
        address,
        score: snapshot.score,
        disputed: snapshot.disputed,
        disputeStatus:
          snapshot.disputed === null
            ? "unavailable"
            : snapshot.disputed
              ? "open"
              : "clear",
        dispute: snapshot.dispute,
        signals: snapshot.signals,
        oracleCount: snapshot.oracleCount,
        minOracles: snapshot.minOracles,
        maxSignalAgeSeconds: snapshot.maxSignalAge,
        weights: snapshot.weights ?? null,
        credentialRegistry: snapshot.credentialRegistry ?? null,
        scoreHistory: snapshot.scoreHistory ?? null,
        corrections: snapshot.corrections ?? null,
        explanation: explainScore(snapshot.signals, snapshot.score),
        source: "reputation-score",
      };
    });
  });

  router.get("/reputation/:address/history", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => {
      const [scoreHistory, corrections] = await Promise.all([
        typeof read.scoreHistory === "function"
          ? read.scoreHistory(address)
          : Promise.resolve(null),
        typeof read.corrections === "function"
          ? read.corrections(address)
          : Promise.resolve(null),
      ]);
      return {
        address,
        scoreHistory,
        corrections,
        source: "reputation-score",
      };
    });
  });

  router.get("/history/:address", async (req, res) => {
    const address = addressParam(req, res);
    if (!address) return;
    return handle(res, async () => {
      if (typeof read.history !== "function") {
        throw new Error("address history adapter is unavailable");
      }
      const events = await read.history(address);
      return {
        address,
        events,
        note: "Recent contract events only; Soroban RPC prunes events after roughly 7 days on public Testnet.",
        source: "contract-events",
      };
    });
  });

  router.get("/oracles", async (req, res) => {
    const limit = Number(req.query.limit ?? 100);
    const offset = Number(req.query.offset ?? 0);
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 500 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      return res.status(400).json({
        error: "limit must be 1-500 and offset a non-negative integer",
        code: "INVALID_PAGINATION",
      });
    }
    return handle(res, async () => {
      const registry = await read.oracles();
      return {
        total: registry.oracles.length,
        limit,
        offset,
        oracles: registry.oracles.slice(offset, offset + limit),
        minOracles: registry.minOracles,
        contractVersion: registry.version,
        source: "reputation-score",
      };
    });
  });

  return router;
}
