import { rpc } from "@stellar/stellar-sdk";
import type {
  StellarIdentityConfig,
  TransactionStatusResult,
} from "./types";

/**
 * Read the current status of a submitted transaction by hash.
 * Read-only: uses Soroban RPC `getTransaction`.
 */
export async function getTransactionStatus(
  config: Pick<StellarIdentityConfig, "rpcUrl">,
  hash: string
): Promise<TransactionStatusResult> {
  if (!/^[0-9a-f]{64}$/i.test(hash)) {
    throw new Error("transaction hash must be 64 hex characters");
  }
  const server = new rpc.Server(config.rpcUrl);
  const result = await server.getTransaction(hash);
  if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) {
    return {
      hash,
      status: "SUCCESS",
      ledger: result.ledger,
      ledgerClosedAt: (result as { ledgerClosedAt?: string }).ledgerClosedAt,
    };
  }
  if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
    return {
      hash,
      status: "FAILED",
      ledger: result.ledger,
      ledgerClosedAt: (result as { ledgerClosedAt?: string }).ledgerClosedAt,
    };
  }
  return { hash, status: "NOT_FOUND" };
}
