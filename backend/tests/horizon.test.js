import { jest } from "@jest/globals";

const originalFetch = global.fetch;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe("Horizon client", () => {
  it("paginates transactions up to the cap", async () => {
    const firstPage = {
      _embedded: {
        records: Array.from({ length: 200 }, (_, i) => ({
          paging_token: `token-${i}`,
        })),
      },
    };
    const secondPage = {
      _embedded: {
        records: [{ paging_token: "last" }],
      },
    };
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, firstPage))
      .mockResolvedValueOnce(jsonResponse(200, secondPage));

    const { fetchTransactions } = await import("../src/horizon.js");
    const records = await fetchTransactions("GADDRESS");

    expect(records).toHaveLength(201);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls[1][0]).toContain("cursor=token-199");
  });

  it("retries a 500 response", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(500, {}))
      .mockResolvedValueOnce(
        jsonResponse(200, { _embedded: { records: [] } })
      );

    const { fetchAccount } = await import("../src/horizon.js");
    const account = await fetchAccount("GADDRESS");

    expect(account).toEqual({ _embedded: { records: [] } });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("returns null for a 404 account", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(404, {}));
    const { fetchAccount } = await import("../src/horizon.js");
    expect(await fetchAccount("GADDRESS")).toBeNull();
  });
});
