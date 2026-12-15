import { onSnapshot, getDocs, doc, writeBatch, query, where, getDoc, runTransaction, Timestamp, increment } from "firebase/firestore";
import { db } from "../firebase";
import { interestChargesCol, interestChargeDoc, activityLogCol, paymentsCol, userSeasonBalancesCol } from "./refs";
import type { InterestCharge, ActivityLog } from "../../types/domain";

/**
 * Gets all interest charges for a specific user in a team.
 */
export async function getInterestChargesForUser(
  teamId: string,
  userId: string,
): Promise<InterestCharge[]> {
  const q = query(interestChargesCol(teamId), where("userId", "==", userId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

export function subscribeToInterestChargesForUser(
  teamId: string,
  userId: string,
  onChange: (items: InterestCharge[]) => void,
  onError: (error: Error) => void,
): () => void {
  const q = query(interestChargesCol(teamId), where("userId", "==", userId));
  return onSnapshot(q, (snapshot) => {
    onChange(snapshot.docs.map((entry) => entry.data()).filter((item) => !item.deletedAt));
  }, onError);
}

/**
 * Gets all interest charges for a team in a specific season.
 */
export async function getInterestChargesForSeason(
  teamId: string,
  seasonId: string,
): Promise<InterestCharge[]> {
  const q = query(interestChargesCol(teamId), where("seasonId", "==", seasonId));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data());
}

/**
 * Gets all interest charges for a team.
 */
export async function getInterestCharges(teamId: string): Promise<InterestCharge[]> {
  const snap = await getDocs(interestChargesCol(teamId));
  return snap.docs.map((d) => d.data());
}

/**
 * Gets a single interest charge by ID.
 */
export async function getInterestCharge(
  teamId: string,
  chargeId: string,
): Promise<InterestCharge | null> {
  const snap = await getDoc(doc(interestChargesCol(teamId), chargeId));
  return snap.exists() ? snap.data() : null;
}

/**
 * Creates an InterestCharge and writes an ActivityLog entry atomically.
 * Called by the daily Cloud Function when a member has unpaid fines from the previous month.
 */
export async function createInterestCharge(
  teamId: string,
  data: Omit<InterestCharge, "id" | "createdAt">,
): Promise<InterestCharge> {
  const batch = writeBatch(db);

  const colRef = interestChargesCol(teamId);
  const chargeRef = doc(colRef);
  const charge: InterestCharge = {
    id: chargeRef.id,
    ...data,
    createdAt: new Date().toISOString(),
  };
  batch.set(chargeRef, charge);

  // Write ActivityLog entry with system actor (Cloud Function has no user ID)
  const logColRef = activityLogCol(teamId);
  const logRef = doc(logColRef);
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId: "system",
    action: "interest.charged",
    entityType: "interestCharge",
    entityId: chargeRef.id,
    metadata: {
      userId: data.userId,
      amount: data.amount,
      month: data.month,
      chargedOn: data.chargedOn,
    },
    createdAt: new Date().toISOString(),
  };
  batch.set(logRef, logEntry);

  await batch.commit();
  return charge;
}

/**
 * Soft-deletes an InterestCharge by setting deletedAt timestamp.
 * Writes an ActivityLog entry atomically to record the deletion.
 */
export async function softDeleteInterestCharge(
  teamId: string,
  chargeId: string,
  actorId: string,
): Promise<void> {
  const chargeRef = interestChargeDoc(teamId, chargeId);
  const logRef = doc(activityLogCol(teamId));

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(chargeRef);
    if (!snapshot.exists()) {
      throw new Error(`Interest charge ${chargeId} not found in team ${teamId}`);
    }

    const charge = snapshot.data();
    if (charge.deletedAt) return;

    const [paymentSnapshot, balanceSnapshot] = await Promise.all([
      transaction.get(query(paymentsCol(teamId), where("interestChargeIds", "array-contains", chargeId))),
      transaction.get(query(
        userSeasonBalancesCol(teamId),
        where("userId", "==", charge.userId),
        where("seasonId", "==", charge.seasonId),
      )),
    ]);
    const isCoveredByPayment = paymentSnapshot.docs.some((payment) =>
      ["pending", "claimed", "approved"].includes(payment.data().status),
    );

    const deletedAt = Timestamp.now();
    transaction.update(chargeRef, { deletedAt });
    if (!isCoveredByPayment && balanceSnapshot.docs[0]) {
      transaction.update(balanceSnapshot.docs[0].ref, {
        interestBalance: increment(-charge.amount),
        updatedAt: deletedAt,
      });
    }

    const logEntry: ActivityLog = {
      id: logRef.id,
      teamId,
      actorId,
      action: "interest.deleted",
      entityType: "interestCharge",
      entityId: chargeId,
      metadata: {
        userId: charge.userId,
        amount: charge.amount,
        ...(typeof charge.chargedOn === "string" && { chargedOn: charge.chargedOn }),
        ...(typeof charge.month === "string" && { month: charge.month }),
      },
      createdAt: deletedAt.toDate().toISOString(),
    };
    transaction.set(logRef, logEntry);
  });
}
