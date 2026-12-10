"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.approveInterest = approveInterest;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const daily_interest_1 = require("./daily-interest");
async function approveInterest(db, actorId, data) {
    var _a;
    const { teamId, runId } = (data !== null && data !== void 0 ? data : {});
    if (typeof teamId !== "string" || !teamId || teamId.includes("/") ||
        typeof runId !== "string" || !runId || runId.includes("/")) {
        throw new https_1.HttpsError("invalid-argument", "Rentekørslen mangler gyldige oplysninger.");
    }
    const team = db.collection("teams").doc(teamId);
    const run = team.collection("interestRuns").doc(runId);
    const member = team.collection("members").doc(actorId);
    const audit = team.collection("activityLog").doc(`interest-run-approved-${runId}`);
    const now = firestore_1.Timestamp.now();
    const approval = await db.runTransaction(async (transaction) => {
        var _a;
        const [membership, current] = await transaction.getAll(member, run);
        if (membership.get("isActive") !== true || membership.get("role") !== "admin") {
            throw new https_1.HttpsError("permission-denied", "Kun en administrator kan godkende rentekørslen.");
        }
        if (!current.exists)
            throw new https_1.HttpsError("not-found", "Rentekørslen findes ikke længere.");
        const status = current.get("status");
        if (status === "skipped")
            throw new https_1.HttpsError("failed-precondition", "Rentekørslen er sprunget over.");
        const month = current.get("month");
        const seasonId = current.get("seasonId");
        if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
            typeof seasonId !== "string" || !seasonId || seasonId.includes("/")) {
            throw new https_1.HttpsError("failed-precondition", "Rentekørslen mangler sæson eller måned.");
        }
        const candidateIds = current.get("candidateUserIds");
        const excludedIds = new Set((_a = current.get("excludedUserIds")) !== null && _a !== void 0 ? _a : []);
        const candidates = [...new Set(candidateIds !== null && candidateIds !== void 0 ? candidateIds : [])].filter((id) => !excludedIds.has(id));
        if (status === "approved") {
            const wasStarted = current.get("initialChargeAt");
            // Runs approved before this workflow already had their initial charges processed.
            if (!wasStarted)
                return null;
            return { started: wasStarted, month, seasonId, candidates, approvedBy: current.get("approvedBy") };
        }
        if (status !== "pending_review")
            throw new https_1.HttpsError("failed-precondition", "Rentekørslen afventer ikke godkendelse.");
        const season = await transaction.get(team.collection("seasons").doc(seasonId));
        if (season.get("isActive") !== true)
            throw new https_1.HttpsError("failed-precondition", "Rentekørslens sæson er ikke aktiv.");
        transaction.update(run, { status: "approved", approvedBy: actorId, approvedAt: now, initialChargeAt: now, chargesCreated: 0 });
        transaction.create(audit, {
            teamId, actorId, action: "interest.run.approved", entityType: "interestRun", entityId: runId,
            metadata: { month }, createdAt: firestore_1.FieldValue.serverTimestamp(),
        });
        return { started: now, month, seasonId, candidates, approvedBy: actorId };
    });
    if (approval) {
        const period = (0, daily_interest_1.getInterestPeriod)(approval.started.toDate(), approval.month);
        // Each charge and its activity record commit together. Retrying an interrupted run resumes the original date.
        for (const id of approval.candidates) {
            await (0, daily_interest_1.chargeMemberInterest)(db, team, approval.seasonId, run, id, period, approval.approvedBy);
        }
    }
    return (_a = (await run.get()).get("chargesCreated")) !== null && _a !== void 0 ? _a : 0;
}
//# sourceMappingURL=approve-interest.js.map