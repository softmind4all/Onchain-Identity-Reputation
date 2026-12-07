#!/usr/bin/env node
/**
 * Dependency-free load benchmark for the oracle service.
 *
 * It starts the real Express app on an ephemeral port, bypasses the rate
 * limiter (which is exercised by its own tests), and measures `/health`, the
 * unauthenticated liveness path. This isolates server overhead; it does not
 * benchmark Horizon or Soroban latency.
 *
 * Usage:
 *   node bench/load.mjs --requests 2000 --concurrency 50
 */

import http from "node:http";
import { createApp } from "../src/app.js";

function flag(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = Number(process.argv[index + 1]);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`--${name} must be a positive number`);
  }
  return Math.floor(value);
}

const requests = flag("requests", 2000);
const concurrency = flag("concurrency", 50);

const app = createApp({
  rateLimit: (_req, _res, next) => next(),
  audit: () => {},
});

const server = app.listen(0, "127.0.0.1");
await new Promise((resolve, reject) => {
  server.once("listening", resolve);
  server.once("error", reject);
});

const { port } = server.address();
const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency });

function requestOnce() {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint();
    const req = http.get(
      { host: "127.0.0.1", port, path: "/health", agent },
      (res) => {
        res.resume();
        res.on("end", () => {
          resolve(Number(process.hrtime.bigint() - started) / 1e6);
        });
      }
    );
    req.on("error", reject);
  });
}

function percentile(sorted, value) {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.ceil((value / 100) * sorted.length) - 1
  );
  return sorted[index];
}

// Warm up connections and the JIT before measuring.
await Promise.all(Array.from({ length: Math.min(200, requests) }, requestOnce));

const latencies = [];
let next = 0;
const started = process.hrtime.bigint();

async function worker() {
  while (true) {
    const index = next++;
    if (index >= requests) return;
    latencies.push(await requestOnce());
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));
const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
latencies.sort((a, b) => a - b);

const report = {
  requests,
  concurrency,
  elapsedMs: Number(elapsedMs.toFixed(1)),
  requestsPerSecond: Number(((requests / elapsedMs) * 1000).toFixed(1)),
  latencyMs: {
    p50: Number(percentile(latencies, 50).toFixed(2)),
    p95: Number(percentile(latencies, 95).toFixed(2)),
    p99: Number(percentile(latencies, 99).toFixed(2)),
    max: Number(latencies[latencies.length - 1].toFixed(2)),
  },
};

console.log(JSON.stringify(report, null, 2));

await new Promise((resolve) => server.close(resolve));
agent.destroy();
