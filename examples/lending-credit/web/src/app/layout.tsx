import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lending Access Gateway — Onchain Identity integration",
  description:
    "External Stellar lending example that verifies Onchain Identity credentials and reputation before lending access.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
