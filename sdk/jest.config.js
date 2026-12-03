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
};
