import {
  getDocs,
  getDoc,
  doc,
  writeBatch,
  query,
  limit,
  where,
  updateDoc,
} from "firebase/firestore";
import { db } from "../firebase";
import {
  interestRunsCol,
  interestRunDoc,
  interestChargesCol,
  activityLogCol,
  paymentsCol,
  finesCol,
  userSeasonBalancesCol,
} from "./refs";
import { getOrCreateUserSeasonBalance } from "./balances";
import type { InterestRun, InterestCharge, ActivityLog } from "../../types/domain";

/**
 * Gets the InterestRun for a specific team and month (YYYY-MM).
 * Returns null if none exists.
 */
export async function getInterestRunForMonth(
  teamId: string,
  month: string,
): Promise<InterestRun | null> {
  const q = query(interestRunsCol(teamId), where("month", "==", month));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].data();
}

/**
 * Gets any pending (pending_review) InterestRun for a team.
 * Returns null if none is pending.
 */
export async function getPendingInterestRunForTeam(
  teamId: string,
): Promise<InterestRun | null> {
  const q = query(interestRunsCol(teamId), where("status", "==", "pending_review"), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].data();
}

/**
 * Exempts a member from an InterestRun by adding their userId to excludedUserIds.
 * Writes an "interest.exempted" ActivityLog entry.
 */
export async function exemptMemberFromInterestRun(
  teamId: string,
  runId: string,
  userId: string,
  reason: string,
  actorId: string,
): Promise<void> {
  const runRef = interestRunDoc(teamId, runId);
  const snap = await getDoc(runRef);

  if (!snap.exists()) {
    throw new Error(`InterestRun ${runId} not found in team ${teamId}`);
  }

  const run = snap.data();
  if (run.excludedUserIds.includes(userId)) {
    return; // Already excluded — idempotent
  }

  const batch = writeBatch(db);

  const updated: InterestRun = {
    ...run,
    excludedUserIds: [...run.excludedUserIds, userId],
  };
  batch.set(runRef, updated);

  const logRef = doc(activityLogCol(teamId));
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "interest.exempted",
    entityType: "interestRun",
    entityId: runId,
    metadata: { userId, reason, month: run.month },
    createdAt: new Date().toISOString(),
  };
  batch.set(logRef, logEntry);

  await batch.commit();
}

/**
 * Approves an InterestRun: for each non-excluded candidate that still has
 * qualifying unpaid fines, creates an InterestCharge atomically.
 *
 * Returns the number of charges created.
 */
