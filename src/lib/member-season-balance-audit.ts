import { getPaymentStatuses } from "./payment-status";
import type { Fine, InterestCharge, Payment, PaymentStatus, UserSeasonBalance } from "../types/domain";

type Amounts = {
  outstandingBalance: number;
  pendingBalance: number;
  approvedBalance: number;
};

type Ledger = {
  teamId: string;
  seasonId: string;
  fines: Pick<Fine, "id" | "teamId" | "seasonId" | "assignedTo" | "amount" | "deletedAt">[];
  interestCharges: Pick<InterestCharge, "id" | "teamId" | "seasonId" | "userId" | "amount" | "deletedAt">[];
  payments: Payment[];
  legacyBalances: UserSeasonBalance[];
};

function emptyAmounts(): Amounts {
  return { outstandingBalance: 0, pendingBalance: 0, approvedBalance: 0 };
}

function accumulate(amounts: Amounts, amount: number, status: PaymentStatus | undefined) {
  if (!Number.isFinite(amount)) {
    throw new Error("Cannot derive a balance from a non-numeric fine or interest amount.");
  }
  if (status === "approved") {
    amounts.approvedBalance += amount;
  } else if (status === "pending" || status === "claimed") {
    amounts.pendingBalance += amount;
  } else {
    amounts.outstandingBalance += amount;
  }
}

/** Derive candidate balances without changing the ledger or choosing a legacy duplicate. */
export function auditMemberSeasonBalances(ledger: Ledger) {
  const { teamId, seasonId, fines, interestCharges, payments, legacyBalances } = ledger;
  const paymentsByUser = new Map<string, Payment[]>();
  for (const payment of payments) {
    const userPayments = paymentsByUser.get(payment.userId) ?? [];
    userPayments.push(payment);
    paymentsByUser.set(payment.userId, userPayments);
  }

  const memberAmounts = new Map<string, {
    fines: Amounts;
    interest: Amounts;
    statuses: ReturnType<typeof getPaymentStatuses>;
  }>();
  function getMember(userId: string) {
    const existing = memberAmounts.get(userId);
    if (existing) return existing;
    const member = {
      fines: emptyAmounts(),
      interest: emptyAmounts(),
      statuses: getPaymentStatuses(paymentsByUser.get(userId) ?? []),
    };
    memberAmounts.set(userId, member);
    return member;
  }

  for (const fine of fines) {
    if (fine.teamId !== teamId || fine.seasonId !== seasonId || fine.deletedAt) continue;
    for (const userId of new Set(fine.assignedTo)) {
      const member = getMember(userId);
      accumulate(member.fines, fine.amount, member.statuses.fines.get(fine.id));
    }
  }

  for (const charge of interestCharges) {
    if (charge.teamId !== teamId || charge.seasonId !== seasonId || charge.deletedAt) continue;
    const member = getMember(charge.userId);
    accumulate(member.interest, charge.amount, member.statuses.interestCharges.get(charge.id));
  }

  const legacyByUser = new Map<string, UserSeasonBalance[]>();
  for (const balance of legacyBalances) {
    if (balance.teamId !== teamId || balance.seasonId !== seasonId) continue;
    const existing = legacyByUser.get(balance.userId) ?? [];
    existing.push(balance);
    legacyByUser.set(balance.userId, existing);
  }

  const userIds = new Set([...memberAmounts.keys(), ...legacyByUser.keys()]);
  return [...userIds].sort().map((userId) => {
    const member = memberAmounts.get(userId);
    const fineAmounts = member?.fines ?? emptyAmounts();
    const interestAmounts = member?.interest ?? emptyAmounts();
    const legacy = legacyByUser.get(userId) ?? [];
    const single = legacy.length === 1 ? legacy[0] : null;
    const comparable = single && [
      single.outstandingBalance,
      single.pendingBalance,
      single.approvedBalance,
      single.pendingCredit ?? 0,
    ].every(Number.isFinite) ? single : null;
    return {
      teamId,
      seasonId,
      userId,
      schemaVersion: 1 as const,
      fines: fineAmounts,
      interest: interestAmounts,
      pendingCredit: comparable ? comparable.pendingCredit ?? 0 : null,
      legacyBalanceIds: legacy.map((balance) => balance.id).sort(),
      ledgerMinusLegacy: comparable ? {
        outstandingBalance: fineAmounts.outstandingBalance + interestAmounts.outstandingBalance - comparable.outstandingBalance,
        pendingBalance: fineAmounts.pendingBalance + interestAmounts.pendingBalance - comparable.pendingBalance,
        approvedBalance: fineAmounts.approvedBalance + interestAmounts.approvedBalance - comparable.approvedBalance,
      } : null,
    };
  });
}
