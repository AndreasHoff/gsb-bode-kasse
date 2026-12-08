import { doc, documentId, getDoc, getDocs, query, setDoc, where, writeBatch } from "firebase/firestore";
import { activityLogCol, usersCol, userDoc } from "./refs";
import type { ActivityLog, User } from "../../types/domain";
import { db } from "../firebase";

export async function getUserProfile(userId: string): Promise<User | null> {
  const snap = await getDoc(userDoc(userId));
  return snap.exists() ? snap.data() : null;
}

export async function getUsers(): Promise<User[]> {
  const snap = await getDocs(usersCol());
  return snap.docs.map((doc) => doc.data());
}

export async function getUsersByIds(userIds: readonly string[]): Promise<User[]> {
  const ids = [...new Set(userIds)];
  const requests = [];
  for (let offset = 0; offset < ids.length; offset += 30) {
    requests.push(getDocs(query(usersCol(), where(documentId(), "in", ids.slice(offset, offset + 30)))));
  }
  const snapshots = await Promise.all(requests);
  return snapshots.flatMap((snapshot) => snapshot.docs.map((entry) => entry.data()));
}

export async function ensureUserProfile(
  input: Pick<User, "id" | "name" | "email" | "avatarUrl">,
): Promise<User> {
  const existing = await getUserProfile(input.id);

  if (existing) {
    return existing;
  }

  const user: User = {
    id: input.id,
    name: input.name,
    email: input.email,
    avatarUrl: input.avatarUrl,
    createdAt: new Date().toISOString(),
  };

  try {
    console.log("[users] Creating user profile:", { userId: user.id, email: user.email });
    await setDoc(userDoc(user.id), user);
    console.log("[users] User profile created successfully");
    return user;
  } catch (error) {
    console.error("[users] Failed to create user profile:", {
      userId: user.id,
      email: user.email,
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

/** Updates the mutable fields of a user profile (currently: name). */
export async function updateUserProfile(
  userId: string,
  updates: Pick<User, "name">,
): Promise<void> {
  await setDoc(
    userDoc(userId),
    {
      id: userId,
      name: updates.name,
    },
    { merge: true },
  );
}

/**
 * Resets the outstanding fine balance and total paid amount for all users in the database.
 * This is a destructive administrative action that resets summary totals only, preserving historical records.
 */
export async function resetUserFinancialTotals(): Promise<void> {
  console.log("Starting financial total reset process...");

  const users = await getUsers();
  if (users.length === 0) {
    console.warn("No user profiles found to reset.");
    return;
  }

  const batch = writeBatch(db);
  let count = 0;

  for (const user of users) {
    const userId = user.id;
    // Only update if the fields are not already zero, or if we want to force reset regardless.
    // For safety and completeness in an admin tool, we will always write the zero values.
    batch.set(userDoc(userId), {
      outstandingFineBalance: 0,
      totalPaidAmount: 0,
    }, { merge: true });
    count++;
  }

  await batch.commit();
  console.log(`Successfully reset financial totals for ${count} users.`);
}

/**
 * Wipes all issued fines and payment data for a team.
 * This is a destructive testing/admin action for wiping test data.
 * 
 * Soft-deletes issued fines and keeps their activity history.
 * Deletes associated payment records.
 * 
 * PRESERVES:
 * - Fine rule templates (fineRules collection)
 * - Member data
 * - Team metadata
 */
export async function wipeFineDataForTeam(teamId: string, actorId: string): Promise<{ finesDeleted: number; paymentsDeleted: number }> {
  if (!teamId) {
    throw new Error("Team ID is required");
  }

  // Import inside function to avoid circular dependencies
  const { bulkSoftDeleteFines, getFines } = await import("./fines");
  const { getPayments } = await import("./payments");
  const { paymentDoc } = await import("./refs");

  console.log(`Starting fine data wipe for team ${teamId}...`);

  // Fetch all fines and payments for this team
  const [allFines, allPayments] = await Promise.all([
    getFines(teamId),
    getPayments(teamId),
  ]);

  if (allFines.length === 0 && allPayments.length === 0) {
    console.warn("No fines or payments found to wipe.");
    return { finesDeleted: 0, paymentsDeleted: 0 };
  }

  // Delete in batches (Firestore has 500 op limit per batch)
  const MAX_OPS_PER_BATCH = 400;
  let paymentsDeleted = 0;

  const operationId = doc(activityLogCol(teamId)).id;
  const { deletedIds, errors } = await bulkSoftDeleteFines(
    teamId, allFines.map((fine) => fine.id), actorId, undefined, operationId,
  );
  if (errors.length) throw new Error("Nogle bøder kunne ikke slettes. Prøv igen.");
  const finesDeleted = deletedIds.length;

  // Hard-delete all payments
  for (let i = 0; i < allPayments.length; i += MAX_OPS_PER_BATCH) {
    const batch = writeBatch(db);
    const paymentsToDelete = allPayments.slice(i, i + MAX_OPS_PER_BATCH);

    for (const payment of paymentsToDelete) {
      const pRef = paymentDoc(teamId, payment.id);
      batch.delete(pRef);
    }

    const audit = doc(activityLogCol(teamId));
    batch.set(audit, {
      id: audit.id, teamId, actorId, action: "maintenance.bulkReset", entityType: "team", entityId: teamId,
      metadata: { operationId, phase: "payments", count: paymentsToDelete.length },
      createdAt: new Date().toISOString(),
    } satisfies ActivityLog);
    await batch.commit();
    paymentsDeleted += paymentsToDelete.length;
  }

  console.log(`Successfully wiped ${finesDeleted} fines and ${paymentsDeleted} payments for team ${teamId}.`);
  return { finesDeleted, paymentsDeleted };
}