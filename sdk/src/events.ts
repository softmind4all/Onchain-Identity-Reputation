/**
 * Credential discovery from on-chain contract events.
 *
 * The deployed credential registry stores a subject's credential types in a
 * `SubjectTypes` entry with no public getter, so a client cannot enumerate
 * them by state read alone. The contract does emit an event on every `issue`
 * and `revoke`, so the types can be recovered by scanning recent events.
 *
 * Limits, stated honestly:
 * - Soroban RPC keeps a bounded rolling window of recent events. On the public
 *   SDF Testnet RPC we observed `getEvents` return no results when `startLedger`
 *   was more than about 10,000 ledgers behind latest (2026-12-14), even though
 *   `getHealth` advertises a larger ledger retention window. The default
 *   lookback is therefore 10,000 ledgers; credentials issued earlier are not
 *   discoverable through this helper.
 * - The result is a candidate list. Every candidate must still be confirmed
 *   with `has` or `get`, which reads current state.
 */
import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { StellarIdentityConfig } from "./types";

export interface DiscoveredCredentialType {
  credentialType: string;
  /** Ledger of the most recent event that mentions this type. */
  lastLedger: number;
  /** "issued" when the latest event was an issue, "revoked" when revoked. */
  lastEvent: "issued" | "revoked";
  issuer?: string;
}

export interface DiscoverOptions {
  /** How many ledgers back to scan. Defaults to 10_000 (see module note). */
  lookbackLedgers?: number;
  /** Safety cap on pages fetched. */
  maxPages?: number;
  server?: rpc.Server;
}

const DEFAULT_EVENT_LOOKBACK_LEDGERS = 10_000;
const MAX_EVENT_LOOKBACK_LEDGERS = 100_000;

function topicSymbol(topic: xdr.ScVal[]): string {
  try {
    return String(scValToNative(topic[0]));
  } catch {
    return "";
  }
}

/**
 * Return the credential types that recent events mention for `subject`,
 * de-duplicated and ordered by most recent event first.
 *
 * Read-only: this sends `getEvents` calls and never signs a transaction.
 */
export async function discoverCredentialTypes(
  config: StellarIdentityConfig,
  subject: string,
  options: DiscoverOptions = {}
): Promise<DiscoveredCredentialType[]> {
  const contractId = config.contracts.credentialRegistry;
  if (!contractId) throw new Error("credential registry contract is not configured");

  const server = options.server ?? new rpc.Server(config.rpcUrl);
  const lookback = Math.min(
    options.lookbackLedgers ?? DEFAULT_EVENT_LOOKBACK_LEDGERS,
    MAX_EVENT_LOOKBACK_LEDGERS
  );
  const maxPages = options.maxPages ?? 10;

  const latest = await server.getLatestLedger();
  const startLedger = Math.max(1, latest.sequence - lookback);

  const seen = new Map<string, DiscoveredCredentialType>();
  let cursor: string | undefined;
  let pages = 0;

  while (pages < maxPages) {
    const filters: rpc.Api.EventFilter[] = [
      { type: "contract", contractIds: [contractId] },
    ];
    // The RPC request type allows either a cursor or a start ledger, not both.
    const page = cursor
      ? await server.getEvents({ cursor, filters, limit: 200 })
      : await server.getEvents({ startLedger, filters, limit: 200 });
    pages += 1;

    for (const event of page.events) {
      const name = topicSymbol(event.topic);
      if (name !== "issue" && name !== "revoke") continue;

      let value: unknown;
      try {
        value = scValToNative(event.value);
      } catch {
        continue;
      }
      if (!Array.isArray(value) || value.length < 2) continue;

      const eventSubject = String(value[0]);
      if (eventSubject !== subject) continue;
      const credentialType = String(value[1]);
      if (!credentialType) continue;

      const kind = name === "issue" ? "issued" : "revoked";
      const existing = seen.get(credentialType);
      if (existing && existing.lastLedger >= event.ledger) continue;

      seen.set(credentialType, {
        credentialType,
        lastLedger: event.ledger,
        lastEvent: kind,
        issuer: value.length > 2 ? String(value[2]) : undefined,
      });
    }

    if (!page.cursor || page.events.length === 0) break;
    cursor = page.cursor;
  }

  return [...seen.values()].sort((a, b) => b.lastLedger - a.lastLedger);
}

