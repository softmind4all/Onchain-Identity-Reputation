/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  testMatch: ["<rootDir>/src/**/*.test.ts"],
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "<rootDir>/tsconfig.json" }],
    // @stellar/stellar-sdk v17 pulls ESM-only dependencies; transpile them
    // for Jest's CJS runtime instead of mocking the real packages.
    "^.+\\.js$": [
      "babel-jest",
      {
        presets: [
          ["@babel/preset-env", { targets: { node: "current" } }],
        ],
      },
    ],
  },
  transformIgnorePatterns: [],
  // Measure source only; otherwise test files dilute the threshold totals.
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/**/*.test.ts",
    "!src/**/__tests__/**",
  ],
  coveragePathIgnorePatterns: [
    "/node_modules/",
    "/dist/",
    "/__tests__/",
    "\\.test\\.ts$",
  ],
  // Thresholds are a ratchet, not an aspiration. Raise them when coverage
  // rises; never lower them to make a failing change pass.
  // Per-module floors: these are the modules whose correctness carries the
  // security properties. Jest's global threshold counts files outside the
  // report (test harness modules), so it is not used here.
  coverageThreshold: {
    "./src/signer.ts": {
      statements: 100,
      branches: 100,
      functions: 100,
      lines: 100,
    },
    "./src/commitment.ts": {
      statements: 90,
      branches: 70,
      functions: 100,
      lines: 90,
    },
    "./src/convert.ts": {
      statements: 85,
      branches: 60,
      functions: 85,
      lines: 90,
    },
  },
};
