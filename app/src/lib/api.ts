/**
 * Optional read-only client for the oracle API (`backend/`).
 *
 * The profile page reads the contracts directly, so it works with no backend.
 * When `NEXT_PUBLIC_API_URL` is set, the page also asks the API for its
 * reputation view and shows it next to the direct read. That gives a caller a
 * second, independent path to the same on-chain value and makes a disagreement
 * visible instead of hidden.
 *
 * The API is read-only and sends no credentials. Cross-origin access must be
 * allowed on the API side: set `CORS_ALLOWED_ORIGINS` to this app's origin.
 */

export interface ApiReputation {
  address: string;
  score: number;
  disputeStatus: "open" | "clear" | "unavailable";
  oracleCount: number;
  minOracles: number;
  maxSignalAgeSeconds: number | null;
  source: string;
}

/** The configured API base URL, or null when the backend is not configured. */
export function getApiBase(): string | null {
  const raw = process.env.NEXT_PUBLIC_API_URL;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** Read one reputation record from the oracle API. Throws on a bad response. */
export async function fetchApiReputation(
  address: string,
  { timeoutMs = 8000 }: { timeoutMs?: number } = {},
): Promise<ApiReputation> {
  const base = getApiBase();
  if (!base) throw new Error("NEXT_PUBLIC_API_URL is not set");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `${base}/v1/reputation/${encodeURIComponent(address)}`,
      { signal: controller.signal, headers: { accept: "application/json" } },
    );
    if (!res.ok) {
      throw new Error(`API returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as Partial<ApiReputation>;
    if (typeof body.score !== "number" || typeof body.oracleCount !== "number") {
      throw new Error("API returned an unexpected body");
    }
    return {
      address: body.address ?? address,
      score: body.score,
      disputeStatus: body.disputeStatus ?? "unavailable",
      oracleCount: body.oracleCount,
      minOracles: body.minOracles ?? 0,
      maxSignalAgeSeconds: body.maxSignalAgeSeconds ?? null,
      source: body.source ?? "unknown",
    };
  } finally {
    clearTimeout(timer);
  }
}
