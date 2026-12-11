/**
 * Minimal in-process metrics registry with a Prometheus text exposition.
 *
 * Deliberately bounded: route labels come from Express route patterns, not raw
 * paths, so an attacker cannot grow memory by requesting arbitrary URLs.
 * No request bodies, headers, API keys or addresses are recorded.
 */

const DEFAULT_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];

function escapeLabel(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function labelsKey(labels) {
  const entries = Object.entries(labels ?? {}).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  if (entries.length === 0) return "";
  return `{${entries
    .map(([k, v]) => `${k}="${escapeLabel(v)}"`)
    .join(",")}}`;
}

export function createMetrics({
  routeFor = (req) => req.route?.path ?? "unmatched",
  bucketsMs = DEFAULT_BUCKETS_MS,
} = {}) {
  const counters = new Map();
  const histograms = new Map();
  const startedAt = Date.now();

  function inc(name, labels = {}, by = 1) {
    const key = `${name}${labelsKey(labels)}`;
    const current = counters.get(key) ?? { name, labels, value: 0 };
    current.value += by;
    counters.set(key, current);
  }

  function observe(name, valueMs, labels = {}) {
    const key = `${name}${labelsKey(labels)}`;
    let hist = histograms.get(key);
    if (!hist) {
      hist = {
        name,
        labels,
        buckets: bucketsMs.map((le) => ({ le, count: 0 })),
        sum: 0,
        count: 0,
      };
      histograms.set(key, hist);
    }
    hist.sum += valueMs;
    hist.count += 1;
    for (const bucket of hist.buckets) {
      if (valueMs <= bucket.le) bucket.count += 1;
    }
  }

  function middleware() {
    return (req, res, next) => {
      const start = process.hrtime.bigint();
      res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const route = routeFor(req);
        inc("backend_http_requests_total", {
          method: req.method,
          route,
          status: res.statusCode,
        });
        observe("backend_http_request_duration_ms", durationMs, { route });
      });
      next();
    };
  }

  function render() {
    const lines = [];
    lines.push("# HELP backend_uptime_seconds Process uptime in seconds.");
    lines.push("# TYPE backend_uptime_seconds gauge");
    lines.push(
      `backend_uptime_seconds ${((Date.now() - startedAt) / 1000).toFixed(3)}`
    );

    const counterNames = new Set([...counters.values()].map((c) => c.name));
    for (const name of counterNames) {
      lines.push(`# TYPE ${name} counter`);
    }
    for (const c of counters.values()) {
      lines.push(`${c.name}${labelsKey(c.labels)} ${c.value}`);
    }

    const histNames = new Set([...histograms.values()].map((h) => h.name));
    for (const name of histNames) {
      lines.push(`# TYPE ${name} histogram`);
    }
    for (const h of histograms.values()) {
      for (const bucket of h.buckets) {
        lines.push(
          `${h.name}_bucket${labelsKey({
            ...h.labels,
            le: bucket.le,
          })} ${bucket.count}`
        );
      }
      lines.push(
        `${h.name}_bucket${labelsKey({ ...h.labels, le: "+Inf" })} ${h.count}`
      );
      lines.push(`${h.name}_sum${labelsKey(h.labels)} ${h.sum.toFixed(3)}`);
      lines.push(`${h.name}_count${labelsKey(h.labels)} ${h.count}`);
    }
    return `${lines.join("\n")}\n`;
  }

  return { inc, observe, middleware, render, counters, histograms };
}
