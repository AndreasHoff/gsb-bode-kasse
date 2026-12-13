import { describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { chargeMemberInterest, getInterestPeriod } from "../src/daily-interest";

function record(id: string, fields: Record<string, unknown>, exists = true) {
  return { id, exists, ref: { id }, get: (field: string) => fields[field] };
}

type Query = { collection: string; id?: string; filters: [string, string, unknown][] };
function fixture(opts: { existing?: boolean; excluded?: boolean; legacy?: boolean; covered?: "legacy" | "modern" } = {}) {
  function collection(name: string, filters: Query["filters"] = []) {
    return {
      collection: name, filters,
      where: (field: string, operator: string, value: unknown) => collection(name, [...filters, [field, operator, value]]),
      limit: () => collection(name, filters),
      doc: (id = "auto") => ({ collection: name, id, filters: [] }),
    };
  }
  const season = record("season-1", { isActive: true });
  const run = record("run-1", { status: "approved", seasonId: season.id, month: "2026-11", candidateUserIds: ["member-1"], excludedUserIds: opts.excluded ? ["member-1"] : [] });
  const transaction = {
    get: vi.fn(async (query: Query) => {
      if (query.id) return { exists: Boolean(opts.existing) };
      if (query.collection === "interestCharges") {
        return { docs: opts.legacy ? [record("legacy", { seasonId: season.id, deletedAt: true })] : [] };
      }
      if (query.collection === "fines") {
        const createdAt = Timestamp.fromDate(new Date("2026-11-15T12:00:00Z"));
        return { docs: [
          record("fine-1", { amount: 50, seasonId: season.id, createdAt }),
          record("fine-2", { amount: 5, seasonId: season.id, createdAt, deletedAt: true }),
        ] };
      }
      if (query.collection === "payments" && query.filters[0]?.[0] === "fineId") {
        return { docs: [record("legacy-payment", { userId: "member-1", status: opts.covered === "legacy" ? "claimed" : "disputed", fineId: "fine-1" })] };
      }
      if (query.collection === "payments") {
        const payment = opts.covered === "modern"
          ? record("modern-payment", { userId: "member-1", status: "claimed", fineIds: ["fine-1"] })
          : record("other-member-payment", { userId: "member-2", status: "approved", fineIds: ["fine-1"] });
        return { docs: [payment] };
      }
      return { docs: [record("balance-1", {})] };
    }),
    getAll: vi.fn(async () => [run, season, record("member-1", { isActive: true })]),
    create: vi.fn(),
    update: vi.fn(),
  };
  const db = { runTransaction: vi.fn(async (runCallback) => runCallback(transaction)) } as unknown as Firestore;
  const team = { id: "team-1", collection } as unknown as DocumentReference;
  return { transaction, charge: () => chargeMemberInterest(db, team, season.id, run.ref as DocumentReference, "member-1", getInterestPeriod(new Date("2026-11-30T23:01:00Z"))) };
}

describe("daily interest", () => {
  it("calculates Copenhagen calendar boundaries across UTC midnight and summer offsets", () => {
    const january = getInterestPeriod(new Date("2026-12-31T23:01:00Z"));
    expect(january.chargedOn).toBe("2027-01-01");
    expect(january.month).toBe("2026-12");
    expect(january.currentMonthStart.toDate().toISOString()).toBe("2026-12-31T23:00:00.000Z");
    const april = getInterestPeriod(new Date("2026-03-31T22:01:00Z"));
    expect(april.month).toBe("2026-03");
    expect(april.previousMonthStart.toDate().toISOString()).toBe("2026-02-28T23:00:00.000Z");
    expect(april.currentMonthStart.toDate().toISOString()).toBe("2026-03-31T22:00:00.000Z");
  });

  it("reads only linked payments and writes the charge, activity, and existing balance in one transaction", async () => {
    const { transaction, charge } = fixture();
    await expect(charge()).resolves.toBe(true);
    expect(transaction.get.mock.calls.map(([query]) => query).filter((query) => query.collection === "payments").map((query) => query.filters)).toEqual([
      [["fineIds", "array-contains-any", ["fine-1"]]], [["fineId", "in", ["fine-1"]]],
    ]);
    expect(transaction.create).toHaveBeenNthCalledWith(1,
      expect.objectContaining({ id: "team-1_member-1_2026-11_2026-12-01" }),
      expect.objectContaining({ month: "2026-11", triggeringFineIds: ["fine-1"] }));
    expect(transaction.create).toHaveBeenNthCalledWith(2, expect.anything(), expect.objectContaining({ action: "interest.charged" }));
    expect(transaction.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    { existing: true },
    { legacy: true },
    { covered: "legacy" as const },
    { covered: "modern" as const },
    { excluded: true },
  ])("skips when ineligible or already charged: %o", async (options) => {
    const { transaction, charge } = fixture(options);
    await expect(charge()).resolves.toBe(false);
    expect(transaction.create).not.toHaveBeenCalled();
    expect(transaction.update).not.toHaveBeenCalled();
  });
});
