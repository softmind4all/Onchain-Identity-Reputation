import request from "supertest";
import { jest } from "@jest/globals";

// app.js pulls in the on-chain client; mock it so these tests stay offline.
jest.unstable_mockModule("../src/horizon.js", () => ({
  fetchAccount: jest.fn(),
  fetchTransactions: jest.fn(),
  fetchOperations: jest.fn(),
  fetchFirstTransactionTime: jest.fn(),
}));

jest.unstable_mockModule("../src/soroban.js", () => ({
  readCredentialCount: jest.fn(),
  submitSignals: jest.fn(),
  addIssuer: jest.fn(),
  removeIssuer: jest.fn(),
  addOracle: jest.fn(),
  removeOracle: jest.fn(),
}));

const { app, createApp } = await import("../src/app.js");
const { createRateLimiter, MemoryRateLimitStore } = await import(
  "../src/rate-limit.js"
);

const INVALID_ADDRESS = "not-an-address";

function appWith(options) {
  return createApp({ rateLimit: createRateLimiter(options) });
}

describe("rate limiter", () => {
  it("allows requests up to the limit and rejects the next with 429", async () => {
    const clock = { now: 1_000 };
    const app = appWith({ max: 2, windowMs: 1_000, now: () => clock.now });

    const first = await request(app).get(`/signals/${INVALID_ADDRESS}`);
    const second = await request(app).get(`/signals/${INVALID_ADDRESS}`);
    const third = await request(app).get(`/signals/${INVALID_ADDRESS}`);

    expect(first.status).toBe(400);
    expect(second.status).toBe(400);
    expect(third.status).toBe(429);
    expect(third.body).toEqual({
      error: "rate limit exceeded",
      retryAfterSeconds: 1,
    });
  });

  it("reports quota headers and a Retry-After value", async () => {
    const clock = { now: 1_000 };
    const app = appWith({ max: 1, windowMs: 30_000, now: () => clock.now });

    const allowed = await request(app).get(`/signals/${INVALID_ADDRESS}`);
    expect(allowed.headers["ratelimit-limit"]).toBe("1");
    expect(allowed.headers["ratelimit-remaining"]).toBe("1");
    expect(allowed.headers["ratelimit-reset"]).toBe("30");

    const limited = await request(app).get(`/signals/${INVALID_ADDRESS}`);
    expect(limited.status).toBe(429);
    expect(limited.headers["ratelimit-remaining"]).toBe("0");
    expect(limited.headers["retry-after"]).toBe("30");
  });

  it("starts a fresh window once the previous one expires", async () => {
    const clock = { now: 1_000 };
    const app = appWith({ max: 1, windowMs: 1_000, now: () => clock.now });

    expect((await request(app).get(`/signals/${INVALID_ADDRESS}`)).status).toBe(
      400
    );
    expect((await request(app).get(`/signals/${INVALID_ADDRESS}`)).status).toBe(
      429
    );

    clock.now += 1_001;
    expect((await request(app).get(`/signals/${INVALID_ADDRESS}`)).status).toBe(
      400
    );
  });

  it("tracks separate quotas per client key", async () => {
    const app = appWith({
      max: 1,
      windowMs: 60_000,
      keyGenerator: (req) => req.get("x-test-client") ?? "anonymous",
    });

    const clientA = await request(app)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("x-test-client", "a");
    const clientA2 = await request(app)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("x-test-client", "a");
    const clientB = await request(app)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("x-test-client", "b");

    expect(clientA.status).toBe(400);
    expect(clientA2.status).toBe(429);
    expect(clientB.status).toBe(400);
  });

  it("exempts the /health probe from throttling", async () => {
    const app = appWith({ max: 1, windowMs: 60_000 });

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).get("/health");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBeUndefined();
    }
  });

  it("shares one quota across app instances when given a shared store", async () => {
    const clock = { now: 1_000 };
    const store = new MemoryRateLimitStore({ now: () => clock.now });
    const options = {
      store,
      max: 2,
      windowMs: 1_000,
      now: () => clock.now,
    };
    const instanceA = createApp({ rateLimit: createRateLimiter(options) });
    const instanceB = createApp({ rateLimit: createRateLimiter(options) });

    expect(
      (await request(instanceA).get(`/signals/${INVALID_ADDRESS}`)).status
    ).toBe(400);
    expect(
      (await request(instanceB).get(`/signals/${INVALID_ADDRESS}`)).status
    ).toBe(400);
    expect(
      (await request(instanceA).get(`/signals/${INVALID_ADDRESS}`)).status
    ).toBe(429);
  });

  it("ignores X-Forwarded-For unless a proxy is trusted", async () => {
    const instance = createApp({
      trustProxy: false,
      rateLimit: createRateLimiter({ max: 1, windowMs: 60_000 }),
    });

    const first = await request(instance)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("X-Forwarded-For", "203.0.113.1");
    const spoofed = await request(instance)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("X-Forwarded-For", "198.51.100.9");

    expect(first.status).toBe(400);
    // A different forwarded address must not create a fresh quota.
    expect(spoofed.status).toBe(429);
  });

  it("uses the forwarded client address when the proxy is trusted", async () => {
    const instance = createApp({
      trustProxy: "loopback",
      rateLimit: createRateLimiter({ max: 1, windowMs: 60_000 }),
    });

    const first = await request(instance)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("X-Forwarded-For", "203.0.113.1");
    const other = await request(instance)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("X-Forwarded-For", "198.51.100.9");
    const sameAgain = await request(instance)
      .get(`/signals/${INVALID_ADDRESS}`)
      .set("X-Forwarded-For", "203.0.113.1");

    expect(first.status).toBe(400);
    expect(other.status).toBe(400);
    expect(sameAgain.status).toBe(429);
  });

  it("is enabled by default on the exported app", async () => {
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    expect(health.headers["ratelimit-limit"]).toBeUndefined();

    const signals = await request(app).get(`/signals/${INVALID_ADDRESS}`);
    expect(signals.status).toBe(400);
    expect(signals.headers["ratelimit-limit"]).toBeDefined();
    expect(signals.headers["ratelimit-remaining"]).toBeDefined();
  });
});
