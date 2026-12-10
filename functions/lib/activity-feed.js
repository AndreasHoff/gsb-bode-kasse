"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildActivityRow = buildActivityRow;
exports.publishActivity = publishActivity;
exports.backfillTeamActivity = backfillTeamActivity;
const node_crypto_1 = require("node:crypto");
const firestore_1 = require("firebase-admin/firestore");
const activity_contract_1 = require("./activity-contract");
const aliases = {
    "member.joined": "member.added",
    "rule.proposed_approved": "rule.proposal_approved",
    "rule.proposed_denied": "rule.proposal_denied",
};
function object(value) {
    return typeof value === "object" && value !== null ? value : {};
}
function text(value) {
    return typeof value === "string" ? value.trim().slice(0, 160) || undefined : undefined;
}
function id(value) {
    return typeof value === "string" && value.length > 0 && !value.includes("/") &&
        ![".", ".."].includes(value) && Buffer.byteLength(value) <= 1500 ? value : undefined;
}
function ids(value) {
    return Array.isArray(value) ? [...new Set(value.map(id).filter((entry) => !!entry))] : [];
}
function timestamp(value) {
    if (value instanceof firestore_1.Timestamp)
        return value;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value))
        return;
    const milliseconds = Date.parse(value);
    return Number.isFinite(milliseconds) ? firestore_1.Timestamp.fromMillis(milliseconds) : undefined;
}
function amountValue(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function memberRole(value) {
    return value === "member" || value === "admin" ? value : undefined;
}
function isCreditAccountingEntry(entry) {
    var _a;
    const metadata = object(entry.metadata);
    return entry.action === "fine.assigned" && entry.entityType === "fine" &&
        (metadata.accountingPurpose === "tournamentCredit" ||
            (metadata.title === "Turnering kredit 🏆" && ((_a = amountValue(metadata.amount)) !== null && _a !== void 0 ? _a : 0) < 0 && !!id(metadata.paymentId)));
}
function buildActivityRow(entry, names, paymentOwner, committedAt) {
    var _a, _b, _c, _d, _e;
    if (isCreditAccountingEntry(entry))
        return null;
    const rawAction = text(entry.action);
    const action = rawAction && (Object.prototype.hasOwnProperty.call(aliases, rawAction) ? aliases[rawAction] : rawAction);
    const createdAt = committedAt !== null && committedAt !== void 0 ? committedAt : timestamp(entry.createdAt);
    const entityId = id(entry.entityId);
    if (!action || !Object.prototype.hasOwnProperty.call(activity_contract_1.activityCategories, action) || !entityId || !createdAt)
        return null;
    const canonicalAction = action;
    const category = activity_contract_1.activityCategories[canonicalAction];
    const metadata = object(entry.metadata);
    const actorId = id(entry.actorId);
    const subjects = new Set();
    if (category === "fine")
        ids(metadata.assignedTo).forEach((value) => subjects.add(value));
    const affected = (_a = id(metadata.userId)) !== null && _a !== void 0 ? _a : (category === "member" ? entityId : undefined);
    if (affected && ["fine", "payment", "interest", "member", "credit"].includes(category)) {
        subjects.add(affected);
    }
    if (category === "payment" && !subjects.size) {
        const owner = paymentOwner !== null && paymentOwner !== void 0 ? paymentOwner : (canonicalAction === "payment.initiated" || canonicalAction === "payment.claimed" ? actorId : undefined);
        if (owner && owner !== "system")
            subjects.add(owner);
    }
    const subjectIds = [...subjects];
    const memberIds = [...new Set(actorId && actorId !== "system" ? [...subjectIds, actorId] : subjectIds)];
    const title = ["fine", "rule", "season"].includes(category) ?
        text((_d = (_c = (_b = metadata.title) !== null && _b !== void 0 ? _b : metadata.proposalTitle) !== null && _c !== void 0 ? _c : metadata.name) !== null && _d !== void 0 ? _d : metadata.seasonName) : undefined;
    const recordedAmount = canonicalAction === "credit.applied" ? metadata.creditApplied :
        canonicalAction === "credit.expired" ? metadata.creditLost : metadata.amount;
    const amount = amountValue(recordedAmount);
    const previousAmount = canonicalAction === "rule.updated" ? amountValue(metadata.previousAmount) : undefined;
    const role = canonicalAction === "member.roleChanged" ? memberRole(metadata.role) : undefined;
    const previousRole = role ? memberRole(metadata.previousRole) : undefined;
    const appliedImmediately = canonicalAction === "credit.tournament_awarded" &&
        typeof metadata.appliedImmediately === "boolean" ? metadata.appliedImmediately : undefined;
    const chargedOn = typeof metadata.chargedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(metadata.chargedOn) ?
        metadata.chargedOn : undefined;
    return Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign(Object.assign({ version: 1, action: canonicalAction, category, entityId, createdAt, memberIds, subjectIds, actorName: actorId === "system" ? "Systemet" : (_e = names.get(actorId !== null && actorId !== void 0 ? actorId : "")) !== null && _e !== void 0 ? _e : "En bruger", subjectNames: subjectIds.map((value) => { var _a; return (_a = names.get(value)) !== null && _a !== void 0 ? _a : "en spiller"; }) }, (title !== undefined && { title })), (amount !== undefined && { amount })), (previousAmount !== undefined && previousAmount !== amount && { previousAmount })), (role && { role })), (previousRole && previousRole !== role && { previousRole })), (appliedImmediately !== undefined && { appliedImmediately })), (category === "interest" && chargedOn && { chargedOn }));
}
function displayName(value) {
    const name = text(value);
    return name && !name.includes("@") && !/\d{8,}/.test(name) ? name : undefined;
}
function stableId(type, value) {
    return `${type}-${(0, node_crypto_1.createHash)("sha256").update(value).digest("hex")}`;
}
function feedId(auditId, row) {
    if (row.action === "interest.charged")
        return stableId("charge", row.entityId);
    if (row.action === "rule.created")
        return stableId("rule", row.entityId);
    return stableId("audit", auditId);
}
async function publishActivity(db, teamId, snapshot, { dryRun = false, legacy = false } = {}) {
    const data = snapshot.data();
    if (!data || data.teamId !== teamId)
        return "malformed";
    const team = db.collection("teams").doc(teamId);
    const feed = team.collection("activityFeed");
    if (isCreditAccountingEntry(data)) {
        // Older versions may have projected this row already. The original audit entry stays intact.
        if (legacy && !dryRun)
            await feed.doc(stableId("audit", snapshot.id)).delete();
        return "skipped";
    }
    const committedAt = legacy ? undefined : snapshot.createTime;
    const preliminary = buildActivityRow(data, new Map(), undefined, committedAt);
    if (!preliminary) {
        return timestamp(data.createdAt) && id(data.entityId) ? "skipped" : "malformed";
    }
    const entryRef = feed.doc(feedId(snapshot.id, preliminary));
    const relatedRuleId = data.action === "rule.proposed_approved" ? id(object(data.metadata).ruleId) : undefined;
    const recoveredRuleRef = relatedRuleId ? feed.doc(stableId("rule", relatedRuleId)) : undefined;
    const [existing, recovered] = await Promise.all([entryRef.get(), recoveredRuleRef === null || recoveredRuleRef === void 0 ? void 0 : recoveredRuleRef.get()]);
    if (existing.exists && (!recoveredRuleRef || (recovered === null || recovered === void 0 ? void 0 : recovered.exists)))
        return "existing";
    let paymentOwner;
    if (legacy && preliminary.category === "payment" && !id(object(data.metadata).userId)) {
        paymentOwner = id((await team.collection("payments").doc(preliminary.entityId).get()).get("userId"));
    }
    const metadata = object(data.metadata);
    let rowData = data;
    if (legacy && preliminary.action === "fine.deleted" && metadata.reason === "member.removed" &&
        !preliminary.subjectIds.length) {
        const fine = await team.collection("fines").doc(preliminary.entityId).get();
        const deletedAt = timestamp(fine.get("deletedAt"));
        if (deletedAt === null || deletedAt === void 0 ? void 0 : deletedAt.isEqual(preliminary.createdAt)) {
            rowData = Object.assign(Object.assign({}, data), { metadata: Object.assign(Object.assign({}, metadata), { assignedTo: fine.get("assignedTo") }) });
        }
    }
    const userIds = [...new Set([
            ...preliminary.memberIds, ...ids(object(rowData.metadata).assignedTo), ...(paymentOwner ? [paymentOwner] : []),
        ])];
    const names = new Map();
    // Keep each Admin SDK read batch bounded for historical bulk assignments.
    for (let offset = 0; offset < userIds.length; offset += 100) {
        const users = await db.getAll(...userIds.slice(offset, offset + 100).map((value) => db.collection("users").doc(value)));
        for (const user of users) {
            const name = displayName(user.get("name"));
            if (name)
                names.set(user.id, name);
        }
    }
    const row = buildActivityRow(rowData, names, paymentOwner, committedAt);
    if (!row)
        return "malformed";
    // A shareable member context link requires an existing active membership.
    if (row.subjectIds.length === 1) {
        const memberId = row.subjectIds[0];
        const member = await team.collection("members").doc(memberId).get();
        if (member.get("isActive") === true)
            row.linkMemberId = memberId;
    }
    let recoveredRule = null;
    if (relatedRuleId && !(recovered === null || recovered === void 0 ? void 0 : recovered.exists)) {
        const rule = await team.collection("fineRules").doc(relatedRuleId).get();
        const ruleTime = timestamp(rule.get("createdAt"));
        if (rule.exists && rule.get("teamId") === teamId && rule.get("createdBy") === data.actorId &&
            ruleTime && Math.abs(ruleTime.toMillis() - preliminary.createdAt.toMillis()) < 60000) {
            recoveredRule = buildActivityRow(Object.assign(Object.assign({}, data), { action: "rule.created", entityId: relatedRuleId, createdAt: ruleTime, metadata: { title: rule.get("title"), amount: rule.get("amount") } }), names);
        }
    }
    if (existing.exists && !recoveredRule)
        return "existing";
    if (dryRun)
        return "published";
    await db.runTransaction(async (transaction) => {
        const [current, currentRule] = await Promise.all([
            transaction.get(entryRef),
            recoveredRuleRef && recoveredRule ? transaction.get(recoveredRuleRef) : undefined,
        ]);
        if (!current.exists)
            transaction.create(entryRef, row);
        if (recoveredRuleRef && recoveredRule && currentRule && !currentRule.exists) {
            transaction.create(recoveredRuleRef, recoveredRule);
        }
    });
    return "published";
}
async function backfillTeamActivity(db, teamId, dryRun) {
    const logs = db.collection("teams").doc(teamId).collection("activityLog");
    const counts = { published: 0, existing: 0, skipped: 0, malformed: 0 };
    const pageSize = 100;
    let previous;
    for (;;) {
        const page = logs.orderBy(firestore_1.FieldPath.documentId()).limit(pageSize);
        const snapshot = await (previous ? page.startAfter(previous) : page).get();
        for (const entry of snapshot.docs) {
            const result = await publishActivity(db, teamId, entry, { dryRun, legacy: true });
            counts[result]++;
        }
        if (snapshot.size < pageSize)
            return counts;
        previous = snapshot.docs[snapshot.size - 1];
    }
}
//# sourceMappingURL=activity-feed.js.map