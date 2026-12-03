/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Stellar SDK ships modern syntax (private class fields) in its CJS
  // build; Next 14's default loader needs it transpiled for the browser.
  transpilePackages: ["@stellar/stellar-sdk", "@stellar/stellar-base"],
};

module.exports = nextConfig;
