import { jest } from "@jest/globals";
import { createAlerter } from "../src/alerting.js";

describe("createAlerter", () => {
  it("delivers structured alerts to an injected sink", async () => {
    const sink = jest.fn();
    const alert = createAlerter({ now: () => 1_000, sink });

    const sent = await alert("oracle_submission_failed", {
      severity: "critical",
      message: "submission failed",
      fields: { requestId: "req-1" },
    });

    expect(sent).toBe(true);
    expect(sink).toHaveBeenCalledWith({
      type: "oracle_submission_failed",
      severity: "critical",
      message: "submission failed",
      fields: { requestId: "req-1" },
      timestamp: new Date(1_000).toISOString(),
    });
  });

  it("de-duplicates the same type and severity within the window", async () => {
    const clock = { now: 1_000 };
    const sink = jest.fn();
    const alert = createAlerter({ now: () => clock.now, sink, dedupeMs: 5_000 });

    expect(await alert("pipeline", { severity: "warning" })).toBe(true);
    expect(await alert("pipeline", { severity: "warning" })).toBe(false);
    expect(sink).toHaveBeenCalledTimes(1);

    // A different severity is a distinct alert.
    expect(await alert("pipeline", { severity: "critical" })).toBe(true);

    clock.now += 5_000;
    expect(await alert("pipeline", { severity: "warning" })).toBe(true);
    expect(sink).toHaveBeenCalledTimes(3);
  });

  it("forgets de-duplication state on reset", async () => {
    const sink = jest.fn();
    const alert = createAlerter({ now: () => 1_000, sink });
    await alert("pipeline");
    alert.reset();
    await alert("pipeline");
    expect(sink).toHaveBeenCalledTimes(2);
  });

  it("posts JSON to the configured webhook", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({ ok: true });
    const alert = createAlerter({
      webhookUrl: "https://alerts.example/hook",
      fetchImpl,
      now: () => 2_000,
    });

    expect(await alert("test_alert", { fields: { replica: "b" } })).toBe(true);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://alerts.example/hook");
    expect(init.method).toBe("POST");
    expect(init.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toMatchObject({
      type: "test_alert",
      severity: "warning",
      fields: { replica: "b" },
    });
  });

  it("swallows webhook failures so the request path keeps working", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const alert = createAlerter({
      webhookUrl: "https://alerts.example/hook",
      fetchImpl: jest.fn().mockRejectedValue(new Error("network down")),
    });

    await expect(alert("test_alert")).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("is a no-op when neither a sink nor a webhook is configured", async () => {
    const alert = createAlerter({ webhookUrl: undefined });
    await expect(alert("test_alert")).resolves.toBe(false);
  });
});
