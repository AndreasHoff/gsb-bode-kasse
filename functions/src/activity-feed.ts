import { createHash } from "node:crypto";
import { FieldPath, Timestamp } from "firebase-admin/firestore";
import type { DocumentData, DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { activityCategories } from "./activity-contract";
import type { ActivityAction, ActivityFeedFields, ActivityMemberRole } from "./activity-contract";

type Row = ActivityFeedFields & { createdAt: Timestamp };

const aliases: Record<string, ActivityAction> = {
  "member.joined": "member.added",
  "rule.proposed_approved": "rule.proposal_approved",
  "rule.proposed_denied": "rule.proposal_denied",
};

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim().slice(0, 160) || undefined : undefined;
}

function id(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && !value.includes("/") &&
    ![".", ".."].includes(value) && Buffer.byteLength(value) <= 1500 ? value : undefined;
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.map(id).filter((entry): entry is string => !!entry))] : [];
}

function timestamp(value: unknown): Timestamp | undefined {
  if (value instanceof Timestamp) return value;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? Timestamp.fromMillis(milliseconds) : undefined;
}

function amountValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function memberRole(value: unknown): ActivityMemberRole | undefined {
  return value === "member" || value === "admin" ? value : undefined;
}

function isCreditAccountingEntry(entry: DocumentData): boolean {
  const metadata = object(entry.metadata);
  return entry.action === "fine.assigned" && entry.entityType === "fine" &&
    (metadata.accountingPurpose === "tournamentCredit" ||
      (metadata.title === "Turnering kredit 🏆" && (amountValue(metadata.amount) ?? 0) < 0 && !!id(metadata.paymentId)));
}

export function buildActivityRow(
  entry: DocumentData,
  names: ReadonlyMap<string, string>,
  paymentOwner?: string,
  committedAt?: Timestamp,
): Row | null {
  if (isCreditAccountingEntry(entry)) return null;
  const rawAction = text(entry.action);
  const action = rawAction && (Object.prototype.hasOwnProperty.call(aliases, rawAction) ? aliases[rawAction] : rawAction);
  const createdAt = committedAt ?? timestamp(entry.createdAt);
  const entityId = id(entry.entityId);
  if (!action || !Object.prototype.hasOwnProperty.call(activityCategories, action) || !entityId || !createdAt) return null;

  const canonicalAction = action as ActivityAction;
  const category = activityCategories[canonicalAction];
  const metadata = object(entry.metadata);
  const actorId = id(entry.actorId);
  const subjects = new Set<string>();
  if (category === "fine") ids(metadata.assignedTo).forEach((value) => subjects.add(value));
  const affected = id(metadata.userId) ?? (category === "member" ? entityId : undefined);
  if (affected && ["fine", "payment", "interest", "member", "credit"].includes(category)) {
    subjects.add(affected);
  }
  if (category === "payment" && !subjects.size) {
    const owner = paymentOwner ?? (
      canonicalAction === "payment.initiated" || canonicalAction === "payment.claimed" ? actorId : undefined
    );
    if (owner && owner !== "system") subjects.add(owner);
  }
  const subjectIds = [...subjects];
  const memberIds = [...new Set(actorId && actorId !== "system" ? [...subjectIds, actorId] : subjectIds)];
  const title = ["fine", "rule", "season"].includes(category) ?
    text(metadata.title ?? metadata.proposalTitle ?? metadata.name ?? metadata.seasonName) : undefined;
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

  return {
    version: 1, action: canonicalAction, category, entityId, createdAt, memberIds, subjectIds,
    actorName: actorId === "system" ? "Systemet" : names.get(actorId ?? "") ?? "En bruger",
    subjectNames: subjectIds.map((value) => names.get(value) ?? "en spiller"),
    ...(title !== undefined && { title }),
    ...(amount !== undefined && { amount }),
    ...(previousAmount !== undefined && previousAmount !== amount && { previousAmount }),
    ...(role && { role }),
    ...(previousRole && previousRole !== role && { previousRole }),
    ...(appliedImmediately !== undefined && { appliedImmediately }),
    ...(category === "interest" && chargedOn && { chargedOn }),
  };
}

function displayName(value: unknown): string | undefined {
  const name = text(value);
  return name && !name.includes("@") && !/\d{8,}/.test(name) ? name : undefined;
}

function stableId(type: string, value: string): string {
  return `${type}-${createHash("sha256").update(value).digest("hex")}`;
}

function feedId(auditId: string, row: Row): string {
  if (row.action === "interest.charged") return stableId("charge", row.entityId);
  if (row.action === "rule.created") return stableId("rule", row.entityId);
  return stableId("audit", auditId);
}

