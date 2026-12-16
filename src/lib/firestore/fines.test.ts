import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fine } from "../../types/domain";

// Hoist all mocks
const mocks = vi.hoisted(() => {
  const mockBatch = {
    set: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  };

  return {
    mockBatch,
    mockDoc: vi.fn(() => ({ id: `mock-${Math.random()}` })),
    mockGetDoc: vi.fn(),
    getDecemberFineEnabled: vi.fn().mockResolvedValue(false),
    getOrCreateUserSeasonBalance: vi.fn(),
    updateUserSeasonBalance: vi.fn(),
    applySeasonDeltas: vi.fn(),
    mockWriteBatch: vi.fn(() => mockBatch),
    finesColMock: vi.fn((teamId: string) => ({ teamId })),
    fineDocMock: vi.fn((teamId: string, fineId: string) => ({ teamId, fineId })),
    paymentsColMock: vi.fn((teamId: string) => ({ teamId })),
    activityLogColMock: vi.fn((teamId: string) => ({ teamId })),
    getActiveSeasonMock: vi.fn().mockResolvedValue({
      id: "season-1",
      teamId: "team-1",
      name: "2026 Season",
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    }),
  };
});

// Mock Firestore
vi.mock("firebase/firestore", () => ({
  writeBatch: mocks.mockWriteBatch,
  doc: mocks.mockDoc,
  getDoc: mocks.mockGetDoc,
}));

vi.mock("../firebase", () => ({
  db: {},
}));

vi.mock("./refs", () => ({
  finesCol: mocks.finesColMock,
  fineDoc: mocks.fineDocMock,
  paymentsCol: mocks.paymentsColMock,
  activityLogCol: mocks.activityLogColMock,
  userSeasonBalanceDoc: (teamId: string, balanceId: string) => ({ teamId, balanceId }),
}));

vi.mock("./teams", () => ({ getDecemberFineEnabled: mocks.getDecemberFineEnabled }));

vi.mock("./seasons", () => ({
  getActiveSeason: mocks.getActiveSeasonMock,
}));

vi.mock("./balances", () => ({
  getOrCreateUserSeasonBalance: mocks.getOrCreateUserSeasonBalance,
  updateUserSeasonBalance: mocks.updateUserSeasonBalance,
  applySeasonDeltas: mocks.applySeasonDeltas,
}));

// Import after mocks are set up
import { assignFineWithPayment, bulkSoftDeleteFines, bulkRestoreFines } from "./fines";

const baseFine: Fine = {
  id: "fine-1",
  teamId: "team-1",
  seasonId: "season-1",
  fineRuleId: "rule-1",
  title: "For sent",
  amount: 50,
  assignedTo: ["user-1"],
  assignedBy: "admin-1",
  isShared: false,
  createdAt: "2026-05-01T10:00:00.000Z",
};

describe("bulkSoftDeleteFines", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes multiple fines and reports progress", async () => {
    const fine1 = { ...baseFine, id: "fine-1" };
    const fine2 = { ...baseFine, id: "fine-2" };
    const fine3 = { ...baseFine, id: "fine-3" };

    mocks.mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => fine1 })
      .mockResolvedValueOnce({ exists: () => true, data: () => fine2 })
      .mockResolvedValueOnce({ exists: () => true, data: () => fine3 });

    const progressCallback = vi.fn();

    const result = await bulkSoftDeleteFines(
      "team-1",
      ["fine-1", "fine-2", "fine-3"],
      "admin-1",
      progressCallback,
    );

    expect(result.deletedIds).toEqual(["fine-1", "fine-2", "fine-3"]);
    expect(result.errors).toEqual([]);
    expect(progressCallback).toHaveBeenCalledTimes(3);
    expect(progressCallback).toHaveBeenNthCalledWith(1, 1, 3);
    expect(progressCallback).toHaveBeenNthCalledWith(2, 2, 3);
    expect(progressCallback).toHaveBeenNthCalledWith(3, 3, 3);
    expect(mocks.mockBatch.commit).toHaveBeenCalled();
  });

  it("handles already-deleted fines", async () => {
    const deletedFine = { ...baseFine, id: "fine-1", deletedAt: "2026-05-01T12:00:00.000Z" };

    mocks.mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => deletedFine });

    const result = await bulkSoftDeleteFines("team-1", ["fine-1"], "admin-1");

    expect(result.deletedIds).toEqual([]);
    expect(result.errors).toEqual([{ fineId: "fine-1", error: "Bøde allerede slettet" }]);
  });

  it("handles missing fines", async () => {
    mocks.mockGetDoc.mockResolvedValueOnce({ exists: () => false });

    const result = await bulkSoftDeleteFines("team-1", ["fine-missing"], "admin-1");

    expect(result.deletedIds).toEqual([]);
    expect(result.errors).toEqual([{ fineId: "fine-missing", error: "Bøde ikke fundet" }]);
  });

  it("batches operations when exceeding limit", async () => {
    // Two writes per fine. The 226th fine goes into the second batch.
    const fineIds: string[] = [];
    for (let i = 0; i < 226; i++) {
      fineIds.push(`fine-${i}`);
      mocks.mockGetDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ ...baseFine, id: `fine-${i}` }),
      });
    }

    const result = await bulkSoftDeleteFines("team-1", fineIds, "admin-1");

    expect(result.deletedIds).toEqual(fineIds);
    expect(result.errors).toEqual([]);
    expect(mocks.mockBatch.commit).toHaveBeenCalledTimes(2);
  });
});

