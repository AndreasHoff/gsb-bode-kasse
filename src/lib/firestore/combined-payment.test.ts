import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCombinedPayment } from "./payments";
import type { Payment } from "../../types/domain";

const mocks = vi.hoisted(() => ({
  getDocs: vi.fn(), getFine: vi.fn(), getCharge: vi.fn(), getSeason: vi.fn(), updateBalance: vi.fn(),
  set: vi.fn(), commit: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  getDocs: mocks.getDocs,
  doc: (collection: string) => ({ id: collection }),
  query: (collection: string, filter: unknown) => ({ collection, filter }),
  where: (...filter: unknown[]) => filter,
  writeBatch: () => ({ set: mocks.set, commit: mocks.commit }),
}));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("./refs", () => ({ paymentsCol: () => "payments", activityLogCol: () => "activity" }));
vi.mock("./fines", () => ({ getFine: mocks.getFine }));
vi.mock("./interest-charges", () => ({ getInterestCharge: mocks.getCharge }));
vi.mock("./seasons", () => ({ getActiveSeason: mocks.getSeason }));
vi.mock("./balances", () => ({ updateUserSeasonBalance: mocks.updateBalance }));

const approve: Payment = { id: "paid", userId: "member-1", interestChargeIds: ["charge-1"], amount: 5, status: "approved" };

function snapshot(...payments: Payment[]) {
  return { docs: payments.map((payment) => ({ data: () => payment })) };
}

describe("combined payment validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDocs.mockResolvedValue(snapshot());
    mocks.getSeason.mockResolvedValue({ id: "season-1" });
    mocks.getFine.mockResolvedValue({ assignedTo: ["member-1"], amount: 50, seasonId: "season-1" });
    mocks.getCharge.mockResolvedValue({ userId: "member-1", amount: 5 });
  });

  it("queries only payment records for selected fines and interest charges", async () => {
    await expect(createCombinedPayment("team-1", ["fine-1"], "member-1", 55, "member-1", ["charge-1"]))
      .resolves.toMatchObject({ amount: 55, status: "pending" });
    expect(mocks.getDocs.mock.calls.map(([query]) => query.filter)).toEqual([
      ["fineIds", "array-contains-any", ["fine-1"]], ["fineId", "in", ["fine-1"]],
      ["interestChargeIds", "array-contains-any", ["charge-1"]],
    ]);
    expect(mocks.commit).toHaveBeenCalledTimes(1);
  });

  it.each(["approved", "claimed"] as const)("rejects interest already covered by a %s payment", async (status) => {
    mocks.getDocs.mockResolvedValue(snapshot({ ...approve, status }));
    await expect(createCombinedPayment("team-1", [], "member-1", 5, "member-1", ["charge-1"]))
      .rejects.toThrow(/allerede/);
    expect(mocks.commit).not.toHaveBeenCalled();
  });

  it("rejects deleted charges and duplicate selections before querying payment coverage", async () => {
    mocks.getCharge.mockResolvedValue({ userId: "member-1", amount: 5, deletedAt: "2026-12-07" });
    await expect(createCombinedPayment("team-1", [], "member-1", 5, "member-1", ["charge-1"]))
      .rejects.toThrow(/findes ikke længere/);
    await expect(createCombinedPayment("team-1", [], "member-1", 10, "member-1", ["charge-1", "charge-1"]))
      .rejects.toThrow(/én gang/);
    expect(mocks.getDocs).not.toHaveBeenCalled();
    expect(mocks.commit).not.toHaveBeenCalled();
  });
});
