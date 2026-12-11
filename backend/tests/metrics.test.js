import request from "supertest";
import { jest } from "@jest/globals";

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

const { createMetrics } = await import("../src/metrics.js");
const { app } = await import("../src/app.js");

const VALID_ADDRESS =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

describe("createMetrics", () => {
  it("renders counters and histogram buckets in Prometheus format", () => {
    const metrics = createMetrics({ bucketsMs: [10, 100] });
    metrics.inc("backend_http_requests_total", {
      method: "GET",
      route: "/health",
      status: 200,
    });
    metrics.observe("backend_http_request_duration_ms", 42, {
      route: "/health",
    });
    metrics.observe("backend_http_request_duration_ms", 250, {
      route: "/health",
    });

    const text = metrics.render();
    expect(text).toContain(
      'backend_http_requests_total{method="GET",route="/health",status="200"} 1'
    );
    expect(text).toContain(
      'backend_http_request_duration_ms_bucket{le="10",route="/health"} 0'
    );
    expect(text).toContain(
      'backend_http_request_duration_ms_bucket{le="+Inf",route="/health"} 2'
    );
    expect(text).toContain(
      'backend_http_request_duration_ms_count{route="/health"} 2'
    );
  });

  it("escapes label values so a path cannot inject Prometheus syntax", () => {
    const metrics = createMetrics();
    metrics.inc("probe_total", { route: 'a"} evil 1\n' });
    const text = metrics.render();
    expect(text).not.toContain('route="a"} evil');
    expect(text).toContain('\\"');
    expect(text).toContain("\\n");
  });
});

describe("GET /metrics", () => {
  it("exposes request counters without request data", async () => {
    await request(app).get("/health");
    const res = await request(app).get("/metrics");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.text).toContain("backend_http_requests_total");
    expect(res.text).toContain('route="/health"');
    expect(res.text).not.toContain(VALID_ADDRESS);
  });

  it("uses bounded route labels for unmatched paths", async () => {
    await request(app).get(`/no-such-route-${Date.now()}`);
    const res = await request(app).get("/metrics");
    expect(res.text).toContain('route="unmatched"');
    expect(res.text).not.toContain("/no-such-route-");
  });
});