describe("bulkRestoreFines", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("restores multiple deleted fines and reports progress", async () => {
    const fine1 = { ...baseFine, id: "fine-1", deletedAt: "2026-05-01T12:00:00.000Z" };
    const fine2 = { ...baseFine, id: "fine-2", deletedAt: "2026-05-01T12:00:00.000Z" };

    mocks.mockGetDoc
      .mockResolvedValueOnce({ exists: () => true, data: () => fine1 })
      .mockResolvedValueOnce({ exists: () => true, data: () => fine2 });

    const progressCallback = vi.fn();

    const result = await bulkRestoreFines(
      "team-1",
      ["fine-1", "fine-2"],
      "admin-1",
      progressCallback,
    );

    expect(result.restoredIds).toEqual(["fine-1", "fine-2"]);
    expect(result.errors).toEqual([]);
    expect(progressCallback).toHaveBeenCalledTimes(2);
    expect(progressCallback).toHaveBeenNthCalledWith(1, 1, 2);
    expect(progressCallback).toHaveBeenNthCalledWith(2, 2, 2);
  });

  it("handles non-deleted fines", async () => {
    const activeFine = { ...baseFine, id: "fine-1" };

    mocks.mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => activeFine });

    const result = await bulkRestoreFines("team-1", ["fine-1"], "admin-1");

    expect(result.restoredIds).toEqual([]);
    expect(result.errors).toEqual([{ fineId: "fine-1", error: "Bøde ikke slettet" }]);
  });

  it("handles errors gracefully", async () => {
    mocks.mockGetDoc.mockRejectedValueOnce(new Error("Firestore error"));

    const result = await bulkRestoreFines("team-1", ["fine-1"], "admin-1");

    expect(result.restoredIds).toEqual([]);
    expect(result.errors).toEqual([{ fineId: "fine-1", error: "Firestore error" }]);
  });
});

