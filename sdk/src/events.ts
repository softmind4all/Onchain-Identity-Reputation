/**
 * Credential discovery from on-chain contract events.
 *
 * The deployed credential registry stores a subject's credential types in a
 * `SubjectTypes` entry with no public getter, so a client cannot enumerate
 * them by state read alone. The contract does emit an event on every `issue`
 * and `revoke`, so the types can be recovered by scanning recent events.
 *
 * Limits, stated honestly:
 * - Soroban RPC keeps a bounded ledger window (about 7 days on public
 *   Testnet). Credentials issued before that window are not discoverable.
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
  /** How many ledgers back to scan. Defaults to 100_000 (about 7 days). */
  lookbackLedgers?: number;
  /** Safety cap on pages fetched. */
  maxPages?: number;
  server?: rpc.Server;
}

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
  const lookback = options.lookbackLedgers ?? 100_000;
  const maxPages = options.maxPages ?? 10;

  const latest = await server.getLatestLedger();
  const startLedger = Math.max(latest.sequence - lookback, latest.sequence - 100_000);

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
