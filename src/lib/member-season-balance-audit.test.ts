import { describe, expect, it } from "vitest";
import { auditMemberSeasonBalances } from "./member-season-balance-audit";
import type { Payment, UserSeasonBalance } from "../types/domain";

type Ledger = Parameters<typeof auditMemberSeasonBalances>[0];
const scope = { teamId: "team-1", seasonId: "season-1" };
const fine = { id: "fine-1", ...scope, amount: 50, assignedTo: ["member-1"] };
const charge = { id: "interest-1", ...scope, amount: 5, userId: "member-1" };
const unpaid: Payment = { id: "unpaid", fineId: fine.id, userId: "member-1", amount: 50, status: "unpaid" };
const combined: Payment = { id: "combined", fineIds: [fine.id], interestChargeIds: [charge.id], userId: "member-1", amount: 55, status: "claimed" };
const legacy: UserSeasonBalance = {
  id: "legacy-1",
  ...scope,
  userId: "member-1",
  outstandingBalance: 50,
  pendingBalance: 0,
  approvedBalance: 0,
  pendingCredit: 35,
  updatedAt: "2026-12-07T10:00:00Z",
};

function audit(overrides: Partial<Ledger> = {}) {
  return auditMemberSeasonBalances({
    ...scope,
    fines: [fine],
    interestCharges: [charge],
    payments: [unpaid],
    legacyBalances: [legacy],
    ...overrides,
  });
}

describe("member-season balance audit", () => {
  it("counts each item once when original and combined payments overlap", () => {
    const [claimed] = audit({ payments: [unpaid, combined] });
    expect(claimed).toMatchObject({
      schemaVersion: 1,
      fines: { outstandingBalance: 0, pendingBalance: 50, approvedBalance: 0 },
      interest: { outstandingBalance: 0, pendingBalance: 5, approvedBalance: 0 },
      pendingCredit: 35,
      ledgerMinusLegacy: { outstandingBalance: -50, pendingBalance: 55, approvedBalance: 0 },
    });
    const [approved] = audit({ payments: [unpaid, combined, { ...combined, id: "approved", status: "approved" }] });
    expect(approved.fines.approvedBalance).toBe(50);
    expect(approved.interest.approvedBalance).toBe(5);
    expect(approved.fines.pendingBalance).toBe(0);
  });

  it("keeps a legacy shared fine's payment status separate for each member", () => {
    const [first, second] = audit({
      fines: [{ ...fine, assignedTo: ["member-1", "member-2", "member-2"] }],
      payments: [{ ...unpaid, status: "approved" }],
    });
    expect(first.fines.approvedBalance).toBe(50);
    expect(second.fines.outstandingBalance).toBe(50);
    expect(second.fines.approvedBalance).toBe(0);
    expect(second.ledgerMinusLegacy).toBeNull();
  });

  it("keeps applied credits signed and excludes deleted and out-of-season items", () => {
    const [member] = audit({
      fines: [
        fine,
        { ...fine, id: "credit", amount: -35 },
        { ...fine, id: "deleted", deletedAt: legacy.updatedAt },
        { ...fine, id: "elsewhere", seasonId: "season-2" },
      ],
      interestCharges: [{ ...charge, deletedAt: legacy.updatedAt }],
      payments: [{ ...unpaid, status: "disputed" }],
    });
    expect(member.fines.outstandingBalance).toBe(15);
    expect(member.interest.outstandingBalance).toBe(0);
    expect(member.pendingCredit).toBe(35);
  });

  it("reports duplicate legacy rows without selecting a balance or carried credit", () => {
    const [member] = audit({ legacyBalances: [{ ...legacy, id: "legacy-2", pendingCredit: 5 }, legacy] });
    expect(member.legacyBalanceIds).toEqual(["legacy-1", "legacy-2"]);
    expect(member.pendingCredit).toBeNull();
    expect(member.ledgerMinusLegacy).toBeNull();
    expect(member.interest.outstandingBalance).toBe(5);
  });

  it("reports no comparison for invalid legacy balances and rejects invalid source amounts", () => {
    const [member] = audit({ legacyBalances: [{ ...legacy, pendingBalance: Number.NaN }] });
    expect(member.pendingCredit).toBeNull();
    expect(member.ledgerMinusLegacy).toBeNull();
    expect(() => audit({ fines: [{ ...fine, amount: Number.NaN }] })).toThrow(/non-numeric/);
  });
});
