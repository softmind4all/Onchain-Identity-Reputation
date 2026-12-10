/**
 * Automated TTL Maintenance Keeper
 *
 * Extends persistent Soroban storage TTLs for known subjects across
 * soulbound-token, credential-registry, and reputation-score contracts.
 *
 * Usage:
 *   node src/ttl-keeper.js <SUBJECT_ADDRESS> [CREDENTIAL_TYPE...]
 */

import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  ReputationScoreClient,
  SoulboundTokenClient,
} from "@stellar-identity/sdk";

export async function maintainSubjectTtl(config, signer, subject, credentialTypes = []) {
  const results = [];
  const sbt = new SoulboundTokenClient(config);
  const cr = new CredentialRegistryClient(config);
  const rep = new ReputationScoreClient(config);

  try {
    const hash = await sbt.extendTokenTtl(signer, subject);
    results.push({ contract: "soulbound-token", status: "extended", hash });
  } catch (err) {
    results.push({ contract: "soulbound-token", status: "skipped", reason: err.message });
  }

  for (const ctype of credentialTypes) {
    try {
      const hash = await cr.extendCredentialTtl(signer, subject, ctype);
      results.push({ contract: "credential-registry", credentialType: ctype, status: "extended", hash });
    } catch (err) {
      results.push({ contract: "credential-registry", credentialType: ctype, status: "skipped", reason: err.message });
    }
  }

  try {
    const hash = await rep.extendSignalsTtl(signer, subject);
    results.push({ contract: "reputation-score", status: "extended", hash });
  } catch (err) {
    results.push({ contract: "reputation-score", status: "skipped", reason: err.message });
  }

  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const subject = process.argv[2];
  const credTypes = process.argv.slice(3);
  const secret = process.env.KEEPER_SECRET_KEY;

  if (!subject || !secret) {
    console.error("Usage: KEEPER_SECRET_KEY=S... node src/ttl-keeper.js <SUBJECT> [CRED_TYPE...]");
    process.exit(1);
  }

  const config = {
    rpcUrl: process.env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org",
    networkPassphrase: process.env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
    contracts: {
      soulboundToken: process.env.SOULBOUND_CONTRACT_ID ?? "",
      credentialRegistry: process.env.CREDENTIAL_CONTRACT_ID ?? "",
      reputationScore: process.env.REPUTATION_CONTRACT_ID ?? "",
      identityAggregator: process.env.AGGREGATOR_CONTRACT_ID ?? "",
    },
  };

  const signer = Keypair.fromSecret(secret);
  const res = await maintainSubjectTtl(config, signer, subject, credTypes);
  console.log(JSON.stringify(res, null, 2));
}
