import { SorobanContractClient } from "./client";
import { toDispute, toOracleProvenance, toSignals } from "./convert";
import type { SignerLike } from "./signer";
import type {
  Dispute,
  OracleProvenance,
  SignalInput,
  Signals,
  StellarIdentityConfig,
  TransactionResult,
} from "./types";

/**
 * Client for the reputation-score Soroban contract.
 *
 * ## Usage
 * ```ts
 * const client = new ReputationScoreClient(config);
 * const score = await client.score("G...");
 * ```
 */
export class ReputationScoreClient extends SorobanContractClient {
  constructor(config: StellarIdentityConfig) {
    super(config, config.contracts.reputationScore);
  }

  async initialize(
    signer: SignerLike,
    admin: string
  ): Promise<TransactionResult> {
    return this.submit("initialize", [this.addressArg(admin)], signer);
  }

  async addOracle(
    signer: SignerLike,
    oracle: string
  ): Promise<TransactionResult> {
    return this.submit("add_oracle", [this.addressArg(oracle)], signer);
  }

  async removeOracle(
    signer: SignerLike,
    oracle: string
  ): Promise<TransactionResult> {
    return this.submit("remove_oracle", [this.addressArg(oracle)], signer);
  }

  async isOracle(oracle: string): Promise<boolean> {
    return this.simulate<boolean>("is_oracle", [this.addressArg(oracle)]);
  }

  /** Returns the registered oracle set. */
  async oracles(): Promise<string[]> {
    return this.simulate<string[]>("oracles", []);
  }

  /** Returns the configured minimum oracle submission count. */
  async minOracles(): Promise<number> {
    return this.simulate<number>("min_oracles", []);
  }

  /** Contract ABI version (3 = signal ageing, provenance and disputes). */
  async version(): Promise<number> {
    return this.simulate<number>("version", []);
  }

  /**
   * Attach an operator name and record URL to an authorized oracle. This is an
   * admin attestation, not proof of independent ownership. Requires the admin
   * signer.
   */
  async setOracleProvenance(
    signer: SignerLike,
    oracle: string,
    name: string,
    url: string
  ): Promise<TransactionResult> {
    return this.submit(
      "set_oracle_provenance",
      [this.addressArg(oracle), this.stringArg(name), this.stringArg(url)],
      signer
    );
  }

  /** Returns the recorded provenance for an oracle, or null if none. */
  async oracleProvenance(oracle: string): Promise<OracleProvenance | null> {
    const raw = await this.simulate<unknown>("oracle_provenance", [
      this.addressArg(oracle),
    ]);
    return raw == null ? null : toOracleProvenance(raw);
  }

  /**
   * Set how long after a submission a challenge may be filed. `0` disables
   * challenges. Requires the admin signer.
   */
  async setDisputeWindow(
    signer: SignerLike,
    disputeWindow: bigint | number
  ): Promise<TransactionResult> {
    return this.submit(
      "set_dispute_window",
      [this.u64Arg(disputeWindow)],
      signer
    );
  }

  /** Configured challenge window in seconds. */
  async disputeWindow(): Promise<bigint> {
    return this.simulate<bigint>("dispute_window", []);
  }

  /**
   * Freeze a subject's score pending review. The challenger must sign. Fails if
   * the newest submission is outside `dispute_window`, a dispute is already
   * open, or there is no submission to dispute.
   */
  async challenge(
    signer: SignerLike,
    challenger: string,
    subject: string
  ): Promise<TransactionResult> {
    return this.submit(
      "challenge",
      [this.addressArg(challenger), this.addressArg(subject)],
      signer
    );
  }

  /**
   * Resolve an open dispute. `clearSignals` deletes every stored submission so
   * the score restarts from zero. Requires the admin signer.
   */
  async resolveDispute(
    signer: SignerLike,
    subject: string,
    clearSignals = false
  ): Promise<TransactionResult> {
    return this.submit(
      "resolve_dispute",
      [this.addressArg(subject), this.boolArg(clearSignals)],
      signer
    );
  }

  /** True while the subject's score is frozen by an open dispute. */
  async isDisputed(subject: string): Promise<boolean> {
    return this.simulate<boolean>("is_disputed", [this.addressArg(subject)]);
  }

  /** Returns the open dispute for a subject, or null if none. */
  async dispute(subject: string): Promise<Dispute | null> {
    const raw = await this.simulate<unknown>("dispute", [
      this.addressArg(subject),
    ]);
    return raw == null ? null : toDispute(raw);
  }

  /**
   * Maximum age, in seconds, of an oracle submission that still counts.
   * `0n` means submissions never expire.
   */
  async maxSignalAge(): Promise<bigint> {
    return this.simulate<bigint>("max_signal_age", []);
  }

  /**
   * Set the submission max age. `0` disables expiry (not recommended: a score
   * then never goes stale). Requires the admin signer.
   */
  async setMaxSignalAge(
    signer: SignerLike,
    maxSignalAge: bigint | number
  ): Promise<TransactionResult> {
    return this.submit(
      "set_max_signal_age",
      [this.u64Arg(maxSignalAge)],
      signer
    );
  }

  /** Set the quorum size. Requires the admin signer. */
  async setMinOracles(
    signer: SignerLike,
    minOracles: number
  ): Promise<TransactionResult> {
    return this.submit(
      "set_min_oracles",
      [this.u32Arg(minOracles)],
      signer
    );
  }

  /** Number of oracle submissions represented by the current aggregate. */
  async submissionCount(subject: string): Promise<number> {
    return this.simulate<number>("submission_count", [
      this.addressArg(subject),
    ]);
  }

  /**
   * Extend the stored TTL of a subject's reputation entry with a real
   * transaction.
   *
   * `score()` is a read and only simulates, so it never changes ledger state.
   * A keeper must submit a transaction that executes the contract call, which
   * is what this method does. Requires a funded signer; the return value is
   * discarded but the TTL extension is committed.
   */
  async extendTtl(
    signer: SignerLike,
    subject: string
  ): Promise<TransactionResult> {
    return this.submit("score", [this.addressArg(subject)], signer);
  }

  /** Returns the reputation score [0, 1000] for `subject`. */
  async score(subject: string): Promise<number> {
    return this.simulate<number>("score", [this.addressArg(subject)]);
  }

  /** Returns the raw signal breakdown for `subject`. */
  async signals(subject: string): Promise<Signals> {
    return toSignals(
      await this.simulate<unknown>("signals", [this.addressArg(subject)])
    );
  }

  /** Submit signal data. Requires the oracle signer. */
  async submitSignals(
    signer: SignerLike,
    oracle: string,
    subject: string,
    signals: SignalInput
  ): Promise<TransactionResult> {
    return this.submit(
      "submit_signals",
      [
        this.addressArg(oracle),
        this.addressArg(subject),
        this.u32Arg(signals.txVolume),
        this.u32Arg(signals.credentialCount),
        this.u32Arg(signals.governanceVotes),
        this.u32Arg(signals.accountAgeDays),
        this.u32Arg(signals.defiInteractions),
      ],
      signer
    );
  }
}
