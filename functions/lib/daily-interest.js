"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getInterestPeriod = getInterestPeriod;
exports.chargeMemberInterest = chargeMemberInterest;
const firestore_1 = require("firebase-admin/firestore");
const interestAmount = 5;
const interestBlockingPaymentStatuses = new Set(["pending", "claimed", "approved"]);
const copenhagenDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit",
});
const copenhagenOffset = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Copenhagen", timeZoneName: "longOffset",
});
function copenhagenMonthStart(year, zeroBasedMonth) {
    var _a;
    const utc = Date.UTC(year, zeroBasedMonth, 1);
    const offset = (_a = copenhagenOffset.formatToParts(utc).find((part) => part.type === "timeZoneName")) === null || _a === void 0 ? void 0 : _a.value;
    const match = offset === null || offset === void 0 ? void 0 : offset.match(/^GMT\+0([12]):00$/);
    if (!match)
        throw new Error(`Unexpected Copenhagen offset: ${offset}`);
    return new Date(utc - Number(match[1]) * 60 * 60 * 1000);
}
function getInterestPeriod(now, approvedMonth) {
    var _a, _b, _c;
    const parts = copenhagenDate.formatToParts(now);
    const year = Number((_a = parts.find((part) => part.type === "year")) === null || _a === void 0 ? void 0 : _a.value);
    const month = Number((_b = parts.find((part) => part.type === "month")) === null || _b === void 0 ? void 0 : _b.value);
    const day = (_c = parts.find((part) => part.type === "day")) === null || _c === void 0 ? void 0 : _c.value;
    const previousYear = month === 1 ? year - 1 : year;
    const previousMonth = month === 1 ? 12 : month - 1;
    const chargeMonth = approvedMonth !== null && approvedMonth !== void 0 ? approvedMonth : `${previousYear}-${String(previousMonth).padStart(2, "0")}`;
    const [chargeYear, chargeMonthNumber] = chargeMonth.split("-").map(Number);
    return {
        chargedOn: `${year}-${String(month).padStart(2, "0")}-${day}`,
        month: chargeMonth,
        previousMonthStart: firestore_1.Timestamp.fromDate(copenhagenMonthStart(chargeYear, chargeMonthNumber - 1)),
        currentMonthStart: firestore_1.Timestamp.fromDate(copenhagenMonthStart(chargeYear, chargeMonthNumber)),
    };
}
async function chargeMemberInterest(db, team, seasonId, run, userId, period, approvedBy) {
    const { chargedOn, month, previousMonthStart, currentMonthStart } = period;
    const teamId = team.id;
    const chargeId = `${teamId}_${userId}_${month}_${chargedOn}`;
    const charges = team.collection("interestCharges");
    const charge = charges.doc(chargeId);
    const activity = team.collection("activityLog").doc(`interest-${chargeId}`);
    const season = team.collection("seasons").doc(seasonId);
    const member = team.collection("members").doc(userId);
    const fines = team.collection("fines").where("assignedTo", "array-contains", userId);
    const payments = team.collection("payments");
    return db.runTransaction(async (transaction) => {
        var _a, _b;
        if ((await transaction.get(charge)).exists)
            return false;
        const [currentRun, currentSeason, currentMember] = await transaction.getAll(run, season, member);
        if (currentRun.get("status") !== "approved" || currentRun.get("seasonId") !== seasonId ||
            currentRun.get("month") !== month || currentSeason.get("isActive") !== true ||
            currentMember.get("isActive") !== true ||
            !((_a = currentRun.get("candidateUserIds")) !== null && _a !== void 0 ? _a : []).includes(userId) ||
            ((_b = currentRun.get("excludedUserIds")) !== null && _b !== void 0 ? _b : []).includes(userId))
            return false;
        // Legacy daily charges used generated document IDs. An existing charge, including a removed one, still reserves its day.
        const priorCharges = await transaction.get(charges.where("userId", "==", userId).where("chargedOn", "==", chargedOn));
        if (priorCharges.docs.some((record) => record.get("seasonId") === seasonId &&
            (record.get("month") === month || record.get("month") == null)))
            return false;
        const candidates = (await transaction.get(fines)).docs
            .filter((record) => {
            const createdAt = record.get("createdAt");
            const createdAtMillis = createdAt instanceof firestore_1.Timestamp
                ? createdAt.toMillis()
                : createdAt instanceof Date
                    ? createdAt.getTime()
                    : typeof createdAt === "string"
                        ? Date.parse(createdAt)
                        : Number.NaN;
            return record.get("seasonId") === seasonId && !record.get("deletedAt") &&
                Number(record.get("amount")) > 0 &&
                createdAtMillis >= previousMonthStart.toMillis() &&
                createdAtMillis < currentMonthStart.toMillis();
        })
            .map((record) => record.id);
        if (!candidates.length)
            return false;
        const blocked = new Set();
        for (let offset = 0; offset < candidates.length; offset += 30) {
            const ids = candidates.slice(offset, offset + 30);
            const coverage = await Promise.all([
                transaction.get(payments.where("fineIds", "array-contains-any", ids)),
                transaction.get(payments.where("fineId", "in", ids)),
            ]);
            for (const snapshot of coverage) {
                for (const payment of snapshot.docs) {
                    if (payment.get("userId") !== userId || !interestBlockingPaymentStatuses.has(payment.get("status")))
                        continue;
                    const fineIds = payment.get("fineIds");
                    if (fineIds === null || fineIds === void 0 ? void 0 : fineIds.length) {
                        for (const id of fineIds)
                            blocked.add(id);
                    }
                    else {
                        const legacyFineId = payment.get("fineId");
                        if (legacyFineId)
                            blocked.add(legacyFineId);
                    }
                }
            }
        }
        const triggeringFineIds = candidates.filter((id) => !blocked.has(id));
        if (!triggeringFineIds.length)
            return false;
        const balances = await transaction.get(team.collection("userSeasonBalances")
            .where("userId", "==", userId).where("seasonId", "==", seasonId).limit(1));
        const createdAt = firestore_1.FieldValue.serverTimestamp();
        const details = { userId, amount: interestAmount, chargedOn, month, triggeringFineIds };
        transaction.create(charge, Object.assign(Object.assign({}, details), { teamId, seasonId, reason: "monthly_outstanding_fine_interest", createdAt }));
        transaction.create(activity, {
            teamId, actorId: approvedBy !== null && approvedBy !== void 0 ? approvedBy : "system", action: "interest.charged", entityType: "interestCharge",
            entityId: chargeId, metadata: details, createdAt,
        });
        if (balances.docs[0]) {
            transaction.update(balances.docs[0].ref, { interestBalance: firestore_1.FieldValue.increment(interestAmount), updatedAt: createdAt });
        }
        else if (approvedBy) {
            transaction.create(team.collection("userSeasonBalances").doc(), {
                userId, teamId, seasonId, outstandingBalance: 0, pendingBalance: 0, approvedBalance: 0,
                pendingCredit: 0, interestBalance: interestAmount, updatedAt: createdAt,
            });
        }
        if (approvedBy)
            transaction.update(run, { chargesCreated: firestore_1.FieldValue.increment(1) });
        return true;
    });
}
//# sourceMappingURL=daily-interest.js.map