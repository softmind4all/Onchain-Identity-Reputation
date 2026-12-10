import { Address, nativeToScVal } from "@stellar/stellar-sdk";
import { SorobanClientBase, type TransactionSigner } from "./client-base";
import type { Signals, StellarIdentityConfig } from "./types";

/**
 * Client for the reputation-score Soroban contract.
 */
export class ReputationScoreClient extends SorobanClientBase {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.reputationScore);
  }

  /**
   * Returns the reputation score [0, 1000] for `subject`.
   */
  async score(subject: string): Promise<number> {
    return this.simulateRead<number>(
      "score",
      [new Address(subject).toScVal()],
      subject
    );
  }

  /**
   * Returns the raw signal breakdown for `subject`.
   */
  async signals(subject: string): Promise<Signals> {
    const raw = await this.simulateRead<{
      tx_volume: number;
      credential_count: number;
      governance_votes: number;
      account_age_days: number;
      defi_interactions: number;
      updated_at: bigint | number;
    }>("signals", [new Address(subject).toScVal()], subject);

    return {
      txVolume: Number(raw.tx_volume),
      credentialCount: Number(raw.credential_count),
      governanceVotes: Number(raw.governance_votes),
      accountAgeDays: Number(raw.account_age_days),
      defiInteractions: Number(raw.defi_interactions),
      updatedAt: BigInt(raw.updated_at),
    };
  }

  /**
   * Submit signal data. Requires whitelisted oracle signer.
   */
  async submitSignals(
    signer: TransactionSigner,
    subject: string,
    signals: Omit<Signals, "updatedAt">
  ): Promise<string> {
    const oraclePub =
      "publicKey" in signer && typeof signer.publicKey === "string"
        ? signer.publicKey
        : (signer as { publicKey(): string }).publicKey();

    return this.submitWrite(signer, "submit_signals", [
      new Address(oraclePub).toScVal(),
      new Address(subject).toScVal(),
      nativeToScVal(signals.txVolume, { type: "u32" }),
      nativeToScVal(signals.credentialCount, { type: "u32" }),
      nativeToScVal(signals.governanceVotes, { type: "u32" }),
      nativeToScVal(signals.accountAgeDays, { type: "u32" }),
      nativeToScVal(signals.defiInteractions, { type: "u32" }),
    ]);
  }

  /**
   * Check whether a subject's reputation score is currently disputed/frozen.
   */
  async isDisputed(subject: string): Promise<boolean> {
    return this.simulateRead<boolean>(
      "is_disputed",
      [new Address(subject).toScVal()],
      subject
    );
  }

  /**
   * Freeze a subject's score for dispute review. Callable by subject or admin.
   */
  async disputeScore(signer: TransactionSigner, subject: string): Promise<string> {
    const callerPub =
      "publicKey" in signer && typeof signer.publicKey === "string"
        ? signer.publicKey
        : (signer as { publicKey(): string }).publicKey();

    return this.submitWrite(signer, "dispute_score", [
      new Address(callerPub).toScVal(),
      new Address(subject).toScVal(),
    ]);
  }

  /**
   * Return the minimum oracle quorum required to finalize scores.
   */
  async minQuorum(): Promise<number> {
    return this.simulateRead<number>("min_quorum", []);
  }

  /**
   * Extend persistent TTL for a subject's signals entry.
   */
  async extendSignalsTtl(signer: TransactionSigner, subject: string): Promise<string> {
    return this.submitWrite(signer, "extend_signals_ttl", [
      new Address(subject).toScVal(),
    ]);
  }
}
