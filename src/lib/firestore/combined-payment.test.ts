import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCombinedPayment } from "./payments";

const mocks = vi.hoisted(() => ({ callable: vi.fn(), register: vi.fn(), getDoc: vi.fn() }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: mocks.callable,
}));
vi.mock("firebase/firestore", () => ({ getDoc: mocks.getDoc }));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("./refs", () => ({ paymentDoc: () => "payment-reference" }));
vi.mock("./fines", () => ({ getFine: vi.fn() }));
vi.mock("./interest-charges", () => ({ getInterestCharge: vi.fn() }));
vi.mock("./balances", () => ({ updateUserSeasonBalance: vi.fn() }));

describe("combined payment registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.callable.mockReturnValue(mocks.register);
    mocks.register.mockResolvedValue({ data: { id: "payment-1" } });
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ id: "payment-1", status: "pending" }) });
  });

  it("sends the existing attempt ID and selected items to the trusted writer", async () => {
    await expect(createCombinedPayment("team-1", ["fine-1"], "member-1", 55, "member-1", ["charge-1"], "stable-attempt-id"))
      .resolves.toMatchObject({ status: "pending" });
    expect(mocks.callable).toHaveBeenCalledWith({}, "registerTeamPayment");
    expect(mocks.register).toHaveBeenCalledWith({
      teamId: "team-1", fineIds: ["fine-1"], interestChargeIds: ["charge-1"], amount: 55, attemptId: "stable-attempt-id",
    });
  });

  it("returns validation failures from the server", async () => {
    mocks.register.mockRejectedValue(new Error("Rentegebyret er allerede betalt"));
    await expect(createCombinedPayment("team-1", [], "member-1", 5, "member-1", ["charge-1"], "stable-attempt-id"))
      .rejects.toThrow(/allerede betalt/);
    expect(mocks.getDoc).not.toHaveBeenCalled();
  });
});
