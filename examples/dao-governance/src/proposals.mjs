/**
 * MOCK governance proposals.
 *
 * This project does not implement DAO governance. These records exist only so
 * the example can show a transparent eligibility decision next to a proposal.
 * They are clearly labelled MOCK and are not read from any chain.
 */
export const MOCK_PROPOSALS = Object.freeze([
  {
    id: "MOCK-001",
    mock: true,
    title: "MOCK: Fund the community grants round",
    opensAt: 1_735_689_600, // 2025-01-01, always open for the demo
    closesAt: 1_900_000_000, // 2030-03-17
    requiredCredential: "DAO",
    minScore: 400,
  },
  {
    id: "MOCK-002",
    mock: true,
    title: "MOCK: Raise the voter reputation threshold",
    opensAt: 1_735_689_600, // 2025-01-01, always open for the demo
    closesAt: 1_900_000_000, // 2030-03-17
    requiredCredential: "DAO",
    minScore: 600,
  },
]);

export function findProposal(id) {
  return MOCK_PROPOSALS.find((proposal) => proposal.id === id) ?? null;
}
