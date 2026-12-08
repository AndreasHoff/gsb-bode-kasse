import { getFunctions, httpsCallable } from "firebase/functions";
import {
  getDocs,
  getDoc,
  doc,
  writeBatch,
  query,
  limit,
  where,
} from "firebase/firestore";
import { db } from "../firebase";
import {
  interestRunsCol,
  interestRunDoc,
  activityLogCol,
} from "./refs";
import type { InterestRun, ActivityLog } from "../../types/domain";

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
export async function approveInterestRun(teamId: string, runId: string): Promise<number> {
  const approve = httpsCallable<{ teamId: string; runId: string }, number>(getFunctions(), "approveTeamInterestRun");
  return (await approve({ teamId, runId })).data;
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
