import type { Payment, PaymentStatus } from "../types/domain";

const priority: Record<PaymentStatus, number> = {
  unpaid: 0,
  disputed: 1,
  pending: 2,
  claimed: 3,
  approved: 4,
};

/** A fine or charge can have both its original unpaid record and a later combined payment. */
export function getPaymentStatuses(payments: Payment[]): {
  fines: Map<string, PaymentStatus>;
  interestCharges: Map<string, PaymentStatus>;
} {
  const fines = new Map<string, PaymentStatus>();
  const interestCharges = new Map<string, PaymentStatus>();

  for (const payment of payments) {
    const fineIds = payment.fineIds?.length ? payment.fineIds : payment.fineId ? [payment.fineId] : [];
    for (const id of fineIds) {
      if (priority[payment.status] > priority[fines.get(id) ?? "unpaid"]) {
        fines.set(id, payment.status);
      }
    }
    for (const id of payment.interestChargeIds ?? []) {
      if (priority[payment.status] > priority[interestCharges.get(id) ?? "unpaid"]) {
        interestCharges.set(id, payment.status);
      }
    }
  }

  return { fines, interestCharges };
}

/** Hide original unpaid records once their fine or charge is in another payment. */
export function getReconcilablePayments(payments: Payment[]): Payment[] {
  const statuses = getPaymentStatuses(payments);
  return payments.filter((payment) => {
    if (payment.status !== "unpaid" && payment.status !== "disputed") return false;
    const fineIds = payment.fineIds?.length ? payment.fineIds : payment.fineId ? [payment.fineId] : [];
    const itemStatuses = [
      ...fineIds.map((id) => statuses.fines.get(id)),
      ...(payment.interestChargeIds ?? []).map((id) => statuses.interestCharges.get(id)),
    ];
    return itemStatuses.length > 0 && itemStatuses.every((status) => status === undefined || status === "unpaid" || status === "disputed");
  });
}

/** Return a pending payment only while all of its items still await a claim. */
export function getClaimablePendingPayment(payments: Payment[]): Payment | null {
  const statuses = getPaymentStatuses(payments);
  return payments.find((payment) => {
    if (payment.status !== "pending") return false;
    const fineIds = payment.fineIds?.length ? payment.fineIds : payment.fineId ? [payment.fineId] : [];
    const itemStatuses = [
      ...fineIds.map((id) => statuses.fines.get(id)),
      ...(payment.interestChargeIds ?? []).map((id) => statuses.interestCharges.get(id)),
    ];
    return itemStatuses.length > 0 && itemStatuses.every((status) => status === "pending");
  }) ?? null;
}
