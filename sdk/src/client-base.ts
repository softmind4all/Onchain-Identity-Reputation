import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  SorobanRpc,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { StellarIdentityConfig } from "./types";

export type TransactionSigner =
  | Keypair
  | {
      publicKey: string;
      signTransaction: (xdrString: string) => Promise<string>;
    };

const DUMMY_READ_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const MAX_POLL_ATTEMPTS = 20;
const POLL_INTERVAL_MS = 1500;

export class SorobanClientBase {
  protected server: SorobanRpc.Server;

  constructor(
    protected config: StellarIdentityConfig,
    protected contractId: string
  ) {
    this.server = new SorobanRpc.Server(config.rpcUrl);
  }

  protected requireContractId(): Contract {
    if (!this.contractId) {
      throw new Error("Contract ID is not configured");
    }
    return new Contract(this.contractId);
  }

  protected async withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : "";
        // Do not retry deterministic contract/simulation errors
        if (
          msg.startsWith("Simulation error") ||
          msg.startsWith("No simulation result") ||
          msg.startsWith("Transaction ")
        ) {
          throw err;
        }
        if (i < attempts - 1) {
          await new Promise((r) => setTimeout(r, 200 * 2 ** i));
        }
      }
    }
    throw lastErr;
  }

  /**
   * Simulate a read-only contract call and decode the native return value.
   */
  protected async simulateRead<T>(
    method: string,
    args: xdr.ScVal[],
    sourceAddress: string = DUMMY_READ_ACCOUNT
  ): Promise<T> {
    const contract = this.requireContractId();
    const source = new Account(sourceAddress, "0");

    const tx = new TransactionBuilder(source, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.withRetry(() => this.server.simulateTransaction(tx));
    if (SorobanRpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error in ${method}: ${sim.error}`);
    }
    if (!sim.result) {
      throw new Error(`No simulation result returned for ${method}`);
    }

    return scValToNative(sim.result.retval) as T;
  }

  /**
   * Build, simulate, sign, submit, and poll for confirmation of a write call.
   */
  protected async submitWrite(
    signer: TransactionSigner,
    method: string,
    args: xdr.ScVal[]
  ): Promise<string> {
    const contract = this.requireContractId();
    const publicKey =
      signer instanceof Keypair ? signer.publicKey() : signer.publicKey;
    const sourceAccount = await this.server.getAccount(publicKey);

    const tx = new TransactionBuilder(sourceAccount, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.withRetry(() => this.server.simulateTransaction(tx));
    if (SorobanRpc.Api.isSimulationError(sim)) {
      throw new Error(`Simulation error in ${method}: ${sim.error}`);
    }

    const assembled = SorobanRpc.assembleTransaction(tx, sim).build();
    let signedTx = assembled;

    if (signer instanceof Keypair) {
      assembled.sign(signer);
    } else {
      const signedXdr = await signer.signTransaction(assembled.toXDR());
      signedTx = TransactionBuilder.fromXDR(
        signedXdr,
        this.config.networkPassphrase
      ) as typeof assembled;
    }

    const sent = await this.server.sendTransaction(signedTx);
    if (sent.status === "ERROR") {
      throw new Error(
        `Transaction ${method} rejected: ${JSON.stringify(sent.errorResult)}`
      );
    }

    for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
      const status = await this.server.getTransaction(sent.hash);
      if (status.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
        return sent.hash;
      }
      if (status.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(`Transaction ${method} failed on-chain: ${sent.hash}`);
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    throw new Error(`Transaction ${method} confirmation timed out: ${sent.hash}`);
  }
}
