import { Keypair } from "@stellar/stellar-sdk";
import {
  CredentialRegistryClient,
  IdentityAggregatorClient,
  KeypairSigner,
  ReputationScoreClient,
  SoulboundTokenClient,
  type StellarIdentityConfig,
} from "../index";

const enabled = process.env.STELLAR_IDENTITY_E2E === "1";
const describeE2E = enabled ? describe : describe.skip;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing env var ${name}`);
  return value;
}

describeE2E("Stellar Testnet identity workflow", () => {
  jest.setTimeout(300_000);

  it("runs registration -> credential -> reputation -> aggregation -> revocation", async () => {
    const admin = Keypair.fromSecret(required("STELLAR_ADMIN_SECRET"));
    const config: StellarIdentityConfig = {
      rpcUrl:
        process.env.STELLAR_RPC_URL ??
        "https://soroban-testnet.stellar.org",
      networkPassphrase:
        process.env.STELLAR_NETWORK_PASSPHRASE ??
        "Test SDF Network ; September 2015",
      sourceAccount: admin.publicKey(),
      contracts: {
        soulboundToken: required("SOULBOUND_CONTRACT"),
        credentialRegistry: required("CREDENTIAL_CONTRACT"),
        reputationScore: required("REPUTATION_CONTRACT"),
        identityAggregator: required("AGGREGATOR_CONTRACT"),
      },
    };

    const signer = new KeypairSigner(admin);
    const soulbound = new SoulboundTokenClient(config);
    const credentials = new CredentialRegistryClient(config);
    const reputation = new ReputationScoreClient(config);
    const aggregator = new IdentityAggregatorClient(config);
    const adminAddress = admin.publicKey();
    const user = Keypair.random().publicKey();
    const credentialType = "KYC";
    const evidence: Record<string, unknown> = {
      contracts: config.contracts,
      admin: adminAddress,
      subject: user,
    };

    if (process.env.E2E_INITIALIZE === "1") {
      evidence.initSoulbound = (
        await soulbound.initialize(signer, adminAddress)
      ).hash;
      evidence.initCredentials = (
        await credentials.initialize(signer, adminAddress)
      ).hash;
      evidence.initReputation = (
        await reputation.initialize(signer, adminAddress)
      ).hash;
      evidence.initAggregator = (
        await aggregator.initialize(
          signer,
          adminAddress,
          config.contracts.soulboundToken,
          config.contracts.credentialRegistry,
          config.contracts.reputationScore
        )
      ).hash;
    }

    await credentials.addIssuer(signer, adminAddress);
    await reputation.addOracle(signer, adminAddress);

    // 1. Identity registration
    evidence.mint = (
      await soulbound.mint(signer, user, "ipfs://QmTestIdentity")
    ).hash;
    expect(await soulbound.has(user)).toBe(true);
    expect(await aggregator.hasToken(user)).toBe(true);

    // 2. Credential issuance and verification
    evidence.issue = (
      await credentials.issue(
        signer,
        adminAddress,
        user,
        credentialType,
        new Uint8Array(32).fill(7),
        0n
      )
    ).hash;
    expect(await credentials.verify(user, credentialType)).toBe(true);
    expect(await credentials.credentialCount(user)).toBe(1);
    const credential = await credentials.get(user, credentialType);
    expect(credential?.issuer).toBe(adminAddress);

    // 3. Reputation submission. If the deployment requires a quorum, a second
    // oracle is needed; set E2E_ORACLE_2_SECRET to exercise the median path.
    const minOracles = await reputation.minOracles();
    if (minOracles > 2) {
      throw new Error(`unsupported E2E quorum size ${minOracles}`);
    }
    const signals = {
      txVolume: 100,
      credentialCount: 100,
      governanceVotes: 0,
      accountAgeDays: 50,
      defiInteractions: 25,
    };
    evidence.minOracles = minOracles;
    const evidenceHash = (tag: number) => {
      const bytes = new Uint8Array(32);
      bytes[0] = tag;
      return bytes;
    };
    evidence.submitSignals = (
      await reputation.submitSignals(signer, adminAddress, user, signals, {
        evidenceHash: evidenceHash(1),
        evidenceUri: "urn:sha256:test-oracle-1",
      })
    ).hash;
    if (minOracles > 1) {
      const second = new KeypairSigner(
        Keypair.fromSecret(required("E2E_ORACLE_2_SECRET"))
      );
      await reputation.addOracle(signer, second.publicKey());
      evidence.submitSecondOracle = (
        await reputation.submitSignals(
          second,
          second.publicKey(),
          user,
          signals,
          {
            evidenceHash: evidenceHash(2),
            evidenceUri: "urn:sha256:test-oracle-2",
          }
        )
      ).hash;
    }
    expect(await reputation.submissionCount(user)).toBeGreaterThanOrEqual(
      minOracles
    );
    expect(await reputation.score(user)).toBe(662);

    // 4. Aggregated profile
    const profile = await aggregator.profile(user);
    expect(profile.subject).toBe(user);
    expect(profile.hasSoulbound).toBe(true);
    expect(profile.credentialCount).toBe(1);
    expect(profile.reputationScore).toBe(662);
    evidence.profile = profile;

    // 5. Revocation
    evidence.revokeCredential = (
      await credentials.revoke(
        signer,
        adminAddress,
        user,
        credentialType
      )
    ).hash;
    expect(await credentials.verify(user, credentialType)).toBe(false);
    expect(await credentials.credentialCount(user)).toBe(0);

    evidence.revokeToken = (await soulbound.revoke(signer, user)).hash;
    const after = await aggregator.profile(user);
    expect(after.hasSoulbound).toBe(false);
    expect(after.credentialCount).toBe(0);
    evidence.profileAfterRevocation = after;

    console.log(
      "STELLAR_TESTNET_EVIDENCE=" + JSON.stringify(evidence)
    );
  });
});
