/**
 * Soroban TTL keeper.
 *
 * Every contract in this protocol bumps its own keys only when remaining TTL
 * falls below a low threshold, so replaying a view method is not a reliable
 * way to keep entries alive. The keeper instead simulates each indexed read to
 * discover its ledger footprint, then submits a direct `extendFootprintTtl`
 * transaction for those keys through the SDK `extendTtl` methods. That
 * extends contract instance/code, persistent state and cross-contract reads
 * regardless of the contract's own threshold.
 *
 * A simulation alone is not enough: Soroban RPC simulation does not commit
 * state. Each probe submits a signed transaction and returns its hash.
 *
 * The index exists because there is no on-chain enumeration of credential keys
 * or subject records. Operators derive it from the backend database or from
 * contract events (`issued`, `revoked`, `minted`, `update`, `addoracle`) and
 * keep it current.
 *
 * A correctness-first keeper touches every indexed key on every run: extension
 * is idempotent, and "extend everything" is cheaper to reason about than a
 * selective policy that depends on read TTLs. Each probe costs one transaction
 * fee, so the keeper account must hold XLM.
 *
 * See docs/ttl-keeper.md for the operational procedure.
 */

import { StrKey } from "@stellar/stellar-sdk";

/**
 * Validate and normalise a keeper index.
 *
 * Shape:
 *   {
 *     "subjects": ["G..."],
 *     "credentials": [{ "subject": "G...", "type": "kyc" }]
 *   }
 *
 * Duplicates are removed so repeated entries do not multiply RPC traffic.
 */
export function parseIndex(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("TTL keeper index must be a JSON object");
  }
  if (raw.subjects !== undefined && !Array.isArray(raw.subjects)) {
    throw new Error("index.subjects must be an array");
  }
  if (raw.credentials !== undefined && !Array.isArray(raw.credentials)) {
    throw new Error("index.credentials must be an array");
  }

  const subjects = [];
  for (const subject of raw.subjects ?? []) {
    subjects.push(assertAddress(subject, "index.subjects[]"));
  }

  const credentials = [];
  for (const [i, entry] of (raw.credentials ?? []).entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`index.credentials[${i}] must be an object`);
    }
    const subject = assertAddress(entry.subject, `index.credentials[${i}].subject`);
    if (typeof entry.type !== "string" || entry.type.length === 0) {
      throw new Error(`index.credentials[${i}].type must be a non-empty string`);
    }
    credentials.push({ subject, credentialType: entry.type });
  }

  return {
    subjects: unique(subjects),
    credentials: uniqueBy(credentials, (c) => `${c.subject}:${c.credentialType}`),
  };
}

function assertAddress(value, field) {
  if (typeof value !== "string" || !StrKey.isValidEd25519PublicKey(value)) {
    throw new Error(`${field} must be a valid Stellar account address`);
  }
  return value;
}

function unique(values) {
  return [...new Set(values)];
}

function uniqueBy(values, keyOf) {
  const seen = new Set();
  return values.filter((value) => {
    const key = keyOf(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const DEFAULT_TTL_EXTEND_TO = 100_000;

function buildProbes(index, clients, signer, extendTo) {
  const probes = [];

  for (const subject of index.subjects) {
    if (clients.reputation) {
      probes.push({
        contract: "reputationScore",
        probe: "score",
        subject,
        run: () => clients.reputation.extendTtl(signer, subject, extendTo),
      });
    }
    if (clients.credentials) {
      probes.push({
        contract: "credentialRegistry",
        probe: "credentialCount",
        subject,
        run: () =>
          clients.credentials.extendTtl(signer, subject, undefined, extendTo),
      });
    }
    if (clients.token) {
      probes.push({
        contract: "soulboundToken",
        probe: "has",
        subject,
        run: () => clients.token.extendTtl(signer, subject, extendTo),
      });
    }
    if (clients.aggregator) {
      probes.push({
        contract: "identityAggregator",
        probe: "hasToken",
        subject,
        run: () => clients.aggregator.extendTtl(signer, subject, extendTo),
      });
    }
  }

  for (const { subject, credentialType } of index.credentials) {
    if (!clients.credentials) break;
    probes.push({
      contract: "credentialRegistry",
      probe: `get:${credentialType}`,
      subject,
      credentialType,
      run: () =>
        clients.credentials.extendTtl(
          signer,
          subject,
          credentialType,
          extendTo
        ),
    });
  }

  return probes;
}

/**
 * Touch every indexed entry once.
 *
 * `clients` holds optional typed clients (`reputation`, `credentials`, `token`,
 * `aggregator`); a missing client skips its probes. Failures are collected
 * rather than thrown so one archived or unreachable entry does not stop the
 * run — the caller decides whether to alert.
 */
export async function runKeeper({
  index,
  clients = {},
  signer,
  extendTo = DEFAULT_TTL_EXTEND_TO,
  log = () => {},
}) {
  const configured = ["reputation", "credentials", "token", "aggregator"].some(
    (name) => clients[name]
  );
  if (!configured) {
    throw new Error("no contract clients configured for the TTL keeper");
  }
  // Every probe sends a transaction, so a signer is mandatory. Without one the
  // keeper would silently do nothing (the old simulation-only bug).
  if (!signer || typeof signer.publicKey !== "function") {
    throw new Error("a signer is required to submit TTL extension transactions");
  }
  if (!Number.isInteger(extendTo) || extendTo <= 0) {
    throw new Error("extendTo must be a positive integer");
  }

  const probes = buildProbes(index, clients, signer, extendTo);
  if (probes.length === 0) {
    throw new Error("TTL keeper index contains no subjects or credentials");
  }

  // Probes run sequentially because every transaction is sourced from the
  // same keeper account. Concurrent probes would fetch the same sequence
  // number and all but one would fail with tx_bad_seq or be dropped.
  const results = [];
  for (const probe of probes) {
    const base = {
      contract: probe.contract,
      probe: probe.probe,
      subject: probe.subject,
    };
    try {
      const result = await probe.run();
      results.push({ ...base, ok: true, transactionHash: result?.hash ?? null });
    } catch (error) {
      results.push({
        ...base,
        ok: false,
        error: error?.message ?? String(error),
      });
    }
  }

  const failures = results.filter((result) => !result.ok);
  log(
    `ttl-keeper: touched ${results.length} entries, ${failures.length} failed`
  );
  for (const result of results) {
    if (result.ok) {
      log(
        `ttl-keeper: OK ${result.contract}.${result.probe} ${result.subject} tx=${result.transactionHash}`
      );
    } else {
      log(
        `ttl-keeper: FAILED ${result.contract}.${result.probe} ${result.subject}: ${result.error}`
      );
    }
  }

  return { checked: results.length, results, failures };
}
