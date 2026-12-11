import { buildCsp, generateNonce } from "../src/lib/csp";

describe("buildCsp", () => {
  it("uses a nonce and strict-dynamic instead of unsafe-inline scripts", () => {
    const csp = buildCsp({ nonce: "abc123" });
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("'unsafe-inline' 'nonce");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it("allows eval only in development", () => {
    expect(buildCsp({ nonce: "n", dev: false })).not.toContain("'unsafe-eval'");
    expect(buildCsp({ nonce: "n", dev: true })).toContain("'unsafe-eval'");
  });

  it("upgrades insecure requests only in production", () => {
    expect(buildCsp({ nonce: "n", dev: false })).toContain(
      "upgrade-insecure-requests"
    );
    expect(buildCsp({ nonce: "n", dev: true })).not.toContain(
      "upgrade-insecure-requests"
    );
  });

  it("adds the configured RPC origin to connect-src", () => {
    const csp = buildCsp({
      nonce: "n",
      connectSrc: ["https://soroban-testnet.stellar.org", "https://rpc.example"],
    });
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("https://rpc.example");
    // The default and explicit origin are de-duplicated.
    expect(
      csp.split("https://soroban-testnet.stellar.org").length - 1
    ).toBe(1);
  });

  it("requires a nonce", () => {
    expect(() => buildCsp({ nonce: "" })).toThrow("nonce is required");
  });
});

describe("generateNonce", () => {
  it("returns a non-empty base64 value that varies", () => {
    const first = generateNonce();
    const second = generateNonce();
    expect(first.length).toBeGreaterThan(0);
    expect(first).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(first).not.toBe(second);
  });
});
