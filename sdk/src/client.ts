import {
  Account,
  BASE_FEE,
  Contract,
  rpc,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { signAuthorizationEntries } from "./auth-entry";
import { coerceSigner } from "./signer-adapter";
import type { SignerLike } from "./signer";
import type {
  StellarIdentityConfig,
  TransactionResult,
} from "./types";

const POLL_INTERVAL_MS = 1_000;

/**
 * Shared plumbing for all typed contract clients.
 *
 * Read calls use `simulateTransaction` and never touch the network ledger.
 * Write calls build a transaction, ask Soroban RPC to prepare it (which
 * simulates and attaches footprint/resource fees), ask the signer to sign it,
 * then submit and poll until the transaction is confirmed or fails.
 */
export abstract class SorobanContractClient {
  protected readonly server: rpc.Server;
  protected readonly contract: Contract;

  protected constructor(
    protected readonly config: StellarIdentityConfig,
    contractId: string
  ) {
    if (!contractId) {
      throw new Error("contract ID is not configured");
    }
    this.server = new rpc.Server(config.rpcUrl);
    this.contract = new Contract(contractId);
  }

  protected addressArg(value: string): xdr.ScVal {
    return nativeToScVal(value, { type: "address" });
  }

  protected stringArg(value: string): xdr.ScVal {
    return nativeToScVal(value, { type: "string" });
  }

  protected u32Arg(value: number): xdr.ScVal {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`invalid u32 value: ${value}`);
    }
    return nativeToScVal(value, { type: "u32" });
  }

  protected u64Arg(value: bigint | number): xdr.ScVal {
    const asBigInt = typeof value === "bigint" ? value : BigInt(value);
    if (asBigInt < 0n) {
      throw new Error(`invalid u64 value: ${value}`);
    }
    return nativeToScVal(asBigInt, { type: "u64" });
  }

  protected boolArg(value: boolean): xdr.ScVal {
    return nativeToScVal(value, { type: "bool" });
  }

  protected bytesArg(value: Uint8Array): xdr.ScVal {
    return nativeToScVal(value, { type: "bytes" });
  }

  protected async simulate<T>(
    method: string,
    args: xdr.ScVal[] = []
  ): Promise<T> {
    const sourceAccount = this.config.sourceAccount;
    if (!sourceAccount) {
      throw new Error(
        "config.sourceAccount is required for read-only contract calls"
      );
    }

    const account = new Account(sourceAccount, "0");
    const tx = new TransactionBuilder(account, {
      fee: this.config.fee ?? BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(this.config.timeoutSeconds ?? 30)
      .build();

    const simulation = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulation)) {
      throw new Error(`simulation failed: ${simulation.error}`);
    }
    if (rpc.Api.isSimulationRestore(simulation)) {
      throw new Error(
        "simulation requires archived ledger entries to be restored; " +
          "restore the contract state and retry"
      );
    }

    const success =
      simulation as rpc.Api.SimulateTransactionSuccessResponse;
    const retval = success.result?.retval;
    if (!retval) {
      throw new Error("simulation returned no value");
    }
    return scValToNative(retval) as T;
  }

  /** Builds and simulates a call, returning a prepared unsigned transaction. */
  protected async prepareCall(
    method: string,
    args: xdr.ScVal[],
    sourceAccount: string,
    timeoutSeconds = this.config.timeoutSeconds ?? 30
  ): Promise<Transaction> {
    if (!sourceAccount) {
      throw new Error("sourceAccount is required to prepare a transaction");
    }
    const account = await this.server.getAccount(sourceAccount);
    const tx = new TransactionBuilder(account, {
      fee: this.config.fee ?? BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(timeoutSeconds)
      .build();

    return this.server.prepareTransaction(tx);
  }

  /** Adds Soroban auth-entry signatures required by extra signers. */
  protected async signAuthEntries(
    prepared: Transaction,
    authSigners: SignerLike[]
  ): Promise<Transaction> {
    if (authSigners.length === 0) return prepared;
    const latest = await this.server.getLatestLedger();
    return signAuthorizationEntries(prepared, authSigners, {
      networkPassphrase: this.config.networkPassphrase,
      validUntilLedgerSeq: latest.sequence + 100,
    });
  }

  /** Signs a prepared transaction envelope, submits it and polls to confirmation. */
  protected async submitPrepared<T>(
    prepared: Transaction,
    signerLike: SignerLike
  ): Promise<TransactionResult<T>> {
    const signer = coerceSigner(signerLike);
    const publicKey = signer.publicKey();
    if (prepared.source !== publicKey) {
      throw new Error(
        `prepared transaction source ${prepared.source} does not match signer ${publicKey}`
      );
    }
    const timeoutSeconds = this.config.timeoutSeconds ?? 30;
    const signedXdr = await signer.signTransaction(prepared.toXDR(), {
      networkPassphrase: this.config.networkPassphrase,
      address: publicKey,
    });
    const signed = TransactionBuilder.fromXDR(
      signedXdr,
      this.config.networkPassphrase
    );

    const sent = await this.server.sendTransaction(signed);
    if (sent.status !== "PENDING") {
      throw new Error(
        `transaction rejected by RPC: ${JSON.stringify(
          sent.errorResult ?? sent.status
        )}`
      );
    }

    const deadline = Date.now() + timeoutSeconds * 1_000;
    while (Date.now() < deadline) {
      const result = await this.server.getTransaction(sent.hash);
      if (
        result.status === rpc.Api.GetTransactionStatus.SUCCESS
      ) {
        return {
          hash: sent.hash,
          ledger: result.ledger,
          value: result.returnValue
            ? (scValToNative(result.returnValue) as T)
            : undefined,
        };
      }
      if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(
          `transaction ${sent.hash} failed at ledger ${result.ledger}`
        );
      }
      await new Promise((resolve) =>
        setTimeout(resolve, POLL_INTERVAL_MS)
      );
    }

    throw new Error(
      `timed out after ${timeoutSeconds}s waiting for transaction ${sent.hash}`
    );
  }

  protected async submit<T>(
    method: string,
    args: xdr.ScVal[],
    signerLike: SignerLike,
    authSigners: SignerLike[] = []
  ): Promise<TransactionResult<T>> {
    const signer = coerceSigner(signerLike);
    const prepared = await this.prepareCall(method, args, signer.publicKey());
    const authorized = await this.signAuthEntries(prepared, authSigners);
    return this.submitPrepared<T>(authorized, signer);
  }
}
