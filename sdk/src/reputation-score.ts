import { SorobanContractClient } from "./client";
import { toSignals } from "./convert";
import type { SignerLike } from "./signer";
import type {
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

  /** Contract ABI version (2 = signal-age expiry). */
  async version(): Promise<number> {
    return this.simulate<number>("version", []);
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