export async function approveInterestRun(
  teamId: string,
  runId: string,
  run: InterestRun,
  actorId: string,
): Promise<number> {
  // Copenhagen today date
  const todayIso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  // Fetch all payments for this team once
  const paymentsSnap = await getDocs(paymentsCol(teamId));
  const allPayments = paymentsSnap.docs.map((d) => d.data());

  const eligibleCandidates = run.candidateUserIds.filter(
    (uid) => !run.excludedUserIds.includes(uid),
  );

  let chargesCreated = 0;
  const batch = writeBatch(db);

  for (const userId of eligibleCandidates) {
    // Fetch fines for this user in the run month
    const finesSnap = await getDocs(
      query(
        finesCol(teamId),
        where("assignedTo", "array-contains", userId),
        where("seasonId", "==", run.seasonId),
      ),
    );

    // Filter: non-deleted, amount > 0, from run.month
    const qualifyingFineIds: string[] = [];
    for (const fineDoc of finesSnap.docs) {
      const fine = fineDoc.data();
      if (fine.deletedAt) continue;
      if (fine.amount <= 0) continue;

      // Check createdAt month in Copenhagen timezone
      const fineCreatedAt = new Date(fine.createdAt);
      const fineMonth = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Copenhagen",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
        .format(fineCreatedAt)
        .substring(0, 7);

      if (fineMonth !== run.month) continue;

      // Check if any payment for this fine has status pending/claimed/approved
      const fineId = fineDoc.id;
      const blockingPayment = allPayments.find((p) => {
        const fineIds: string[] = p.fineIds ?? [];
        const legacyFineId: string = p.fineId ?? "";
        const coversThisFine = fineIds.includes(fineId) || legacyFineId === fineId;
        if (!coversThisFine) return false;
        const status: string = p.status ?? "";
        return (
          status === "pending" || status === "claimed" || status === "approved"
        );
      });

      if (!blockingPayment) {
        qualifyingFineIds.push(fineId);
      }
    }

    if (qualifyingFineIds.length === 0) continue;

    // Create InterestCharge with deterministic ID
    const deterministicId = `${teamId}_${userId}_${run.month}_${todayIso}`;
    const chargeRef = doc(interestChargesCol(teamId), deterministicId);

    // Check if already exists (idempotent)
    const existingSnap = await getDoc(chargeRef);
    if (existingSnap.exists()) continue;

    const charge: InterestCharge = {
      id: deterministicId,
      userId,
      teamId,
      seasonId: run.seasonId,
      amount: 5,
      chargedOn: todayIso,
      month: run.month,
      triggeringFineIds: qualifyingFineIds,
      reason: "monthly_outstanding_fine_interest",
      createdAt: new Date().toISOString(),
    };
    batch.set(chargeRef, charge);

    // Write ActivityLog for charge
    const logRef = doc(activityLogCol(teamId));
    const logEntry: ActivityLog = {
      id: logRef.id,
      teamId,
      actorId,
      action: "interest.charged",
      entityType: "interestCharge",
      entityId: deterministicId,
      metadata: {
        userId,
        amount: 5,
        month: run.month,
        chargedOn: todayIso,
        triggeringFineIds: qualifyingFineIds,
      },
      createdAt: new Date().toISOString(),
    };
    batch.set(logRef, logEntry);

    chargesCreated++;
  }

  // Update InterestRun to approved
  const runRef = interestRunDoc(teamId, runId);
  const updatedRun: InterestRun = {
    ...run,
    status: "approved",
    chargesCreated,
    approvedBy: actorId,
    approvedAt: new Date().toISOString(),
  };
  batch.set(runRef, updatedRun);

  // Write "interest.run.approved" ActivityLog
  const runLogRef = doc(activityLogCol(teamId));
  const runLogEntry: ActivityLog = {
    id: runLogRef.id,
    teamId,
    actorId,
    action: "interest.run.approved",
    entityType: "interestRun",
    entityId: runId,
    metadata: { month: run.month, chargesCreated },
    createdAt: new Date().toISOString(),
  };
  batch.set(runLogRef, runLogEntry);

  await batch.commit();

  // Update interestBalance for each charged user (after the main batch)
  // We do this as separate updates since getOrCreateUserSeasonBalance needs to read first
  if (chargesCreated > 0) {
    for (const userId of eligibleCandidates) {
      // Check if this user actually got a charge in this run
      const deterministicId = `${teamId}_${userId}_${run.month}_${todayIso}`;
      const chargeRef = doc(interestChargesCol(teamId), deterministicId);
      const chargeSnap = await getDoc(chargeRef);
      if (!chargeSnap.exists()) continue;

      const balance = await getOrCreateUserSeasonBalance(userId, teamId, run.seasonId);
      const balancesSnap = await getDocs(
        query(
          userSeasonBalancesCol(teamId),
          where("userId", "==", userId),
          where("seasonId", "==", run.seasonId),
        ),
      );
      if (!balancesSnap.empty) {
        const balanceDoc = balancesSnap.docs[0];
        await updateDoc(balanceDoc.ref, {
          interestBalance: (balance.interestBalance ?? 0) + 5,
          updatedAt: new Date(),
        });
      }
    }
  }

  return chargesCreated;
}

/**
 * Skips an InterestRun without creating any charges.
 * Sets status to "skipped" and writes an ActivityLog entry.
 */
export async function skipInterestRun(
  teamId: string,
  runId: string,
  actorId: string,
): Promise<void> {
  const runRef = interestRunDoc(teamId, runId);
  const snap = await getDoc(runRef);

  if (!snap.exists()) {
    throw new Error(`InterestRun ${runId} not found in team ${teamId}`);
  }

  const run = snap.data();
  const batch = writeBatch(db);

  const updated: InterestRun = {
    ...run,
    status: "skipped",
  };
  batch.set(runRef, updated);

  const logRef = doc(activityLogCol(teamId));
  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action: "interest.run.skipped",
    entityType: "interestRun",
    entityId: runId,
    metadata: { month: run.month },
    createdAt: new Date().toISOString(),
  };
  batch.set(logRef, logEntry);

  await batch.commit();
}
