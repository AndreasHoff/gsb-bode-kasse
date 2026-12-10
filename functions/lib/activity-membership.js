"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.joinDefaultTeam = joinDefaultTeam;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
async function joinDefaultTeam(db, userId) {
    var _a, _b;
    const snapshot = await db.collection("teams").get();
    const normalized = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
    const team = (_b = (_a = snapshot.docs.find((entry) => normalized(entry.get("slug")) === "gsb")) !== null && _a !== void 0 ? _a : snapshot.docs.find((entry) => normalized(entry.get("name")) === "gsb")) !== null && _b !== void 0 ? _b : (snapshot.size === 1 ? snapshot.docs[0] : undefined);
    if (!team || team.get("allowSelfJoin") === false)
        return null;
    const member = team.ref.collection("members").doc(userId);
    const audit = team.ref.collection("activityLog").doc();
    return db.runTransaction(async (transaction) => {
        const current = await transaction.get(member);
        if (current.exists) {
            if (current.get("isActive") !== true)
                throw new https_1.HttpsError("permission-denied", "Dit medlemskab er ikke aktivt.");
            return { teamId: team.id };
        }
        const now = firestore_1.FieldValue.serverTimestamp();
        transaction.create(member, { userId, role: "member", isActive: true, joinedAt: now });
        transaction.create(audit, {
            teamId: team.id, actorId: userId, action: "member.added", entityType: "membership",
            entityId: userId, metadata: { userId }, createdAt: now,
        });
        return { teamId: team.id };
    });
}
//# sourceMappingURL=activity-membership.js.map