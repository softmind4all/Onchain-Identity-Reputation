import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { DisputePanel } from "../src/components/DisputePanel";

const SUBJECT = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const HASH = "CD".repeat(32);

function setup(overrides: Partial<React.ComponentProps<typeof DisputePanel>> = {}) {
  const props = {
    available: true,
    disputed: false,
    defaultSubject: SUBJECT,
    onChallenge: jest.fn(),
    onResolve: jest.fn(),
    onResolveWithCorrection: jest.fn(),
    onError: jest.fn(),
    ...overrides,
  };
  render(<DisputePanel {...props} />);
  return props;
}

describe("DisputePanel", () => {
  it("reports unavailable when the contract predates disputes", () => {
    render(
      <DisputePanel
        available={false}
        disputed={null}
        defaultSubject={SUBJECT}
        onChallenge={jest.fn()}
        onResolve={jest.fn()}
        onResolveWithCorrection={jest.fn()}
        onError={jest.fn()}
      />
    );
    expect(screen.getByText(/predates the dispute workflow/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Open dispute/ })
    ).not.toBeInTheDocument();
  });

  it("opens a challenge for the trimmed subject address", async () => {
    const props = setup({ disputed: false });
    const subjectInput = screen.getByLabelText("Dispute subject address");
    fireEvent.change(subjectInput, { target: { value: `  ${SUBJECT}  ` } });
    fireEvent.click(screen.getByRole("button", { name: /Open dispute/ }));
    await waitFor(() => expect(props.onChallenge).toHaveBeenCalledWith(SUBJECT));
  });

  it("validates the subject before calling challenge", async () => {
    const props = setup({ disputed: false });
    fireEvent.change(screen.getByLabelText("Dispute subject address"), {
      target: { value: "bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Open dispute/ }));
    await waitFor(() =>
      expect(props.onError).toHaveBeenCalledWith(
        "Open reputation dispute",
        expect.stringMatching(/valid Stellar address/)
      )
    );
    expect(props.onChallenge).not.toHaveBeenCalled();
  });

  it("resolves an open dispute with the clear-signals flag", async () => {
    const props = setup({ disputed: true });
    fireEvent.click(
      screen.getByLabelText(/Clear stored oracle signals when resolving/)
    );
    fireEvent.click(screen.getByRole("button", { name: /^Resolve dispute/ }));
    await waitFor(() =>
      expect(props.onResolve).toHaveBeenCalledWith(SUBJECT, true)
    );
  });

  it("validates correction fields and passes the parsed hash", async () => {
    const props = setup({ disputed: true });
    fireEvent.change(screen.getByLabelText("Correction reason"), {
      target: { value: "  signals reviewed  " },
    });
    fireEvent.change(
      screen.getByLabelText(/Correction evidence hash/),
      { target: { value: `0x${HASH}` } }
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Resolve with correction/ })
    );
    await waitFor(() =>
      expect(props.onResolveWithCorrection).toHaveBeenCalledWith(
        SUBJECT,
        false,
        "signals reviewed",
        expect.any(Uint8Array)
      )
    );
    const evidenceHash = (props.onResolveWithCorrection as jest.Mock).mock.calls[0][3];
    expect(evidenceHash).toHaveLength(32);
    expect(evidenceHash[0]).toBe(0xcd);
  });

  it("rejects a correction without a reason or valid hash", async () => {
    const props = setup({ disputed: true });
    fireEvent.change(screen.getByLabelText(/Correction evidence hash/), {
      target: { value: HASH },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Resolve with correction/ })
    );
    await waitFor(() =>
      expect(props.onError).toHaveBeenCalledWith(
        "Resolve dispute with correction",
        expect.stringMatching(/reason is required/)
      )
    );
    (props.onError as jest.Mock).mockClear();
    fireEvent.change(screen.getByLabelText("Correction reason"), {
      target: { value: "reviewed" },
    });
    fireEvent.change(screen.getByLabelText(/Correction evidence hash/), {
      target: { value: "bad" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Resolve with correction/ })
    );
    await waitFor(() =>
      expect(props.onError).toHaveBeenCalledWith(
        "Resolve dispute with correction",
        expect.stringMatching(/64 hexadecimal characters/)
      )
    );
    expect(props.onResolveWithCorrection).not.toHaveBeenCalled();
  });

  it("disables actions that cannot succeed in the current state", () => {
    const props = setup({ disputed: true });
    expect(
      screen.getByRole("button", { name: /Open dispute/ })
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /^Resolve dispute/ })
    ).toBeEnabled();
    expect(props.onChallenge).not.toHaveBeenCalled();
  });
});
