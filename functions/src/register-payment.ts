import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { Firestore, Query } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

const blockingStatuses = new Set(["pending", "claimed", "approved"]);

interface RegisterPaymentInput {
  teamId: string;
  fineIds: string[];
  interestChargeIds: string[];
  amount: number;
  attemptId: string;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 1_000 &&
    !value.includes("/") && value !== "." && value !== "..";
}

function validIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(validId) && new Set(value).size === value.length;
}

function parseInput(value: unknown): RegisterPaymentInput {
  const request = (value ?? {}) as Partial<RegisterPaymentInput>;
  if (!validId(request.teamId) || !validIds(request.fineIds) || !validIds(request.interestChargeIds) ||
      !request.fineIds.length && !request.interestChargeIds.length ||
      typeof request.amount !== "number" || !Number.isFinite(request.amount) || request.amount <= 0 ||
      typeof request.attemptId !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(request.attemptId)) {
    throw new HttpsError("invalid-argument", "Betalingen mangler gyldige oplysninger.");
  }
  return request as RegisterPaymentInput;
}

export async function registerPayment(db: Firestore, userId: string, value: unknown) {
  const { teamId, fineIds, interestChargeIds, amount, attemptId } = parseInput(value);
  const team = db.collection("teams").doc(teamId);
  const member = team.collection("members").doc(userId);
  const payments = team.collection("payments");
  const paymentId = `mobilepay-${createHash("sha256").update(JSON.stringify([userId, attemptId])).digest("hex")}`;
  const ref = payments.doc(paymentId);
  const audit = team.collection("activityLog").doc(paymentId);
  // Serialize overlapping selections by the same payer, including legacy payments found by a query.
  const gate = team.collection("paymentRegistrationLocks").doc(userId);

  return db.runTransaction(async (transaction) => {
    const [membership, previous] = await transaction.getAll(member, ref, gate);
    if (membership.get("isActive") !== true || !["member", "admin"].includes(membership.get("role"))) {
      throw new HttpsError("permission-denied", "Du har ikke adgang til holdet.");
    }
    if (previous.exists) {
      // The persisted attempt ID survives reload and ambiguous network failures.
      if (previous.get("amount") !== amount ||
          JSON.stringify(previous.get("fineIds") ?? []) !== JSON.stringify(fineIds) ||
          JSON.stringify(previous.get("interestChargeIds") ?? []) !== JSON.stringify(interestChargeIds)) {
        throw new HttpsError("already-exists", "Denne betalingsreference er allerede brugt.");
      }
      return { id: ref.id };
    }

    const season = (await transaction.get(team.collection("seasons").where("isActive", "==", true).limit(1))).docs[0];
    if (!season) throw new HttpsError("failed-precondition", "Ingen aktiv sæson");

    const items = await transaction.getAll(
      ...fineIds.map((id) => team.collection("fines").doc(id)),
      ...interestChargeIds.map((id) => team.collection("interestCharges").doc(id)),
    );
    let total = 0;
    let fineTotal = 0;
    let interestTotal = 0;
    for (const [index, item] of items.entries()) {
      if (!item.exists || item.get("deletedAt")) {
        throw new HttpsError("failed-precondition", "En eller flere bøder eller rentegebyrer findes ikke længere.");
      }
      const fine = index < fineIds.length;
      const ownerMatches = fine ? (item.get("assignedTo") ?? []).includes(userId) : item.get("userId") === userId;
      if (!ownerMatches) throw new HttpsError("permission-denied", "Du kan kun betale dine egne bøder og rentegebyrer.");
      if (fine && item.get("seasonId") !== season.id) {
        throw new HttpsError("failed-precondition", "Alle bøder skal tilhøre den aktive sæson.");
      }
      const itemAmount: unknown = item.get("amount");
      if (typeof itemAmount !== "number" || !Number.isFinite(itemAmount) || itemAmount < 0) {
        throw new HttpsError("failed-precondition", "En bøde eller et rentegebyr mangler et gyldigt beløb.");
      }
      total += itemAmount;
      if (fine) fineTotal += itemAmount;
      else interestTotal += itemAmount;
    }
    if (total !== amount) {
      throw new HttpsError("failed-precondition", "Beløbet matcher ikke bødernes og rentegebyrernes samlede værdi.");
    }

    const selections: Query[] = [];
    for (let offset = 0; offset < fineIds.length; offset += 30) {
      const ids = fineIds.slice(offset, offset + 30);
      selections.push(payments.where("fineIds", "array-contains-any", ids), payments.where("fineId", "in", ids));
    }
    for (let offset = 0; offset < interestChargeIds.length; offset += 30) {
      selections.push(payments.where("interestChargeIds", "array-contains-any", interestChargeIds.slice(offset, offset + 30)));
    }
    const matches = await Promise.all(selections.map((selection) => transaction.get(selection)));
    const blocking = matches.flatMap((result) => result.docs).filter((record) =>
      record.get("userId") === userId && blockingStatuses.has(record.get("status")));
    if (blocking.some((record) => record.get("status") === "approved")) {
      throw new HttpsError("failed-precondition", "En eller flere af de valgte bøder eller rentegebyrer er allerede betalt");
    }
    if (blocking.length) throw new HttpsError("already-exists", "En betaling for disse bøder eller rentegebyrer er allerede i gang");

    const balance = (await transaction.get(team.collection("userSeasonBalances")
      .where("userId", "==", userId).where("seasonId", "==", season.id).limit(1))).docs[0];
    const now = FieldValue.serverTimestamp();
    const coverage = { fineIds, ...(interestChargeIds.length && { interestChargeIds }) };
    transaction.set(gate, { updatedAt: now });
    transaction.create(ref, {
      ...coverage, userId, amount, seasonId: season.id, status: "pending", initiatedAt: now, activityId: audit.id,
    });
    transaction.create(audit, {
      teamId, actorId: userId, action: "payment.initiated", entityType: "payment", entityId: ref.id,
      metadata: { ...coverage, userId, amount }, createdAt: now,
    });

    const delta = {
      outstandingBalance: -fineTotal,
      pendingBalance: amount,
      ...(interestTotal > 0 && { interestBalance: -interestTotal }),
    };
    const balanceRef = balance?.ref ?? team.collection("userSeasonBalances").doc();
    if (balance) {
      transaction.update(balanceRef, {
        outstandingBalance: FieldValue.increment(-fineTotal),
        pendingBalance: FieldValue.increment(amount),
        ...(interestTotal > 0 && { interestBalance: FieldValue.increment(-interestTotal) }),
        updatedAt: now,
      });
    } else {
      transaction.create(balanceRef, {
        userId,
        teamId,
        seasonId: season.id,
        ...delta,
        approvedBalance: 0,
        pendingCredit: 0,
        ...(interestTotal > 0 && { interestBalance: -interestTotal }),
        updatedAt: now,
      });
    }
    transaction.update(season.ref, {
      totalOutstanding: FieldValue.increment(-fineTotal),
      totalPendingBalance: FieldValue.increment(amount),
    });
    transaction.create(team.collection("activityLog").doc(), {
      teamId, actorId: userId, action: "balance.updated", entityType: "userSeasonBalance", entityId: balanceRef.id,
      metadata: { userId, seasonId: season.id, delta, trigger: "payment.initiated" }, createdAt: now,
    });
    return { id: ref.id };
  });
}
