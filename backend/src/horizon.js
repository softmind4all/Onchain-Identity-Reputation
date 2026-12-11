/**
 * Horizon client — fetches raw account data from the Stellar Horizon REST API.
 * Testnet by default; override HORIZON_URL env var for mainnet.
 *
 * Every request has a timeout and bounded retries with exponential backoff.
 * 404 is treated as "not found" rather than an error.
 */

const HORIZON_URL =
  process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";
const REQUEST_TIMEOUT_MS = Number(
  process.env.HORIZON_TIMEOUT_MS ?? 10_000
);
const MAX_RETRIES = Number(process.env.HORIZON_RETRIES ?? 3);
const PAGE_SIZE = 200;
const TX_CAP = 500;
const OPERATIONS_CAP = 200;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url, attempt = 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (res.status === 404) return null;
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < MAX_RETRIES) {
        await sleep(2 ** attempt * 250);
        return fetchJson(url, attempt + 1);
      }
      throw new Error(`Horizon error ${res.status} for ${url}`);
    }
    return res.json();
  } catch (err) {
    const isAbort = err?.name === "AbortError";
    if ((isAbort || err?.name === "TypeError") && attempt < MAX_RETRIES) {
      await sleep(2 ** attempt * 250);
      return fetchJson(url, attempt + 1);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch account details from Horizon.
 * @param {string} address - Stellar public key (G...)
 * @returns {Promise<object|null>}
 */
export async function fetchAccount(address) {
  return fetchJson(`${HORIZON_URL}/accounts/${address}`);
}

async function fetchPaginated(path, limit, maxRecords) {
  const records = [];
  let cursor = null;
  while (records.length < maxRecords) {
    const pageLimit = Math.min(PAGE_SIZE, maxRecords - records.length);
    const cursorParam = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const page = await fetchJson(
      `${HORIZON_URL}${path}?limit=${pageLimit}&order=desc${cursorParam}`
    );
    const pageRecords = page?._embedded?.records ?? [];
    records.push(...pageRecords);
    if (pageRecords.length < pageLimit) break;
    cursor = pageRecords[pageRecords.length - 1].paging_token;
    if (!cursor) break;
  }
  return records.slice(0, maxRecords);
}

/**
 * Fetch recent transactions for an account (up to 500, paginated).
 * @param {string} address
 * @returns {Promise<object[]>}
 */
export async function fetchTransactions(address) {
  return fetchPaginated(
    `/accounts/${address}/transactions`,
    PAGE_SIZE,
    TX_CAP
  );
}

/**
 * Fetch recent operations (DeFi proxy) for an account (up to 200).
 * @param {string} address
 * @returns {Promise<object[]>}
 */
export async function fetchOperations(address) {
  return fetchPaginated(
    `/accounts/${address}/operations`,
    PAGE_SIZE,
    OPERATIONS_CAP
  );
}

/**
 * Fetch the timestamp of the account's first transaction.
 *
 * Horizon accounts expose `last_modified_time`, which is not account age.
 * The first transaction's `created_at` is the closest trustworthy proxy for
 * account creation time. Returns null when the account has no transactions.
 *
 * @param {string} address
 * @returns {Promise<string|null>}
 */
export async function fetchFirstTransactionTime(address) {
  const page = await fetchJson(
    `${HORIZON_URL}/accounts/${address}/transactions?limit=1&order=asc`
  );
  const first = page?._embedded?.records?.[0];
  return first?.created_at ?? null;
}
