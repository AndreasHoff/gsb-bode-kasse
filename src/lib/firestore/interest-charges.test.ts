import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, type QueryDocumentSnapshot } from "firebase/firestore";
import { interestChargeConverter } from "./converters";
import { softDeleteInterestCharge } from "./interest-charges";

const transaction = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), set: vi.fn() }));

vi.mock("firebase/firestore", async (importOriginal) => {
  const firestore = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...firestore,
    getDoc: vi.fn(() => transaction.get()),
    writeBatch: vi.fn((db) => {
      const batch = firestore.writeBatch(db);
      return { set: batch.set.bind(batch), commit: vi.fn().mockResolvedValue(undefined) };
    }),
    runTransaction: vi.fn((_db, callback) => callback(transaction)),
  };
});

vi.mock("../firebase", async () => {
  const { initializeApp } = await import("firebase/app");
  const { getFirestore } = await import("firebase/firestore");
  return { db: getFirestore(initializeApp({ projectId: "demo-interest-deletion" })) };
});

const legacyCharge = {
  userId: "user-1",
  teamId: "team-1",
  seasonId: "season-1",
  amount: 5,
  chargedOn: "2026-12-03",
  reason: "daily_outstanding_fine_interest",
  createdAt: Timestamp.fromDate(new Date("2026-12-03T00:01:00Z")),
};

function mockCharge(data: Record<string, unknown>) {
  const snapshot = {
    id: "charge-1",
    exists: () => true,
    data: () => data,
  };
  transaction.get.mockResolvedValue({
    ...snapshot,
    data: () => interestChargeConverter.fromFirestore(snapshot as QueryDocumentSnapshot),
  });
}

describe("softDeleteInterestCharge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("soft-deletes a legacy scheduled charge without writing an undefined month", async () => {
    mockCharge(legacyCharge);

    await softDeleteInterestCharge("team-1", "charge-1", "admin-1");

    expect(transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: "teams/team-1/interestCharges/charge-1" }),
      { deletedAt: expect.any(Timestamp) },
    );
    expect(transaction.set).toHaveBeenCalledWith(
      expect.objectContaining({ parent: expect.objectContaining({ path: "teams/team-1/activityLog" }) }),
      expect.objectContaining({
        action: "interest.deleted",
        actorId: "admin-1",
        entityId: "charge-1",
        metadata: { userId: "user-1", amount: 5, chargedOn: legacyCharge.chargedOn },
      }),
    );
  });

  it("keeps the recorded month in the audit entry for newer charges", async () => {
    mockCharge({ ...legacyCharge, month: "2026-11" });

    await softDeleteInterestCharge("team-1", "charge-1", "admin-1");

    expect(transaction.set).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ metadata: { userId: "user-1", amount: 5, chargedOn: legacyCharge.chargedOn, month: "2026-11" } }),
    );
  });

  it("skips a charge that was already deleted without adding a duplicate audit entry", async () => {
    mockCharge({ ...legacyCharge, deletedAt: legacyCharge.createdAt });

    await softDeleteInterestCharge("team-1", "charge-1", "admin-1");

    expect(transaction.update).not.toHaveBeenCalled();
    expect(transaction.set).not.toHaveBeenCalled();
  });
});
