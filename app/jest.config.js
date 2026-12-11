const nextJest = require("next/jest");
const createJestConfig = nextJest({ dir: "./" });

module.exports = createJestConfig({
  testEnvironment: "jsdom",
  setupFiles: ["<rootDir>/jest.setup.js"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  testPathIgnorePatterns: ["/node_modules/", "/e2e/"],
  // Regression ratchet; the wallet adapter is exercised by browser E2E, not
  // jsdom, so the global floor stays below the pure-logic coverage.
  // Per-module floors; Jest's global threshold counts files outside this
  // report under next/jest, so it is intentionally not used here.
  coverageThreshold: {
    "./src/lib/network.ts": {
      statements: 100,
      branches: 90,
      functions: 100,
      lines: 100,
    },
    "./src/lib/csp.ts": {
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
    },
    "./src/components/IdentityCard.tsx": {
      statements: 100,
      branches: 50,
      functions: 100,
      lines: 100,
    },
  },
});
