const path = require("node:path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The app consumes the SDK through a `file:../sdk` symlink. Turbopack resolves
  // real paths and refuses modules outside its root, so widen the root to the
  // workspace. The Stellar SDK ships modern syntax (private class fields) in its
  // CJS build; keep it transpiled for the browser.
  turbopack: {
    root: path.join(__dirname, ".."),
  },
  transpilePackages: ["@stellar/stellar-sdk", "@stellar/stellar-base"],
};

module.exports = nextConfig;