describe("assignFineWithPayment", () => {
  const baseFineData = {
    teamId: "team-1",
    seasonId: "season-1",
    fineRuleId: "rule-1",
    title: "For sent",
    amount: 50,
    assignedTo: ["user-1"],
    assignedBy: "admin-1",
    isShared: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOrCreateUserSeasonBalance.mockImplementation(async (userId, teamId, seasonId) => ({
      id: `balance-${userId}`, userId, teamId, seasonId,
      outstandingBalance: 0, pendingBalance: 0, approvedBalance: 0, pendingCredit: 0,
    }));
    mocks.getActiveSeasonMock.mockResolvedValue({
      id: "season-1",
      teamId: "team-1",
      name: "2026 Season",
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("creates a fine with an unpaid payment and two activity log entries for a single user", async () => {
    const progressCallback = vi.fn();

    const result = await assignFineWithPayment(baseFineData, "admin-1", progressCallback);

    expect(result.fines).toHaveLength(1);
    expect(result.payments).toHaveLength(1);

    expect(result.fines[0].teamId).toBe("team-1");
    expect(result.fines[0].seasonId).toBe("season-1");
    expect(result.fines[0].title).toBe("For sent");
    expect(result.fines[0].amount).toBe(50);
    expect(result.fines[0].assignedTo).toEqual(["user-1"]);

    expect(result.payments[0].fineIds).toEqual([result.fines[0].id]);
    expect(result.payments[0].userId).toBe("user-1");
    expect(result.payments[0].amount).toBe(50);
    expect(result.payments[0].status).toBe("unpaid");

    expect(mocks.mockBatch.set).toHaveBeenCalledTimes(4); // fine, payment and their audit records
    expect(mocks.updateUserSeasonBalance).toHaveBeenCalledWith(
      "user-1", "team-1", "season-1", { outstandingBalance: 50 }, "fine.assigned", "admin-1",
      mocks.mockBatch, expect.any(Object), expect.objectContaining({ id: "balance-user-1" }),
    );
    expect(mocks.applySeasonDeltas).toHaveBeenCalledWith("team-1", "season-1", expect.any(Object), mocks.mockBatch);
    expect(mocks.mockBatch.commit).toHaveBeenCalledOnce();

    // Progress callback should be called once (1 of 1 users)
    expect(progressCallback).toHaveBeenCalledOnce();
    expect(progressCallback).toHaveBeenCalledWith(1, 1);
  });

  it("creates separate fines and payments for each user in bulk assignment", async () => {
    const data = {
      ...baseFineData,
      assignedTo: ["user-1", "user-2", "user-3"],
    };

    const result = await assignFineWithPayment(data, "admin-1");

    expect(result.fines).toHaveLength(3);
    expect(result.payments).toHaveLength(3);

    // Each fine must be assigned to exactly one user
    const assignedUsers = result.fines.map((f) => f.assignedTo[0]);
    expect(assignedUsers).toContain("user-1");
    expect(assignedUsers).toContain("user-2");
    expect(assignedUsers).toContain("user-3");

    // Each payment must belong to the corresponding fine
    for (const payment of result.payments) {
      const matchingFine = result.fines.find((f) => payment.fineIds && payment.fineIds.includes(f.id));
      expect(matchingFine).toBeDefined();
      expect(matchingFine?.assignedTo[0]).toBe(payment.userId);
    }

    // All payments start as unpaid
    expect(result.payments.every((p) => p.status === "unpaid")).toBe(true);

    // 4 ops per user × 3 users = 12 batch.set calls
    expect(mocks.mockBatch.set).toHaveBeenCalledTimes(12);
    expect(mocks.updateUserSeasonBalance).toHaveBeenCalledTimes(3);
  });

  it("doubles each new fine before credit is applied", async () => {
    mocks.getDecemberFineEnabled.mockResolvedValueOnce(true);
    mocks.getOrCreateUserSeasonBalance.mockImplementation(async (userId, teamId, seasonId) => ({
      id: `balance-${userId}`, userId, teamId, seasonId,
      outstandingBalance: 0, pendingBalance: 0, approvedBalance: 0, pendingCredit: 20,
    }));

    const result = await assignFineWithPayment(
      { ...baseFineData, assignedTo: ["user-1", "user-2"] },
      "admin-1",
    );

    expect(result.fines.map((fine) => fine.amount)).toEqual([80, 80]);
    expect(result.payments.map((payment) => payment.amount)).toEqual([80, 80]);
  });

  it("asks the admin to reconfirm if the displayed price no longer applies", async () => {
    mocks.getDecemberFineEnabled.mockResolvedValueOnce(true);

    await expect(
      assignFineWithPayment(baseFineData, "admin-1", undefined, undefined, false),
    ).rejects.toThrow("Decemberreglen er ændret");
    expect(mocks.mockWriteBatch).not.toHaveBeenCalled();
  });

  it("throws when there is no active season matching the fine's seasonId", async () => {
    mocks.getActiveSeasonMock.mockResolvedValueOnce(null);

    await expect(
      assignFineWithPayment(baseFineData, "admin-1"),
    ).rejects.toThrow("Bøden skal tildeles i en aktiv sæson");
  });

  it("throws when the fine has no target users", async () => {
    const data = { ...baseFineData, assignedTo: [] };

    await expect(
      assignFineWithPayment(data, "admin-1"),
    ).rejects.toThrow("Bøden mangler modtager");
  });

  it("writes correct activity log actions: payment.created and fine.assigned", async () => {
    await assignFineWithPayment(baseFineData, "admin-1");

    // batch.set is called 4 times: fine, payment, payment log, fine log
    const calls = mocks.mockBatch.set.mock.calls as Array<[unknown, Record<string, unknown>]>;

    // Third call is payment.created log
    expect(calls[2][1].action).toBe("payment.created");
    expect(calls[2][1].entityType).toBe("payment");
    expect(calls[2][1].actorId).toBe("admin-1");

    // Fourth call is fine.assigned log
    expect(calls[3][1].action).toBe("fine.assigned");
    expect(calls[3][1].entityType).toBe("fine");
    expect(calls[3][1].actorId).toBe("admin-1");
  });
});
