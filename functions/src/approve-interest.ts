import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { chargeMemberInterest, getInterestPeriod } from "./daily-interest";

export async function approveInterest(db: Firestore, actorId: string, data: unknown): Promise<number> {
  const { teamId, runId } = (data ?? {}) as { teamId?: string; runId?: string };
  if (typeof teamId !== "string" || !teamId || teamId.includes("/") ||
      typeof runId !== "string" || !runId || runId.includes("/")) {
    throw new HttpsError("invalid-argument", "Rentekørslen mangler gyldige oplysninger.");
  }

  const team = db.collection("teams").doc(teamId);
  const run = team.collection("interestRuns").doc(runId);
  const member = team.collection("members").doc(actorId);
  const audit = team.collection("activityLog").doc(`interest-run-approved-${runId}`);
  const now = Timestamp.now();
  const approval = await db.runTransaction(async (transaction) => {
    const [membership, current] = await transaction.getAll(member, run);
    if (membership.get("isActive") !== true || membership.get("role") !== "admin") {
      throw new HttpsError("permission-denied", "Kun en administrator kan godkende rentekørslen.");
    }
    if (!current.exists) throw new HttpsError("not-found", "Rentekørslen findes ikke længere.");
    const status = current.get("status");
    if (status === "skipped") throw new HttpsError("failed-precondition", "Rentekørslen er sprunget over.");
    const month: unknown = current.get("month");
    const seasonId: unknown = current.get("seasonId");
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
        typeof seasonId !== "string" || !seasonId || seasonId.includes("/")) {
      throw new HttpsError("failed-precondition", "Rentekørslen mangler sæson eller måned.");
    }
    const candidateIds = current.get("candidateUserIds") as string[] | undefined;
    const excludedIds = new Set((current.get("excludedUserIds") as string[] | undefined) ?? []);
    const candidates = [...new Set(candidateIds ?? [])].filter((id) => !excludedIds.has(id));
    if (status === "approved") {
      const wasStarted = current.get("initialChargeAt") as Timestamp | undefined;
      // Runs approved before this workflow already had their initial charges processed.
      if (!wasStarted) return null;
      return { started: wasStarted, month, seasonId, candidates, approvedBy: current.get("approvedBy") as string };
    }
    if (status !== "pending_review") throw new HttpsError("failed-precondition", "Rentekørslen afventer ikke godkendelse.");
    const season = await transaction.get(team.collection("seasons").doc(seasonId));
    if (season.get("isActive") !== true) throw new HttpsError("failed-precondition", "Rentekørslens sæson er ikke aktiv.");
    transaction.update(run, { status: "approved", approvedBy: actorId, approvedAt: now, initialChargeAt: now, chargesCreated: 0 });
    transaction.create(audit, {
      teamId, actorId, action: "interest.run.approved", entityType: "interestRun", entityId: runId,
      metadata: { month }, createdAt: FieldValue.serverTimestamp(),
    });
    return { started: now, month, seasonId, candidates, approvedBy: actorId };
  });

  if (approval) {
    const period = getInterestPeriod(approval.started.toDate(), approval.month);
    // Each charge and its activity record commit together. Retrying an interrupted run resumes the original date.
    for (const id of approval.candidates) {
      await chargeMemberInterest(db, team, approval.seasonId, run, id, period, approval.approvedBy);
    }
  }
  return ((await run.get()).get("chargesCreated") as number | undefined) ?? 0;
}
