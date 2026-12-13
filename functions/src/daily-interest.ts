import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";

const interestAmount = 5;
const interestBlockingPaymentStatuses = new Set(["pending", "claimed", "approved"]);
const copenhagenDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Copenhagen", year: "numeric", month: "2-digit", day: "2-digit",
});
const copenhagenOffset = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Copenhagen", timeZoneName: "longOffset",
});

function copenhagenMonthStart(year: number, zeroBasedMonth: number) {
  const utc = Date.UTC(year, zeroBasedMonth, 1);
  const offset = copenhagenOffset.formatToParts(utc).find((part) => part.type === "timeZoneName")?.value;
  const match = offset?.match(/^GMT\+0([12]):00$/);
  if (!match) throw new Error(`Unexpected Copenhagen offset: ${offset}`);
  return new Date(utc - Number(match[1]) * 60 * 60 * 1000);
}

export function getInterestPeriod(now: Date, approvedMonth?: string) {
  const parts = copenhagenDate.formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = parts.find((part) => part.type === "day")?.value;
  const previousYear = month === 1 ? year - 1 : year;
  const previousMonth = month === 1 ? 12 : month - 1;
  const chargeMonth = approvedMonth ?? `${previousYear}-${String(previousMonth).padStart(2, "0")}`;
  const [chargeYear, chargeMonthNumber] = chargeMonth.split("-").map(Number);
  return {
    chargedOn: `${year}-${String(month).padStart(2, "0")}-${day}`,
    month: chargeMonth,
    previousMonthStart: Timestamp.fromDate(copenhagenMonthStart(chargeYear, chargeMonthNumber - 1)),
    currentMonthStart: Timestamp.fromDate(copenhagenMonthStart(chargeYear, chargeMonthNumber)),
  };
}

export async function chargeMemberInterest(
  db: Firestore,
  team: DocumentReference,
  seasonId: string,
  run: DocumentReference,
  userId: string,
  period: ReturnType<typeof getInterestPeriod>,
  approvedBy?: string,
): Promise<boolean> {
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
    if ((await transaction.get(charge)).exists) return false;

    const [currentRun, currentSeason, currentMember] = await transaction.getAll(run, season, member);
    if (currentRun.get("status") !== "approved" || currentRun.get("seasonId") !== seasonId ||
      currentRun.get("month") !== month || currentSeason.get("isActive") !== true ||
      currentMember.get("isActive") !== true ||
      !((currentRun.get("candidateUserIds") as string[] | undefined) ?? []).includes(userId) ||
      ((currentRun.get("excludedUserIds") as string[] | undefined) ?? []).includes(userId)) return false;

    // Legacy daily charges used generated document IDs. An existing charge, including a removed one, still reserves its day.
    const priorCharges = await transaction.get(charges.where("userId", "==", userId).where("chargedOn", "==", chargedOn));
    if (priorCharges.docs.some((record) => record.get("seasonId") === seasonId &&
      (record.get("month") === month || record.get("month") == null))) return false;

    const candidates = (await transaction.get(fines)).docs
      .filter((record) => {
        const createdAt = record.get("createdAt") as Timestamp | Date | string | undefined;
        const createdAtMillis = createdAt instanceof Timestamp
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
    if (!candidates.length) return false;

    const blocked = new Set<string>();
    for (let offset = 0; offset < candidates.length; offset += 30) {
      const ids = candidates.slice(offset, offset + 30);
      const coverage = await Promise.all([
        transaction.get(payments.where("fineIds", "array-contains-any", ids)),
        transaction.get(payments.where("fineId", "in", ids)),
      ]);
      for (const snapshot of coverage) {
        for (const payment of snapshot.docs) {
          if (payment.get("userId") !== userId || !interestBlockingPaymentStatuses.has(payment.get("status"))) continue;
          const fineIds = payment.get("fineIds") as string[] | undefined;
          if (fineIds?.length) {
            for (const id of fineIds) blocked.add(id);
          } else {
            const legacyFineId = payment.get("fineId") as string | undefined;
            if (legacyFineId) blocked.add(legacyFineId);
          }
        }
      }
    }
    const triggeringFineIds = candidates.filter((id) => !blocked.has(id));
    if (!triggeringFineIds.length) return false;

    const balances = await transaction.get(team.collection("userSeasonBalances")
      .where("userId", "==", userId).where("seasonId", "==", seasonId).limit(1));
    const createdAt = FieldValue.serverTimestamp();
    const details = { userId, amount: interestAmount, chargedOn, month, triggeringFineIds };
    transaction.create(charge, { ...details, teamId, seasonId, reason: "monthly_outstanding_fine_interest", createdAt });
    transaction.create(activity, {
      teamId, actorId: approvedBy ?? "system", action: "interest.charged", entityType: "interestCharge",
      entityId: chargeId, metadata: details, createdAt,
    });
    if (balances.docs[0]) {
      transaction.update(balances.docs[0].ref, { interestBalance: FieldValue.increment(interestAmount), updatedAt: createdAt });
    } else if (approvedBy) {
      transaction.create(team.collection("userSeasonBalances").doc(), {
        userId, teamId, seasonId, outstandingBalance: 0, pendingBalance: 0, approvedBalance: 0,
        pendingCredit: 0, interestBalance: interestAmount, updatedAt: createdAt,
      });
    }
    if (approvedBy) transaction.update(run, { chargesCreated: FieldValue.increment(1) });
    return true;
  });
}
