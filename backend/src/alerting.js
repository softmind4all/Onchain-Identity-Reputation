/**
 * Operational alerting hooks.
 *
 * Two integration points are supported:
 *   - `sink(payload)` for an in-process handler (tests, log shippers, metrics);
 *   - `ALERT_WEBHOOK_URL` to POST a JSON payload to an external alerting
 *     service (Slack relay, PagerDuty proxy, etc).
 *
 * Delivery is best-effort: a failing webhook must never fail the request that
 * triggered the alert, and alerts are de-duplicated per `type:severity` for a
 * window so a sustained failure does not flood the receiver.
 *
 * Callers are responsible for what they put in `fields`. Never include API
 * keys, secrets, signed XDR, or credential documents.
 */

export function createAlerter({
  webhookUrl = process.env.ALERT_WEBHOOK_URL,
  sink,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  dedupeMs = 60_000,
  timeoutMs = 3_000,
} = {}) {
  const lastSent = new Map();

  /**
   * @param {string} type stable alert identifier
   * @param {object} [details]
   * @param {"info"|"warning"|"critical"} [details.severity]
   * @param {string} [details.message]
   * @param {object} [details.fields] non-sensitive structured context
   * @returns {Promise<boolean>} true when a delivery was attempted
   */
  async function alert(type, { severity = "warning", message, fields } = {}) {
    const current = now();
    const dedupeKey = `${type}:${severity}`;
    const previous = lastSent.get(dedupeKey);
    if (previous !== undefined && current - previous < dedupeMs) {
      return false;
    }
    lastSent.set(dedupeKey, current);

    const payload = {
      type,
      severity,
      message: message ?? type,
      fields: fields ?? {},
      timestamp: new Date(current).toISOString(),
    };

    try {
      if (sink) {
        await sink(payload);
        return true;
      }
      if (!webhookUrl || typeof fetchImpl !== "function") {
        return false;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        await fetchImpl(webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      return true;
    } catch (err) {
      // Alerting must never take the service down.
      console.error("alert delivery failed", err instanceof Error ? err.message : err);
      return false;
    }
  }

  /** Test/inspection helper: forget de-duplication state. */
  alert.reset = () => lastSent.clear();

  return alert;
}