export type HistoryContract =
  | "soulboundToken"
  | "credentialRegistry"
  | "reputationScore";

export interface IdentityHistoryEvent {
  contract: HistoryContract;
  contractId: string;
  kind: string;
  ledger: number;
  ledgerClosedAt?: string;
  txHash?: string;
  /** Decoded event payload (scValToNative). */
  value: unknown;
}

export interface AddressHistoryOptions extends DiscoverOptions {
  /** Include credential-registry events (default true). */
  includeCredentials?: boolean;
  /** Include reputation-score events (default true). */
  includeReputation?: boolean;
}

/**
 * Scan recent contract events for a subject or actor address across the
 * soulbound, credential-registry and reputation-score contracts.
 *
 * The same RPC rolling-window caveat as `discoverCredentialTypes` applies
 * (observed ~10,000 ledgers on public SDF Testnet, 2026-12-14), so this is a
 * recent-activity feed, not a complete lifetime ledger. Results are ordered
 * newest first.
 */
export async function getAddressHistory(
  config: StellarIdentityConfig,
  address: string,
  options: AddressHistoryOptions = {}
): Promise<IdentityHistoryEvent[]> {
  const configured: Array<{ key: HistoryContract; id: string | undefined }> = [
    { key: "soulboundToken", id: config.contracts.soulboundToken },
    { key: "credentialRegistry", id: config.contracts.credentialRegistry },
    { key: "reputationScore", id: config.contracts.reputationScore },
  ];
  const contracts: Array<{ key: HistoryContract; id: string }> = [];
  for (const entry of configured) {
    if (entry.id) contracts.push({ key: entry.key, id: entry.id });
  }
  const included = contracts.filter((entry) => {
    if (entry.key === "credentialRegistry" && options.includeCredentials === false) {
      return false;
    }
    if (entry.key === "reputationScore" && options.includeReputation === false) {
      return false;
    }
    return true;
  });
  if (included.length === 0) {
    throw new Error("no contracts are configured for history");
  }
  const byId = new Map(included.map((entry) => [entry.id, entry.key]));

  const server = options.server ?? new rpc.Server(config.rpcUrl);
  const lookback = Math.min(
    options.lookbackLedgers ?? DEFAULT_EVENT_LOOKBACK_LEDGERS,
    MAX_EVENT_LOOKBACK_LEDGERS
  );
  const maxPages = options.maxPages ?? 10;
  const latest = await server.getLatestLedger();
  const startLedger = Math.max(1, latest.sequence - lookback);

  const results: IdentityHistoryEvent[] = [];
  let cursor: string | undefined;
  let pages = 0;
  while (pages < maxPages) {
    const filters: rpc.Api.EventFilter[] = [
      { type: "contract", contractIds: [...byId.keys()] },
    ];
    const page = cursor
      ? await server.getEvents({ cursor, filters, limit: 200 })
      : await server.getEvents({ startLedger, filters, limit: 200 });
    pages += 1;
    for (const event of page.events) {
      const raw = event as unknown as {
        inSuccessfulContractCall?: boolean;
        ledgerClosedAt?: string;
        txHash?: string;
      };
      if (raw.inSuccessfulContractCall === false) continue;
      const kind = topicSymbol(event.topic);
      if (!kind) continue;
      let value: unknown;
      try {
        value = scValToNative(event.value);
      } catch {
        continue;
      }
      const values = Array.isArray(value) ? value : [value];
      if (!values.some((item) => item === address)) continue;
      const rawContractId = event.contractId as unknown;
      const contractId =
        typeof rawContractId === "string"
          ? rawContractId
          : (rawContractId as { contractId?: () => string } | undefined)?.contractId?.();
      if (!contractId) continue;
      const contract = byId.get(contractId);
      if (!contract) continue;
      results.push({
        contract,
        contractId,
        kind,
        ledger: event.ledger,
        ledgerClosedAt: raw.ledgerClosedAt,
        txHash: raw.txHash,
        value,
      });
    }
    if (!page.cursor || page.events.length === 0) break;
    cursor = page.cursor;
  }
  return results.sort((a, b) => b.ledger - a.ledger);
}
