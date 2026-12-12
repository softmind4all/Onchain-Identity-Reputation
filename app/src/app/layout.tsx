import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Stellar Identity",
  description: "Onchain Identity & Reputation on Stellar",
};

// The nonce-based CSP is generated per request by `src/proxy.ts`. Rendering
// must therefore happen per request so Next.js can stamp the nonce onto the
// inline scripts it emits; a statically prerendered page would ship scripts
// the browser then blocks.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "sans-serif", margin: 0 }}>
        <nav
          style={{
            display: "flex",
            gap: 16,
            alignItems: "center",
            padding: "12px 16px",
            borderBottom: "1px solid #d6d9e0",
            fontSize: 14,
          }}
        >
          <Link href="/" style={{ fontWeight: 600, color: "#101828" }}>
            Stellar Identity
          </Link>
          <Link href="/verify" style={{ color: "#175cd3" }}>
            Verify a wallet
          </Link>
          <span style={{ marginLeft: "auto", color: "#5b6472", fontSize: 12 }}>
            Stellar Testnet
          </span>
        </nav>
        {children}
      </body>
    </html>
  );
}
