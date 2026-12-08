import { FieldValue } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";

export async function joinDefaultTeam(db: Firestore, userId: string): Promise<{ teamId: string } | null> {
  const snapshot = await db.collection("teams").get();
  const normalized = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : "";
  const team = snapshot.docs.find((entry) => normalized(entry.get("slug")) === "gsb") ??
    snapshot.docs.find((entry) => normalized(entry.get("name")) === "gsb") ??
    (snapshot.size === 1 ? snapshot.docs[0] : undefined);
  if (!team || team.get("allowSelfJoin") === false) return null;

  const member = team.ref.collection("members").doc(userId);
  const audit = team.ref.collection("activityLog").doc();
  return db.runTransaction(async (transaction) => {
    const current = await transaction.get(member);
    if (current.exists) {
      if (current.get("isActive") !== true) throw new HttpsError("permission-denied", "Dit medlemskab er ikke aktivt.");
      return { teamId: team.id };
    }
    const now = FieldValue.serverTimestamp();
    transaction.create(member, { userId, role: "member", isActive: true, joinedAt: now });
    transaction.create(audit, {
      teamId: team.id, actorId: userId, action: "member.added", entityType: "membership",
      entityId: userId, metadata: { userId }, createdAt: now,
    });
    return { teamId: team.id };
  });
}
