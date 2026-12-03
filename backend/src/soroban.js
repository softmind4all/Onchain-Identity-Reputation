/**
 * Soroban transaction submission helper for Oracle and Issuer endpoints.
 */

import {
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  SorobanRpc,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";

const RPC_URL = process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE =
  process.env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015";

const MAX_POLL_ATTEMPTS = 15;
const POLL_INTERVAL_MS = 2000;

async function submitContractCall(contractId, method, args, signerSecret) {
  const server = new SorobanRpc.Server(RPC_URL);
  const keypair = Keypair.fromSecret(signerSecret);
  const sourceAccount = await server.getAccount(keypair.publicKey());
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(sourceAccount, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const simulated = await server.simulateTransaction(tx);
  if (SorobanRpc.Api.isSimulationError(simulated)) {
    throw new Error(`Simulation failed: ${simulated.error}`);
  }

  const assembled = SorobanRpc.assembleTransaction(tx, simulated).build();
  assembled.sign(keypair);

  const sent = await server.sendTransaction(assembled);
  if (sent.status === "ERROR") {
    throw new Error(`Transaction rejected: ${JSON.stringify(sent.errorResult)}`);
  }

  for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
    const status = await server.getTransaction(sent.hash);
    if (status.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash: sent.hash, status: "SUCCESS" };
    }
    if (status.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction failed on-chain: ${sent.hash}`);
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  throw new Error(`Transaction confirmation timed out: ${sent.hash}`);
}

export async function submitSignalsOnChain(subject, signals) {
  const contractId = process.env.REPUTATION_CONTRACT_ID;
  const oracleSecret = process.env.ORACLE_SECRET_KEY;
  if (!contractId || !oracleSecret) {
    throw new Error("REPUTATION_CONTRACT_ID and ORACLE_SECRET_KEY must be configured");
  }

  const oraclePub = Keypair.fromSecret(oracleSecret).publicKey();
  return submitContractCall(
    contractId,
    "submit_signals",
    [
      new Address(oraclePub).toScVal(),
      new Address(subject).toScVal(),
      nativeToScVal(signals.txVolume, { type: "u32" }),
      nativeToScVal(signals.credentialCount, { type: "u32" }),
      nativeToScVal(signals.governanceVotes, { type: "u32" }),
      nativeToScVal(signals.accountAgeDays, { type: "u32" }),
      nativeToScVal(signals.defiInteractions, { type: "u32" }),
    ],
    oracleSecret
  );
}

export async function issueCredentialOnChain(subject, credentialType, contentHashHex, expiresAt = 0n) {
  const contractId = process.env.CREDENTIAL_CONTRACT_ID;
  const issuerSecret = process.env.ISSUER_SECRET_KEY;
  if (!contractId || !issuerSecret) {
    throw new Error("CREDENTIAL_CONTRACT_ID and ISSUER_SECRET_KEY must be configured");
  }

  const issuerPub = Keypair.fromSecret(issuerSecret).publicKey();
  const hashBytes = Buffer.from(contentHashHex, "hex");
  return submitContractCall(
    contractId,
    "issue",
    [
      new Address(issuerPub).toScVal(),
      new Address(subject).toScVal(),
      nativeToScVal(credentialType, { type: "string" }),
      nativeToScVal(hashBytes, { type: "bytes" }),
      nativeToScVal(BigInt(expiresAt), { type: "u64" }),
    ],
    issuerSecret
  );
}
