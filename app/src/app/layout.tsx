import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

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
      <body>
        <nav className="site-nav">
          <div className="site-nav-inner">
            <Link href="/" className="brand">
              <span className="brand-dot" aria-hidden="true" />
              Stellar Identity
            </Link>
            <Link href="/verify">Verify a wallet</Link>
            <span className="nav-network">Stellar Testnet</span>
          </div>
        </nav>
        {children}
      </body>
    </html>
  );
}
