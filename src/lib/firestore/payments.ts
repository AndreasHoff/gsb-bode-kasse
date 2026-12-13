import { stagePaymentReviewNotification } from "./notifications";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getCountFromServer, getDocs, getDoc, doc, writeBatch, query, where, onSnapshot } from "firebase/firestore";
import { auth, db } from "../firebase";
import { paymentsCol, paymentDoc, activityLogCol } from "./refs";
import type { Payment, ActivityLog } from "../../types/domain";
import { getFine } from "./fines";
import { getInterestCharge } from "./interest-charges";
import { updateUserSeasonBalance } from "./balances";
import { getReconcilablePayments } from "../payment-status";

/**
 * Helper to get fine IDs from a payment, handling backward compatibility.
 * Old payments have `fineId`, new payments have `fineIds[]`.
 */
function getFineIdsFromPayment(payment: Payment): string[] {
  if (payment.fineIds && payment.fineIds.length > 0) {
    return payment.fineIds;
  }
  if (payment.fineId) {
    return [payment.fineId];
  }
  return [];
}

/**
 * Helper to get the seasonId from a payment.
 * Tries to get it from fines first, then from interest charges.
 */
async function getSeasonIdFromPayment(
  teamId: string,
  payment: Payment,
): Promise<string> {
  if (payment.seasonId) return payment.seasonId;
  const fineIds = getFineIdsFromPayment(payment);
  
  if (fineIds.length > 0) {
    const firstFine = await getFine(teamId, fineIds[0]);
    if (firstFine) return firstFine.seasonId;
  }

  // If no fines, try interest charges
  if (payment.interestChargeIds && payment.interestChargeIds.length > 0) {
    const firstCharge = await getInterestCharge(teamId, payment.interestChargeIds[0]);
    if (firstCharge) return firstCharge.seasonId;
  }

  throw new Error("Payment has no associated fines or interest charges");
}

async function getPaymentAmountSplit(
  teamId: string,
  payment: Payment,
): Promise<{ fineAmount: number; interestAmount: number }> {
  const [fines, interestCharges] = await Promise.all([
    Promise.all(getFineIdsFromPayment(payment).map((id) => getFine(teamId, id))),
    Promise.all((payment.interestChargeIds ?? []).map((id) => getInterestCharge(teamId, id))),
  ]);
  if (fines.some((fine) => !fine) || interestCharges.some((charge) => !charge)) {
    throw new Error("Payment has a missing fine or interest charge");
  }
  const fineAmount = fines.reduce((sum, fine) => sum + (fine?.amount ?? 0), 0);
  const interestAmount = interestCharges.reduce((sum, charge) => sum + (charge?.amount ?? 0), 0);
  if (fineAmount + interestAmount !== payment.amount) {
    throw new Error("Payment amount does not match its fines and interest charges");
  }
  return { fineAmount, interestAmount };
}

export async function getPayments(teamId: string): Promise<Payment[]> {
  const snap = await getDocs(paymentsCol(teamId));
  return snap.docs.map((d) => d.data());
}

