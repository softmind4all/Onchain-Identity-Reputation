/**
 * Horizon client — fetches raw account data from the Stellar Horizon REST API.
 * Testnet by default; override HORIZON_URL env var for mainnet.
 */

const HORIZON_URL = process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RETRIES = 3;

async function fetchJson(url) {
  let lastErr;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`Horizon error ${res.status}`);
      } else if (!res.ok) {
        throw new Error(`Horizon error ${res.status}`);
      } else {
        return res.json();
      }
    } catch (err) {
      lastErr = err;
      if (err?.message?.startsWith("Horizon error 4") && !err.message.includes("429")) {
        throw err;
      }
    }
    if (attempt < MAX_RETRIES - 1) {
      await new Promise((r) => setTimeout(r, 250 * 2 ** attempt));
    }
  }
  throw lastErr;
}

async function fetchPaginated(initialUrl, maxRecords) {
  const records = [];
  let nextUrl = initialUrl;

  while (nextUrl && records.length < maxRecords) {
    const data = await fetchJson(nextUrl);
    if (!data) break;
    const page = data._embedded?.records ?? [];
    if (page.length === 0) break;
    records.push(...page);
    if (page.length < 200) break;
    nextUrl = data._links?.next?.href ?? null;
  }

  return records.slice(0, maxRecords);
}

/**
 * Fetch account details from Horizon.
 * @param {string} address - Stellar public key (G...)
 * @returns {Promise<object|null>}
 */
export async function fetchAccount(address) {
  return fetchJson(`${HORIZON_URL}/accounts/${address}`);
}

/**
 * Fetch the earliest transaction timestamp as a proxy for account creation time.
 * @param {string} address
 * @returns {Promise<string|null>}
 */
export async function fetchAccountCreationTime(address) {
  const data = await fetchJson(
    `${HORIZON_URL}/accounts/${address}/transactions?limit=1&order=asc`
  );
  return data?._embedded?.records?.[0]?.created_at ?? null;
}

/**
 * Fetch recent transactions for an account (paginated up to `maxRecords`).
 * @param {string} address
 * @param {number} maxRecords
 * @returns {Promise<object[]>}
 */
export async function fetchTransactions(address, maxRecords = 500) {
  return fetchPaginated(
    `${HORIZON_URL}/accounts/${address}/transactions?limit=200&order=desc`,
    maxRecords
  );
}

/**
 * Fetch operations (DeFi interactions proxy) for an account.
 * @param {string} address
 * @param {number} maxRecords
 * @returns {Promise<object[]>}
 */
export async function fetchOperations(address, maxRecords = 200) {
  return fetchPaginated(
    `${HORIZON_URL}/accounts/${address}/operations?limit=200&order=desc`,
    maxRecords
  );
}
