#!/usr/bin/env node
/**
 * Run the full identity lifecycle, oracle, dispute, selective disclosure and
 * lending-policy drill against a live testnet deployment and write evidence.
 *
 * Secrets are read from the environment and never written to the output file.
 * The synthetic credential pack (including off-chain salts) is written to
 * `DEPLOY4_PACK_PATH` only; salts are never submitted on chain.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  PresentationVerifier,
  ReputationScoreClient,
  buildSelectiveCommitment,
  bytesToHex,
  createCredentialResolver,
  createSelectivePresentation,
  discoverCredentialTypes,
  getAddressHistory,
  getTransactionStatus,
  hexToBytes,
  KeypairMessageSigner,
} from "../dist/index.js";
import { evaluateLending } from "../../examples/lending-credit/src/policy.mjs";

const env = process.env;
const required = [
  "ADMIN_SECRET",
  "ISSUER_SECRET",
  "ORACLE_A_SECRET",
  "ORACLE_B_SECRET",
  "BORROWER_SECRET",
  "NEWOWNER_SECRET",
];
for (const name of required) {
  if (!env[name]) {
    console.error(`missing env ${name}`);
    process.exit(2);
  }
}

const contractIds = {
  soulboundToken:
    env.SOULBOUND_CONTRACT ??
    "CAOZYKXTWKFPDFZOFVWYLSKO6AVKEDFAAYXUIXBV7H6DYREEMN5UMW5S",
  credentialRegistry:
    env.CREDENTIAL_CONTRACT ??
    "CC4A4QLHYIMD2RHL3I6QSEE7EPG2MX3554A5CGJMNUTBBCO3H7SDNEHI",
  reputationScore:
    env.REPUTATION_CONTRACT ??
    "CBAFL2URTHJFHDBZMN5VVDGE75BXVTNRMVIJSUQB2AAQLGPKSUJII2TL",
  identityAggregator:
    env.AGGREGATOR_CONTRACT ??
    "CAPMPQMGE5XVZW22PUXKA6ON7NSYV6ZJLOQPD7OZW4QYQTRUAC5SJBPC",
};

const admin = Keypair.fromSecret(env.ADMIN_SECRET);
const issuer = Keypair.fromSecret(env.ISSUER_SECRET);
const oracleA = Keypair.fromSecret(env.ORACLE_A_SECRET);
const oracleB = Keypair.fromSecret(env.ORACLE_B_SECRET);
const borrower = Keypair.fromSecret(env.BORROWER_SECRET);
const newOwner = Keypair.fromSecret(env.NEWOWNER_SECRET);
const subject = borrower.publicKey();

const rpcUrl = env.SOROBAN_RPC_URL ?? "https://soroban-testnet.stellar.org";
const networkPassphrase =
  env.NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015";
const config = {
  rpcUrl,
  networkPassphrase,
  sourceAccount: admin.publicKey(),
  contracts: contractIds,
};

const outputDir = env.DEPLOY4_OUT ?? "/tmp/oir-deploy4-out";
const packPath = env.DEPLOY4_PACK_PATH ?? `${outputDir}/credential-pack.json`;
const evidencePath =
  env.DEPLOY4_EVIDENCE ?? `${outputDir}/lifecycle-evidence.json`;
mkdirSync(outputDir, { recursive: true });

const registry = new CredentialRegistryClient(config);
const reputation = new ReputationScoreClient(config);
const aggregator = new IdentityAggregatorClient(config);

const evidence = {
  generatedAt: new Date().toISOString(),
  network: "testnet",
  rpcUrl,
  contracts: contractIds,
  accounts: {
    admin: admin.publicKey(),
    issuer: issuer.publicKey(),
    oracleA: oracleA.publicKey(),
    oracleB: oracleB.publicKey(),
    borrower: subject,
    newOwner: newOwner.publicKey(),
  },
  steps: {},
  transactions: [],
  rejections: [],
  statusChecks: [],
};

function sanitize(value) {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return bytesToHex(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = sanitize(item);
    return out;
  }
  return value;
}

function save() {
  writeFileSync(evidencePath, JSON.stringify(sanitize(evidence), null, 2));
}

function sha256Hex(value) {
  return createHash("sha256").update(value).digest("hex");
}

function chainNow() {
  return Math.floor(Date.now() / 1000);
}

async function recordTx(label, promise) {
  const result = await promise;
  const entry = { label, hash: result.hash };
  evidence.transactions.push(entry);
  console.log(`${label}: ${result.hash}`);
  save();
  return result;
}

async function expectReject(label, fn) {
  try {
    const result = await fn();
    throw new Error(
      `expected rejection for ${label} but transaction succeeded: ${
        result?.hash ?? "unknown"
      }`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.startsWith("expected rejection")) throw error;
    evidence.rejections.push({
      label,
      rejected: true,
      error: message.slice(0, 400),
    });
    console.log(`rejected ${label}: ${message.slice(0, 120)}`);
    save();
  }
}

function serializeSalts(salts) {
  return Object.fromEntries(
    Object.entries(salts).map(([name, value]) => [name, bytesToHex(value)])
  );
}

function commitmentFromPack(entry) {
  const salts = Object.fromEntries(
    Object.entries(entry.salts).map(([name, hex]) => [name, hexToBytes(hex)])
  );
  return buildSelectiveCommitment({
    issuer: entry.issuer,
    subject: entry.subject,
    credentialType: entry.credentialType,
    claims: entry.claims,
    salts,
  });
}

async function main() {
  evidence.versions = {
    reputationAbi: await reputation.version(),
    credentialAbi: await registry.version(),
    weights: await reputation.weights(),
    minOracles: await reputation.minOracles(),
    maxSignalAge: Number(await reputation.maxSignalAge()),
    disputeWindow: Number(await reputation.disputeWindow()),
  };

  // ── 1. Credential commitments and issuance ──────────────────────────────
  const kycClaims = {
    kycLevel: 3,
    country: "US",
    birthYear: 1990,
    fullName: "Synthetic Borrower",
  };
  const residencyClaims = {
    country: "US",
    residencyVerified: true,
  };
  const kycCommitment = await buildSelectiveCommitment({
    issuer: issuer.publicKey(),
    subject,
    credentialType: "KYC",
    claims: kycClaims,
  });
  const residencyCommitment = await buildSelectiveCommitment({
    issuer: issuer.publicKey(),
    subject,
    credentialType: "RESIDENCY",
    claims: residencyClaims,
  });
  const pack = {
    label: "synthetic Deployment 4 test fixture; salts are off-chain secrets",
    kyc: {
      issuer: issuer.publicKey(),
      subject,
      credentialType: "KYC",
      claims: kycClaims,
      claimNames: kycCommitment.claimNames,
      salts: serializeSalts(kycCommitment.salts),
      contentHash: bytesToHex(kycCommitment.contentHash),
      merkleRoot: bytesToHex(kycCommitment.merkleRoot),
    },
    residency: {
      issuer: issuer.publicKey(),
      subject,
      credentialType: "RESIDENCY",
      claims: residencyClaims,
      claimNames: residencyCommitment.claimNames,
      salts: serializeSalts(residencyCommitment.salts),
      contentHash: bytesToHex(residencyCommitment.contentHash),
      merkleRoot: bytesToHex(residencyCommitment.merkleRoot),
    },
  };
  writeFileSync(packPath, JSON.stringify(pack, null, 2));
  evidence.credentialPack = {
    path: packPath,
    note: "synthetic fixture; full salts stay off chain in the local pack",
    kycContentHash: pack.kyc.contentHash,
    kycClaimNames: kycCommitment.claimNames,
    residencyContentHash: pack.residency.contentHash,
  };

  const initialKycExpiry = chainNow() + 30 * 24 * 60 * 60;
  await recordTx(
    "credential:issue:KYC",
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "KYC",
      kycCommitment.contentHash,
      initialKycExpiry
    )
  );
  await recordTx(
    "credential:issue:RESIDENCY",
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "RESIDENCY",
      residencyCommitment.contentHash,
      0
    )
  );

  evidence.steps.issuance = {
    credentialTypes: await registry.credentialTypes(subject),
    credentialCount: await registry.credentialCount(subject),
    kycStatus: await registry.credentialStatus(subject, "KYC"),
    residencyStatus: await registry.credentialStatus(subject, "RESIDENCY"),
    kycOnChain: await registry.get(subject, "KYC"),
    residencyOnChain: await registry.get(subject, "RESIDENCY"),
  };
  save();

  // ── 2. Revocation ───────────────────────────────────────────────────────
  const revokeHash = hexToBytes(sha256Hex("synthetic REVOKE fixture"));
  await recordTx(
    "credential:issue:REVOKE",
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "REVOKE",
      revokeHash,
      0
    )
  );
  const beforeRevoke = {
    verify: await registry.verify(subject, "REVOKE"),
    count: await registry.credentialCount(subject),
    types: await registry.credentialTypes(subject),
  };
  await recordTx(
    "credential:revoke:REVOKE",
    registry.revoke(issuer, issuer.publicKey(), subject, "REVOKE")
  );
  evidence.steps.revocation = {
    beforeRevoke,
    afterRevoke: {
      has: await registry.has(subject, "REVOKE"),
      verify: await registry.verify(subject, "REVOKE"),
      status: await registry.credentialStatus(subject, "REVOKE"),
      count: await registry.credentialCount(subject),
      types: await registry.credentialTypes(subject),
    },
  };
  save();

  // ── 3. Renewal and issuer-only authorization ────────────────────────────
  const renewedExpiry = chainNow() + 730 * 24 * 60 * 60;
  await expectReject("credential:renew:wrong-signer", () =>
    registry.renew(admin, issuer.publicKey(), subject, "KYC", renewedExpiry)
  );
  await expectReject("credential:issue:type-too-long", () =>
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "BADTYPE-LONG-" + "X".repeat(60),
      revokeHash,
      0
    )
  );
  await recordTx(
    "credential:renew:KYC",
    registry.renew(
      issuer,
      issuer.publicKey(),
      subject,
      "KYC",
      renewedExpiry
    )
  );
  await expectReject("credential:revoke:unauthorized-borrower", () =>
    registry.revoke(borrower, borrower.publicKey(), subject, "KYC")
  );
  evidence.steps.renewal = {
    renewedExpiry,
    kycStatus: await registry.credentialStatus(subject, "KYC"),
    kycOnChain: await registry.get(subject, "KYC"),
  };
  save();

  // ── 4. Oracle submissions and replay/duplicate protection ──────────────
  const signalInput = {
    txVolume: 100,
    credentialCount: 100,
    governanceVotes: 100,
    accountAgeDays: 100,
    defiInteractions: 100,
  };
  function evidenceFor(label, nonce) {
    const hash = hexToBytes(sha256Hex(`deployment4:${label}:${nonce}`));
    return {
      nonce,
      evidenceHash: hash,
      evidenceUri: `urn:sha256:${bytesToHex(hash)}`,
    };
  }
  const evidenceA1 = evidenceFor("oracle-a", 1);
  const evidenceB1 = evidenceFor("oracle-b", 1);

  await recordTx(
    "oracle:A:submit:nonce1",
    reputation.submitSignals(oracleA, oracleA.publicKey(), subject, signalInput, evidenceA1)
  );
  await recordTx(
    "oracle:B:submit:nonce1",
    reputation.submitSignals(oracleB, oracleB.publicKey(), subject, signalInput, evidenceB1)
  );
  const scoreAfterQuorum = await reputation.score(subject);
  evidence.steps.oracleQuorum = {
    score: scoreAfterQuorum,
    signals: await reputation.signals(subject),
    minOracles: await reputation.minOracles(),
    submissionCount: await reputation.submissionCount(subject),
    oracles: await reputation.oracles(),
    provenanceA: await reputation.oracleProvenance(oracleA.publicKey()),
    provenanceB: await reputation.oracleProvenance(oracleB.publicKey()),
    submissionA: await reputation.oracleSubmission(oracleA.publicKey(), subject),
    submissionB: await reputation.oracleSubmission(oracleB.publicKey(), subject),
    nonceA: await reputation.oracleNonce(oracleA.publicKey()),
    nonceB: await reputation.oracleNonce(oracleB.publicKey()),
    expectedScore: 727,
  };
  save();

  const replayEvidence = evidenceFor("oracle-a-replay", 1);
  await expectReject("oracle:A:replay-nonce1", () =>
    reputation.submitSignals(
      oracleA,
      oracleA.publicKey(),
      subject,
      signalInput,
      replayEvidence
    )
  );
  const duplicateEvidence = {
    ...evidenceA1,
    nonce: 2,
  };
  await expectReject("oracle:A:duplicate-evidence", () =>
    reputation.submitSignals(
      oracleA,
      oracleA.publicKey(),
      subject,
      signalInput,
      duplicateEvidence
    )
  );
  const unauthorizedEvidence = evidenceFor("unauthorized", 1);
  await expectReject("oracle:unauthorized-submit", () =>
    reputation.submitSignals(
      newOwner,
      newOwner.publicKey(),
      subject,
      signalInput,
      unauthorizedEvidence
    )
  );
  await expectReject("oracle:borrower-add-oracle", () =>
    reputation.addOracle(borrower, newOwner.publicKey())
  );
  const evidenceA2 = evidenceFor("oracle-a", 2);
  await recordTx(
    "oracle:A:submit:nonce2",
    reputation.submitSignals(oracleA, oracleA.publicKey(), subject, signalInput, evidenceA2)
  );
  evidence.steps.oracleProtection = {
    score: await reputation.score(subject),
    nonceA: await reputation.oracleNonce(oracleA.publicKey()),
    scoreHistory: await reputation.scoreHistory(subject),
  };

  // ── 5. Oracle removal and re-authorization ─────────────────────────────
  await recordTx(
    "oracle:admin-remove:B",
    reputation.removeOracle(admin, oracleB.publicKey())
  );
  const afterRemoveB = {
    isOracleB: await reputation.isOracle(oracleB.publicKey()),
    score: await reputation.score(subject),
    submissionCount: await reputation.submissionCount(subject),
    signals: await reputation.signals(subject),
  };
  await expectReject("oracle:B-submit-while-removed", () =>
    reputation.submitSignals(
      oracleB,
      oracleB.publicKey(),
      subject,
      signalInput,
      evidenceFor("oracle-b-removed", 2)
    )
  );
  await recordTx(
    "oracle:admin-readd:B",
    reputation.addOracle(admin, oracleB.publicKey())
  );
  const evidenceB2 = evidenceFor("oracle-b", 2);
  await recordTx(
    "oracle:B:submit:nonce2",
    reputation.submitSignals(oracleB, oracleB.publicKey(), subject, signalInput, evidenceB2)
  );
  evidence.steps.oracleRevocation = {
    afterRemoveB,
    afterReaddB: {
      isOracleB: await reputation.isOracle(oracleB.publicKey()),
      oracles: await reputation.oracles(),
      score: await reputation.score(subject),
      submissionCount: await reputation.submissionCount(subject),
      nonceB: await reputation.oracleNonce(oracleB.publicKey()),
    },
  };
  save();

  // ── 6. Dispute and correction ───────────────────────────────────────────
  await recordTx(
    "dispute:challenge",
    reputation.challenge(borrower, borrower.publicKey(), subject)
  );
  evidence.steps.dispute = {
    isDisputed: await reputation.isDisputed(subject),
    dispute: await reputation.dispute(subject),
    scoreWhileDisputed: await reputation.score(subject),
  };
  await expectReject("dispute:submit-while-disputed", () =>
    reputation.submitSignals(
      oracleA,
      oracleA.publicKey(),
      subject,
      signalInput,
      evidenceFor("oracle-a-disputed", 3)
    )
  );
  await expectReject("dispute:unauthorized-resolve", () =>
    reputation.resolveDisputeWithCorrection(
      borrower,
      subject,
      false,
      "not authorized",
      hexToBytes(sha256Hex("not-authorized"))
    )
  );
  const correctionEvidence = hexToBytes(
    sha256Hex("deployment4:correction-evidence")
  );
  await recordTx(
    "dispute:resolve-with-correction",
    reputation.resolveDisputeWithCorrection(
      admin,
      subject,
      false,
      "Testnet drill: submissions reviewed, no signal changes",
      correctionEvidence
    )
  );
  evidence.steps.disputeAfter = {
    isDisputed: await reputation.isDisputed(subject),
    dispute: await reputation.dispute(subject),
    score: await reputation.score(subject),
    corrections: await reputation.corrections(subject),
  };
  save();

  // ── 7. Selective disclosure ────────────────────────────────────────────
  const verifier = new PresentationVerifier({
    verifier: "oir-testnet-evidence-verifier",
    resolveCredential: createCredentialResolver(registry),
  });
  const holderSigner = new KeypairMessageSigner(borrower);
  const kycPack = pack.kyc;
  const kycCommitmentRestored = await commitmentFromPack(kycPack);

  async function makePresentation(challenge, disclose = ["kycLevel", "country"]) {
    return createSelectivePresentation({
      commitment: kycCommitmentRestored,
      credential: {
        issuer: kycPack.issuer,
        subject: kycPack.subject,
        credentialType: kycPack.credentialType,
      },
      claims: kycPack.claims,
      disclose,
      challenge,
      signer: holderSigner,
    });
  }
  const requirements = [
    { claim: "kycLevel", op: "gte", value: 2 },
    { claim: "country", op: "in", values: ["US", "CA"] },
  ];

  const challenge1 = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
  });
  const presentation1 = await makePresentation(challenge1);
  const presentationJson = JSON.stringify(presentation1);
  const validResult = await verifier.verify(presentation1, requirements);
  const replayResult = await verifier.verify(presentation1, requirements);

  const challenge2 = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
  });
  const presentation2 = await makePresentation(challenge2);
  const tampered = JSON.parse(JSON.stringify(presentation2));
  const firstClaim = tampered.disclosedClaims.find(
    (claim) => claim.name === "kycLevel"
  );
  firstClaim.value = 4;
  const tamperedResult = await verifier.verify(tampered, requirements);

  const challenge3 = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
  });
  const presentation3 = await makePresentation(challenge3, ["country"]);
  const missingClaimResult = await verifier.verify(presentation3, requirements);

  const expiredChallenge = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
    ttlSeconds: 1,
  });
  const expiredPresentation = await makePresentation(expiredChallenge);
  await new Promise((resolve) => setTimeout(resolve, 2200));
  const expiredResult = await verifier.verify(
    expiredPresentation,
    requirements
  );

  evidence.steps.selectiveDisclosure = {
    commitmentMatchesOnChain:
      kycPack.contentHash === bytesToHex(kycCommitmentRestored.contentHash),
    disclosureLeaksHiddenClaims:
      presentationJson.includes("birthYear") ||
      presentationJson.includes("fullName") ||
      presentationJson.includes("Synthetic Borrower") ||
      presentationJson.includes("1990"),
    valid: validResult,
    replaySameChallenge: replayResult,
    tamperedClaim: tamperedResult,
    missingRequiredClaim: missingClaimResult,
    expiredChallenge: expiredResult,
    presentation: presentation1,
  };
  save();

  // ── 8. Issuer suspension and resume ────────────────────────────────────
  await recordTx(
    "credential:suspend-issuer",
    registry.suspendIssuer(admin, issuer.publicKey())
  );
  const suspendedStatus = await registry.credentialStatus(subject, "KYC");
  const suspendedChallenge = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
  });
  const suspendedPresentation = await makePresentation(suspendedChallenge);
  const suspendedDisclosure = await verifier.verify(
    suspendedPresentation,
    requirements
  );
  await expectReject("credential:renew-while-suspended", () =>
    registry.renew(
      issuer,
      issuer.publicKey(),
      subject,
      "KYC",
      chainNow() + 800 * 24 * 60 * 60
    )
  );
  await expectReject("credential:issue-while-suspended", () =>
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "SUSPENDED-TEST",
      revokeHash,
      0
    )
  );
  evidence.steps.suspension = {
    isSuspended: await registry.isSuspended(issuer.publicKey()),
    kycStatus: suspendedStatus,
    credentialCount: await registry.credentialCount(subject),
    score: await reputation.score(subject),
    signals: await reputation.signals(subject),
    disclosure: suspendedDisclosure,
  };
  save();

  await recordTx(
    "credential:resume-issuer",
    registry.resumeIssuer(admin, issuer.publicKey())
  );
  const resumedChallenge = await verifier.issueChallenge({
    purpose: "lending-eligibility-demo",
  });
  const resumedPresentation = await makePresentation(resumedChallenge);
  evidence.steps.resumed = {
    isSuspended: await registry.isSuspended(issuer.publicKey()),
    kycStatus: await registry.credentialStatus(subject, "KYC"),
    credentialCount: await registry.credentialCount(subject),
    score: await reputation.score(subject),
    disclosure: await verifier.verify(resumedPresentation, requirements),
  };
  save();

  // ── 9. Credential expiry ───────────────────────────────────────────────
  const tempExpiry = chainNow() + 30;
  const tempHash = hexToBytes(sha256Hex("synthetic TEMP fixture"));
  await recordTx(
    "credential:issue:TEMP",
    registry.issue(
      issuer,
      issuer.publicKey(),
      subject,
      "TEMP",
      tempHash,
      tempExpiry
    )
  );
  const tempInitial = {
    expiry: tempExpiry,
    verify: await registry.verify(subject, "TEMP"),
    status: await registry.credentialStatus(subject, "TEMP"),
    count: await registry.credentialCount(subject),
    types: await registry.credentialTypes(subject),
  };
  let tempStatus = await registry.credentialStatus(subject, "TEMP");
  for (let i = 0; i < 25 && tempStatus.status !== "expired"; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    tempStatus = await registry.credentialStatus(subject, "TEMP");
  }
  evidence.steps.expiry = {
    initial: tempInitial,
    afterExpiry: {
      verify: await registry.verify(subject, "TEMP"),
      has: await registry.has(subject, "TEMP"),
      status: tempStatus,
      count: await registry.credentialCount(subject),
      types: await registry.credentialTypes(subject),
      score: await reputation.score(subject),
    },
  };
  save();

  // ── 10. Final profile, policy, history and status checks ───────────────
  const profile = await aggregator.profile(subject);
  const score = await reputation.score(subject);
  const signals = await reputation.signals(subject);
  const minOracles = await reputation.minOracles();
  const maxSignalAgeSeconds = Number(await reputation.maxSignalAge());
  const disputed = await reputation.isDisputed(subject);
  const credentialTypes = await registry.credentialTypes(subject);
  const credentials = [];
  for (const type of credentialTypes) {
    const status = await registry.credentialStatus(subject, type);
    credentials.push({
      type,
      status: status.status,
      expiresAt: status.credential ? Number(status.credential.expiresAt) : 0,
      issuerSuspended: status.issuerSuspended,
    });
  }
  const decision = evaluateLending({
    address: subject,
    profile,
    credentials,
    reputation: {
      score,
      disputed,
      signals: {
        txVolume: signals.txVolume,
        credentialCount: signals.credentialCount,
        governanceVotes: signals.governanceVotes,
        accountAgeDays: signals.accountAgeDays,
        defiInteractions: signals.defiInteractions,
        updatedAt: Number(signals.updatedAt),
        oracleCount: signals.oracleCount,
      },
      oracleCount: signals.oracleCount,
      minOracles,
      maxSignalAgeSeconds,
    },
    nowSeconds: chainNow(),
  });
  evidence.steps.final = {
    profile,
    score,
    signals,
    decision,
    credentials,
    disputed,
    credentialTypes,
    credentialRegistryBinding: await reputation.credentialRegistry(),
    weights: await reputation.weights(),
    scoreHistory: await reputation.scoreHistory(subject),
    corrections: await reputation.corrections(subject),
  };

  evidence.steps.history = {
    discoveredTypes: await discoverCredentialTypes(config, subject, {
      lookbackLedgers: 10_000,
      maxPages: 10,
    }).catch((error) => ({ error: String(error) })),
    addressEvents: await getAddressHistory(config, subject, {
      lookbackLedgers: 10_000,
      maxPages: 10,
    }).catch((error) => ({ error: String(error) })),
  };
  save();

  const hashes = [...new Set(evidence.transactions.map((item) => item.hash))];
  evidence.statusChecks = await Promise.all(
    hashes.map(async (hash) => {
      try {
        return await getTransactionStatus(config, hash);
      } catch (error) {
        return { hash, status: "LOOKUP_ERROR", error: String(error) };
      }
    })
  );
  save();

  console.log(
    `done: score=${score} eligible=${decision.eligible} transactions=${evidence.transactions.length} rejections=${evidence.rejections.length}`
  );
}

main().catch((error) => {
  evidence.fatal = error instanceof Error ? error.stack ?? error.message : String(error);
  save();
  console.error(error);
  process.exit(1);
});