export async function getPaymentsForUser(
  teamId: string,
  userId: string,
): Promise<Payment[]> {
  const q = query(paymentsCol(teamId), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

/** Listen for status changes made by admins while the member keeps the page open. */
export function subscribeToPaymentsForUser(
  teamId: string,
  userId: string,
  onChange: (payments: Payment[]) => void,
  onError?: (error: Error) => void,
): () => void {
  const q = query(paymentsCol(teamId), where("userId", "==", userId));
  return onSnapshot(q, (snapshot) => {
    onChange(snapshot.docs.map((entry) => entry.data()));
  }, onError);
}

/**
 * Returns all payments for a team with status "pending".
 */
export async function getPendingPayments(teamId: string): Promise<Payment[]> {
  const q = query(paymentsCol(teamId), where("status", "==", "pending"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

export async function getPayment(
  teamId: string,
  paymentId: string,
): Promise<Payment | null> {
  const snap = await getDoc(paymentDoc(teamId, paymentId));
  return snap.exists() ? snap.data() : null;
}

/**
 * Creates a payment record with status "unpaid".
 * Called when a fine is assigned to a user.
 */
export async function createPayment(
  teamId: string,
  data: Omit<Payment, "id" | "status" | "initiatedAt" | "approvedAt" | "approvedBy">,
  actorId = auth.currentUser?.uid,
): Promise<Payment> {
  if (!actorId) throw new Error("Log ind for at oprette en betaling.");
  const colRef = paymentsCol(teamId);
  const docRef = doc(colRef);
  const payment: Payment = {
    id: docRef.id,
    ...data,
    status: "unpaid",
  };

  const batch = writeBatch(db);
  const audit = doc(activityLogCol(teamId));
  batch.set(docRef, payment);
  batch.set(audit, {
    id: audit.id, teamId, actorId, action: "payment.created", entityType: "payment",
    entityId: payment.id, metadata: { userId: payment.userId, amount: payment.amount },
    createdAt: new Date().toISOString(),
  } satisfies ActivityLog);
  await batch.commit();
  return payment;
}

/**
 * Transitions payment status from "unpaid" → "pending".
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance (F024).
 */
export async function initiatePayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error(`Payment ${paymentId} not found in team ${teamId}`);

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const updated: Payment = {
    ...existing,
    status: "pending",
    initiatedAt: new Date().toISOString(),
  };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.initiated",
    entityType: "payment",
    entityId: paymentId,
    metadata: {
      userId: existing.userId,
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  const { fineAmount, interestAmount } = await getPaymentAmountSplit(teamId, existing);
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      outstandingBalance: -fineAmount,
      pendingBalance: existing.amount,
      ...(interestAmount > 0 && { interestBalance: -interestAmount }),
    },
    "payment.initiated",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Creates a combined payment for multiple fines and sets status to "pending".
 * Used when a member pays multiple fines at once via MobilePay Box.
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance (F024).
 */
export async function createCombinedPayment(
  teamId: string,
  fineIds: string[],
  userId: string,
  totalAmount: number,
  actorId: string,
  interestChargeIds: string[] = [],
  attemptId = doc(paymentsCol(teamId)).id,
): Promise<Payment> {
  if (userId !== actorId) throw new Error("Du kan kun registrere din egen betaling");
  const register = httpsCallable<
    { teamId: string; fineIds: string[]; interestChargeIds: string[]; amount: number; attemptId: string },
    { id: string }
  >(getFunctions(), "registerTeamPayment");
  const result = await register({ teamId, fineIds, interestChargeIds, amount: totalAmount, attemptId });
  const payment = await getPayment(teamId, result.data.id);
  if (!payment) throw new Error("Betalingen kunne ikke hentes efter registrering.");
  return payment;
}

/**
 * Transitions payment status from "pending" → "approved".
 * Only admins may call this.
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance (F024).
 */
export async function approvePayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error("Betaling blev ikke fundet");

  // Validate payment is in pending state
  if (existing.status !== "pending") {
    throw new Error("Kan kun godkende betalinger med status 'pending'");
  }

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const updated: Payment = {
    ...existing,
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: actorId,
  };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.approved",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  // Update balance: move from pending to approved
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      pendingBalance: -existing.amount,
      approvedBalance: existing.amount,
    },
    "payment.approved",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Transitions payment status from "pending" → "disputed".
 * Only admins may call this.
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance (F024).
 */
export async function disputePayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error("Betaling blev ikke fundet");

  // Validate payment is in pending state
  if (existing.status !== "pending") {
    throw new Error("Kan kun afvise betalinger med status 'pending'");
  }

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const updated: Payment = { ...existing, status: "disputed" };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.disputed",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  const { fineAmount, interestAmount } = await getPaymentAmountSplit(teamId, existing);
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      pendingBalance: -existing.amount,
      outstandingBalance: fineAmount,
      ...(interestAmount > 0 && { interestBalance: interestAmount }),
    },
    "payment.disputed",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Returns all payments with status "approved".
 * Used for refund workflow (F015).
 */
export async function getApprovedPayments(teamId: string): Promise<Payment[]> {
  const q = query(paymentsCol(teamId), where("status", "==", "approved"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

/**
 * Returns all payments with status "unpaid" or "disputed".
 * Used for manual reconciliation workflow (F015).
 */
export async function getPaymentsForReconciliation(teamId: string): Promise<Payment[]> {
  return getReconcilablePayments(await getPayments(teamId));
}

/**
 * Refunds an approved payment: resets status to "unpaid" and clears approval fields.
 * Writes a payment.refunded ActivityLog entry atomically.
 * Updates UserSeasonBalance (F024).
 */
export async function refundPayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error(`Payment ${paymentId} not found in team ${teamId}`);

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const { approvedAt: _approvedAt, approvedBy: _approvedBy, ...rest } = existing;
  void _approvedAt;
  void _approvedBy;
  const updated: Payment = { ...rest, status: "unpaid" };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.refunded",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  const { fineAmount, interestAmount } = await getPaymentAmountSplit(teamId, existing);
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      approvedBalance: -existing.amount,
      outstandingBalance: fineAmount,
      ...(interestAmount > 0 && { interestBalance: interestAmount }),
    },
    "payment.refunded",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Manually reconciles a payment (e.g. cash paid outside MobilePay).
 * Sets status to "approved" from any non-approved state.
 * Writes a payment.reconciled ActivityLog entry atomically.
 */
export async function reconcilePayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error(`Payment ${paymentId} not found in team ${teamId}`);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const now = new Date().toISOString();
  const updated: Payment = {
    ...existing,
    status: "approved",
    approvedAt: now,
    approvedBy: actorId,
  };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.reconciled",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  // Update balance based on previous status
  const { fineAmount, interestAmount } = await getPaymentAmountSplit(teamId, existing);
  const delta =
    existing.status === "pending" || existing.status === "claimed"
      ? { pendingBalance: -existing.amount, approvedBalance: existing.amount }
      : {
          outstandingBalance: -fineAmount,
          ...(interestAmount > 0 && { interestBalance: -interestAmount }),
          approvedBalance: existing.amount,
        };

  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    delta,
    "payment.reconciled",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Returns all payments with status "claimed".
 * Used by admins to verify and approve pending payment claims.
 */
export async function getClaimedPayments(teamId: string): Promise<Payment[]> {
  const q = query(paymentsCol(teamId), where("status", "==", "claimed"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

export async function getClaimedPaymentCount(teamId: string): Promise<number> {
  const claimedPayments = query(paymentsCol(teamId), where("status", "==", "claimed"));
  const snapshot = await getCountFromServer(claimedPayments);
  return snapshot.data().count;
}

/**
 * Transitions payment status from "pending" → "claimed".
 * Called when a member clicks "Jeg har betalt" button.
 * Writes an ActivityLog entry atomically.
 * Does NOT update balance (stays in pending).
 */
export async function claimPayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error("Betaling blev ikke fundet");

  // Validate payment is in pending state
  if (existing.status !== "pending") {
    throw new Error("Kan kun gøre krav på betalinger med status 'pending'");
  }

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const now = new Date().toISOString();
  const updated: Payment = {
    ...existing,
    status: "claimed",
    initiatedAt: existing.initiatedAt, // Keep original initiation time
  };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.claimed",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId,
      claimedAt: now,
    },
    createdAt: now,
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);

  await batch.commit();
  return updated;
}

/**
 * Transitions payment status from "claimed" → "unpaid".
 * Called when an admin denies a claimed payment.
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance to move from pending back to outstanding.
 */
export async function denyPayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error("Betaling blev ikke fundet");

  // Validate payment is in claimed state
  if (existing.status !== "claimed") {
    throw new Error("Kan kun afvise betalinger med status 'claimed'");
  }

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const { approvedAt: _approvedAt, approvedBy: _approvedBy, ...rest } = existing;
  void _approvedAt;
  void _approvedBy;
  const updated: Payment = { ...rest, status: "unpaid" };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.denied",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);
  stagePaymentReviewNotification(batch, teamId, existing.userId, paymentId, logRef.id, "payment.denied", logEntry.createdAt);

  const { fineAmount, interestAmount } = await getPaymentAmountSplit(teamId, existing);
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      pendingBalance: -existing.amount,
      outstandingBalance: fineAmount,
      ...(interestAmount > 0 && { interestBalance: interestAmount }),
    },
    "payment.denied",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}

/**
 * Transitions payment status from "claimed" → "approved".
 * Only admins may call this.
 * Writes an ActivityLog entry atomically.
 * Updates UserSeasonBalance to move from pending to approved.
 */
export async function approveClaimedPayment(
  teamId: string,
  paymentId: string,
  actorId: string,
): Promise<Payment> {
  const existing = await getPayment(teamId, paymentId);
  if (!existing) throw new Error("Betaling blev ikke fundet");

  // Validate payment is in claimed state
  if (existing.status !== "claimed") {
    throw new Error("Kan kun godkende betalinger med status 'claimed'");
  }

  // Get season ID from either fines or interest charges
  const seasonId = await getSeasonIdFromPayment(teamId, existing);

  const batch = writeBatch(db);

  const pRef = paymentDoc(teamId, paymentId);
  const updated: Payment = {
    ...existing,
    status: "approved",
    approvedAt: new Date().toISOString(),
    approvedBy: actorId,
  };

  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const fineIds = getFineIdsFromPayment(existing);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "payment.approved",
    entityType: "payment",
    entityId: paymentId,
    metadata: { 
      fineIds, 
      ...(existing.interestChargeIds && existing.interestChargeIds.length > 0 && { interestChargeIds: existing.interestChargeIds }),
      amount: existing.amount, 
      userId: existing.userId 
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(pRef, { ...updated, activityId: logRef.id });
  batch.set(logRef, logEntry);
  stagePaymentReviewNotification(batch, teamId, existing.userId, paymentId, logRef.id, "payment.approved", logEntry.createdAt);

  // Update balance: move from pending to approved
  await updateUserSeasonBalance(
    existing.userId,
    teamId,
    seasonId,
    {
      pendingBalance: -existing.amount,
      approvedBalance: existing.amount,
    },
    "payment.approved",
    actorId,
    batch,
  );

  await batch.commit();
  return updated;
}
