import type { Metadata } from "next";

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
      <body>{children}</body>
    </html>
  );
}
