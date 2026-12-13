import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, generateNonce } from "@/lib/csp";

/**
 * Attach a nonce-based CSP to every document response.
 *
 * The nonce is also written to the request headers so Next.js can apply it to
 * the scripts it injects. Set on the request (for Next) and the response (for
 * the browser). Runs on the Node.js runtime, so `process.env` is available.
 */
export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  // The oracle API is optional; when it is configured, its origin must be in
  // connect-src or the browser blocks the read.
  let apiOrigin: string | undefined;
  try {
    apiOrigin = process.env.NEXT_PUBLIC_API_URL
      ? new URL(process.env.NEXT_PUBLIC_API_URL).origin
      : undefined;
  } catch {
    apiOrigin = undefined;
  }
  const csp = buildCsp({
    nonce,
    dev: process.env.NODE_ENV !== "production",
    connectSrc: [process.env.NEXT_PUBLIC_RPC_URL, apiOrigin],
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Documents only; hashed assets do not need a per-request CSP header.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
