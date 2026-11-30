import { describe, expect, it } from "vitest";
import type { Payment } from "../types/domain";
import { getClaimablePendingPayment, getPaymentStatuses, getReconcilablePayments } from "./payment-status";

describe("getPaymentStatuses", () => {
  it("shows a combined approved payment over the original unpaid fine record regardless of read order", () => {
    const unpaid: Payment = {
      id: "original", userId: "member", fineIds: ["fine-1"], amount: 30, status: "unpaid",
    };
    const approved: Payment = {
      id: "combined", userId: "member", fineIds: ["fine-1", "fine-2"],
      interestChargeIds: ["charge-1"], amount: 65, status: "approved",
    };

    for (const payments of [[unpaid, approved], [approved, unpaid]]) {
      const statuses = getPaymentStatuses(payments);
      expect(statuses.fines.get("fine-1")).toBe("approved");
      expect(statuses.fines.get("fine-2")).toBe("approved");
      expect(statuses.interestCharges.get("charge-1")).toBe("approved");
    }
  });

  it("supports legacy fine IDs and keeps a claimed payment above an unpaid record", () => {
    const statuses = getPaymentStatuses([
      { id: "claim", userId: "member", fineId: "fine-1", amount: 30, status: "claimed" },
      { id: "original", userId: "member", fineIds: ["fine-1"], amount: 30, status: "unpaid" },
    ]);
    expect(statuses.fines.get("fine-1")).toBe("claimed");
  });

  it("keeps only genuinely unpaid items in manual reconciliation", () => {
    const payments: Payment[] = [
      { id: "old", userId: "member", fineIds: ["paid-fine"], amount: 30, status: "unpaid" },
      { id: "paid", userId: "member", fineIds: ["paid-fine"], amount: 30, status: "approved" },
      { id: "open", userId: "member", fineId: "open-fine", amount: 20, status: "unpaid" },
    ];
    expect(getReconcilablePayments(payments).map((payment) => payment.id)).toEqual(["open"]);
  });

  it("does not offer a stale pending claim after approval or denial", () => {
    const pending: Payment = { id: "pending", userId: "member", fineIds: ["fine-1"], amount: 30, status: "pending" };
    expect(getClaimablePendingPayment([pending])?.id).toBe("pending");
    expect(getClaimablePendingPayment([pending, { ...pending, id: "approved", status: "approved" }])).toBeNull();
    expect(getClaimablePendingPayment([{ ...pending, status: "unpaid" }])).toBeNull();
  });
});
