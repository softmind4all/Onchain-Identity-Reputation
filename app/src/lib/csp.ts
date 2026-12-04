/**
 * Content-Security-Policy builder.
 *
 * Scripts are nonce-based: `'strict-dynamic'` lets Next.js load its own chunks
 * once the bootstrap script carries the nonce, without `'unsafe-inline'`.
 * `'unsafe-eval'` is added only in development, where the dev runtime and React
 * refresh need it.
 */

export interface CspOptions {
  nonce: string;
  /** Development mode: allow eval. Never enable in production. */
  dev?: boolean;
  /** Additional origins the app may connect to (e.g. the Soroban RPC URL). */
  connectSrc?: Array<string | undefined>;
}

const TESTNET_RPC = "https://soroban-testnet.stellar.org";

export function buildCsp({
  nonce,
  dev = false,
  connectSrc = [],
}: CspOptions): string {
  if (!nonce) throw new Error("a CSP nonce is required");

  const scriptSrc = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (dev) scriptSrc.push("'unsafe-eval'");

  const connect = Array.from(
    new Set(
      ["'self'", TESTNET_RPC, ...connectSrc].filter(
        (origin): origin is string => Boolean(origin)
      )
    )
  );

  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", scriptSrc],
    // Next injects inline style attributes; tighten this if the app stops
    // using them in favor of nonce'd style tags.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", connect],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  ];

  if (!dev) {
    directives.push(["upgrade-insecure-requests", []]);
  }

  return directives
    .map(([name, values]) =>
      values.length > 0 ? `${name} ${values.join(" ")}` : name
    )
    .join("; ");
}

/** Cryptographically random nonce, base64-encoded (16 bytes). */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
