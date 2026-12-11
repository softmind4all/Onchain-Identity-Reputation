export default {
  testEnvironment: "node",
  transform: {},
  // Regression ratchet. Current baseline is ~78/69/77/80; keep a small buffer
  // for platform differences but fail any material coverage loss.
  coverageThreshold: {
    global: {
      statements: 75,
      branches: 65,
      functions: 70,
      lines: 75,
    },
  },
};
