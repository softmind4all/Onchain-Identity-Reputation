#!/usr/bin/env node
/**
 * Local UI check against Deployment 2.
 *
 * Opens the profile page in headless Chromium, waits for the contract read and
 * the optional oracle API read, prints the values it saw, and saves
 * screenshots. It fails if the page reports an error or if the two read paths
 * disagree.
 *
 * Usage: node scripts/check-deployment2.mjs [baseUrl] [subject]
 */
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3200";
const subject =
  process.argv[3] ??
  "GDNZ3X5NT3ZNT6FQHDMWXEO2DTHUVUFLDW7TCB25YR47R5HCXRIT52U3";
const outDir = process.argv[4] ?? "../docs/screenshots";

await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 1400 } });
const failures = [];

page.on("console", (msg) => {
  if (msg.type() === "error") failures.push(`console: ${msg.text()}`);
});

await page.goto(`${base}/profile/${subject}`, { waitUntil: "networkidle" });
await page.waitForSelector("text=Public profile", { timeout: 30_000 });
// The contract read and the API read settle independently.
await page.waitForTimeout(6_000);

const body = await page.locator("body").innerText();
// Next.js renders an empty route-announcer with role="alert"; keep only
// alerts that actually carry text.
const alerts = (await page.locator('[role="alert"]').allInnerTexts())
  .map((text) => text.trim())
  .filter(Boolean);

const apiSection = (await page.locator("text=Oracle API view").count()) > 0;
const agrees = body.includes("The API and the direct contract read agree.");
const disagree = body.includes("differs from the direct read");
const scoreLine = body.match(/Score (\d+), (\d+) of\s+(\d+) oracles, dispute\s+(\w+)/);

console.log(`page: ${base}/profile/${subject}`);
console.log(`oracle api section rendered: ${apiSection}`);
console.log(`api line: ${scoreLine ? scoreLine[0].replace(/\s+/g, " ") : "absent"}`);
console.log(`api and contract agree: ${agrees}`);
console.log(`api and contract disagree: ${disagree}`);
if (alerts.length) console.log(`alerts: ${alerts.join(" | ")}`);

await page.screenshot({ path: `${outDir}/live-profile-deployment2.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 900 });
await page.screenshot({ path: `${outDir}/live-profile-deployment2-mobile.png`, fullPage: true });

await browser.close();

if (!apiSection) failures.push("oracle API section did not render");
if (disagree) failures.push("API and contract read disagree");
if (alerts.length) failures.push(`page showed an alert: ${alerts.join(" | ")}`);
if (failures.length) {
  console.error(`FAIL\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log("PASS");
