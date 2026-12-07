/**
 * Structured (JSON-lines) audit logging.
 *
 * One record per line on stdout so a log shipper can index it without parsing
 * prose. Callers pass only the fields they want recorded; this module never
 * reads environment variables or request headers, so secrets cannot leak by
 * accident. In particular, never pass `x-api-key`, `ORACLE_SECRET`,
 * `ADMIN_SECRET`, or a signed transaction XDR.
 *
 * Records look like:
 * ```json
 * {"ts":"2026-12-07T12:00:00.000Z","service":"stellar-identity-oracle",
 *  "event":"oracle.submission.accepted","requestId":"...","address":"G...",
 *  "transactionHash":"...","ledger":123,"durationMs":840}
 * ```
 *
 * Logging must never break a request: a throwing sink is swallowed.
 */

const DEFAULT_SERVICE = "stellar-identity-oracle";

/**
 * @param {object} [options]
 * @param {(line: string) => void} [options.sink]
 * @param {() => number} [options.now]
 * @param {string} [options.service]
 * @returns {(event: string, fields?: object) => void}
 */
export function createAuditLogger({
  sink,
  now = Date.now,
  service = DEFAULT_SERVICE,
} = {}) {
  const write =
    sink ??
    (process.env.NODE_ENV === "test"
      ? () => {}
      : (line) => process.stdout.write(`${line}\n`));

  return function log(event, fields = {}) {
    const record = {
      ts: new Date(now()).toISOString(),
      service,
      event,
      ...fields,
    };
    try {
      write(JSON.stringify(record));
    } catch {
      // Audit logging is best-effort; a broken sink must not fail the request.
    }
  };
}