export async function publishActivity(
  db: Firestore,
  teamId: string,
  snapshot: DocumentSnapshot,
  { dryRun = false, legacy = false } = {},
): Promise<"published" | "existing" | "skipped" | "malformed"> {
  const data = snapshot.data();
  if (!data || data.teamId !== teamId) return "malformed";
  const team = db.collection("teams").doc(teamId);
  const feed = team.collection("activityFeed");
  if (isCreditAccountingEntry(data)) {
    // Older versions may have projected this row already. The original audit entry stays intact.
    if (legacy && !dryRun) await feed.doc(stableId("audit", snapshot.id)).delete();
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
  const [existing, recovered] = await Promise.all([entryRef.get(), recoveredRuleRef?.get()]);
  if (existing.exists && (!recoveredRuleRef || recovered?.exists)) return "existing";

  let paymentOwner: string | undefined;
  if (legacy && preliminary.category === "payment" && !id(object(data.metadata).userId)) {
    paymentOwner = id((await team.collection("payments").doc(preliminary.entityId).get()).get("userId"));
  }
  const metadata = object(data.metadata);
  let rowData = data;
  if (legacy && preliminary.action === "fine.deleted" && metadata.reason === "member.removed" &&
      !preliminary.subjectIds.length) {
    const fine = await team.collection("fines").doc(preliminary.entityId).get();
    const deletedAt = timestamp(fine.get("deletedAt"));
    if (deletedAt?.isEqual(preliminary.createdAt)) {
      rowData = { ...data, metadata: { ...metadata, assignedTo: fine.get("assignedTo") } };
    }
  }
  const userIds = [...new Set([
    ...preliminary.memberIds, ...ids(object(rowData.metadata).assignedTo), ...(paymentOwner ? [paymentOwner] : []),
  ])];
  const names = new Map<string, string>();
  // Keep each Admin SDK read batch bounded for historical bulk assignments.
  for (let offset = 0; offset < userIds.length; offset += 100) {
    const users = await db.getAll(...userIds.slice(offset, offset + 100).map((value) => db.collection("users").doc(value)));
    for (const user of users) {
      const name = displayName(user.get("name"));
      if (name) names.set(user.id, name);
    }
  }

  const row = buildActivityRow(rowData, names, paymentOwner, committedAt);
  if (!row) return "malformed";
  // A shareable member context link requires an existing active membership.
  if (row.subjectIds.length === 1) {
    const memberId = row.subjectIds[0];
    const member = await team.collection("members").doc(memberId).get();
    if (member.get("isActive") === true) row.linkMemberId = memberId;
  }

  let recoveredRule: Row | null = null;
  if (relatedRuleId && !recovered?.exists) {
    const rule = await team.collection("fineRules").doc(relatedRuleId).get();
    const ruleTime = timestamp(rule.get("createdAt"));
    if (rule.exists && rule.get("teamId") === teamId && rule.get("createdBy") === data.actorId &&
      ruleTime && Math.abs(ruleTime.toMillis() - preliminary.createdAt.toMillis()) < 60_000) {
      recoveredRule = buildActivityRow({
        ...data, action: "rule.created", entityId: relatedRuleId, createdAt: ruleTime,
        metadata: { title: rule.get("title"), amount: rule.get("amount") },
      }, names);
    }
  }

  if (existing.exists && !recoveredRule) return "existing";
  if (dryRun) return "published";
  await db.runTransaction(async (transaction) => {
    const [current, currentRule] = await Promise.all([
      transaction.get(entryRef),
      recoveredRuleRef && recoveredRule ? transaction.get(recoveredRuleRef) : undefined,
    ]);
    if (!current.exists) transaction.create(entryRef, row);
    if (recoveredRuleRef && recoveredRule && currentRule && !currentRule.exists) {
      transaction.create(recoveredRuleRef, recoveredRule);
    }
  });
  return "published";
}

export async function backfillTeamActivity(db: Firestore, teamId: string, dryRun: boolean) {
  const logs = db.collection("teams").doc(teamId).collection("activityLog");
  const counts = { published: 0, existing: 0, skipped: 0, malformed: 0 };
  const pageSize = 100;
  let previous: DocumentSnapshot | undefined;
  for (;;) {
    const page = logs.orderBy(FieldPath.documentId()).limit(pageSize);
    const snapshot = await (previous ? page.startAfter(previous) : page).get();
    for (const entry of snapshot.docs) {
      const result = await publishActivity(db, teamId, entry, { dryRun, legacy: true });
      counts[result]++;
    }
    if (snapshot.size < pageSize) return counts;
    previous = snapshot.docs[snapshot.size - 1];
  }
}
