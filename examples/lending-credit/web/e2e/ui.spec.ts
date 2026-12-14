import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { Keypair } from "@stellar/stellar-sdk";

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

async function installFreighterMock(
  page: import("@playwright/test").Page,
  address: string,
  signMessage: (message: string) => Promise<string>
) {
  await page.exposeFunction("__e2eSignSep53", signMessage);
  await page.addInitScript(
    ({ address, networkPassphrase }) => {
      let connected = false;
      const networkDetails = {
        network: "TESTNET",
        networkName: "Testnet",
        networkUrl: "https://horizon-testnet.stellar.org",
        networkPassphrase,
        sorobanRpcUrl: "https://soroban-testnet.stellar.org",
      };
      window.addEventListener("message", (event) => {
        const data = event.data as {
          source?: string;
          messageId?: string;
          type?: string;
          blob?: string;
        };
        if (!data || data.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const respond = (extra: Record<string, unknown>) => {
          window.postMessage(
            {
              source: "FREIGHTER_EXTERNAL_MSG_RESPONSE",
              messagedId: data.messageId,
              ...extra,
            },
            window.location.origin
          );
        };
        switch (data.type) {
          case "REQUEST_CONNECTION_STATUS":
            respond({ isConnected: true });
            break;
          case "REQUEST_ACCESS":
            connected = true;
            respond({ publicKey: address });
            break;
          case "REQUEST_PUBLIC_KEY":
            respond({ publicKey: connected ? address : "" });
            break;
          case "REQUEST_NETWORK_DETAILS":
            respond({ networkDetails });
            break;
          case "REQUEST_ALLOWED_STATUS":
            respond({ isAllowed: connected });
            break;
          case "SUBMIT_BLOB":
            (
              window as unknown as {
                __e2eSignSep53: (message: string) => Promise<string>;
              }
            )
              .__e2eSignSep53(String(data.blob))
              .then((signedBlob) =>
                respond({ signedBlob, signerAddress: address })
              )
              .catch((error: unknown) =>
                respond({
                  apiError: {
                    message: error instanceof Error ? error.message : String(error),
                  },
                })
              );
            break;
          default:
            respond({ apiError: { message: `unsupported ${data.type}` } });
        }
      });
    },
    { address, networkPassphrase: TESTNET_PASSPHRASE }
  );
}

test("renders the lending gateway with a safe no-wallet path", async ({
  page,
}) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Lending Access Gateway" })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wallet" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Lending eligibility" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Selective disclosure verification" })
  ).toBeVisible();
  expect(response?.headers()["x-frame-options"]).toBe("DENY");

  await page.getByRole("button", { name: "Connect Freighter" }).click();
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 8_000 });
});

test("connects a mocked Freighter wallet, signs SEP-53 and reads on-chain state", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const secret = process.env.E2E_WALLET_SECRET;
  let keypair: Keypair;
  if (secret) {
    keypair = Keypair.fromSecret(secret);
  } else {
    keypair = Keypair.random();
    const funded = await fetch(
      `https://friendbot.stellar.org?addr=${keypair.publicKey()}`
    );
    expect(funded.ok).toBeTruthy();
  }
  await installFreighterMock(
    page,
    keypair.publicKey(),
    async (message) =>
      Buffer.from(keypair.signMessage(message)).toString("base64")
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Connect Freighter" }).click();
  await expect(page.getByText(keypair.publicKey())).toBeVisible();
  await page.getByRole("button", { name: "Sign in with Freighter" }).click();
  await expect(page.getByText("Authenticated (SEP-53)")).toBeVisible();
  const verdict = page.getByTestId("eligibility-verdict");
  await expect(verdict).toBeVisible({ timeout: 60_000 });

  if (process.env.E2E_EXPECT_ELIGIBLE === "true") {
    await expect(verdict).toContainText("Access approved under policy");
    await expect(page.locator("body")).toContainText("KYC");
    await expect(page.locator("body")).toContainText("RESIDENCY");
    await expect(page.locator("body")).toContainText("2 / minimum 2");
  } else {
    await expect(verdict).toContainText("Access rejected under policy");
  }

  if (process.env.E2E_SCREENSHOT) {
    await page.screenshot({
      path: process.env.E2E_SCREENSHOT,
      fullPage: true,
    });
  }

  const packPath = process.env.E2E_CREDENTIAL_PACK_PATH;
  if (packPath) {
    await page
      .getByLabel(/Off-chain credential pack JSON/)
      .fill(readFileSync(packPath, "utf8"));
    await page.getByLabel("Claims to disclose (comma separated)").fill(
      "kycLevel, country"
    );
    await page.getByRole("button", { name: "Issue challenge" }).click();
    await expect(
      page.getByRole("button", { name: "Sign & build presentation" })
    ).toBeEnabled({ timeout: 60_000 });
    await page
      .getByRole("button", { name: "Sign & build presentation" })
      .click();
    await expect(
      page.getByRole("button", { name: "Verify presentation" })
    ).toBeEnabled({ timeout: 60_000 });
    await page.getByRole("button", { name: "Verify presentation" }).click();
    const disclosure = page.getByTestId("disclosure-verdict");
    await expect(disclosure).toContainText("Presentation accepted", {
      timeout: 60_000,
    });
    await expect(disclosure).toContainText('"country": "US"');
    await expect(disclosure).toContainText('"kycLevel": 3');
    await expect(disclosure).not.toContainText("birthYear");
    await expect(disclosure).not.toContainText("Synthetic Borrower");
    if (process.env.E2E_DISCLOSURE_SCREENSHOT) {
      await page
        .getByLabel(/Off-chain credential pack JSON/)
        .fill("[holder credential pack input cleared before screenshot]");
      await page.screenshot({
        path: process.env.E2E_DISCLOSURE_SCREENSHOT,
        fullPage: true,
      });
    }
  }
});
