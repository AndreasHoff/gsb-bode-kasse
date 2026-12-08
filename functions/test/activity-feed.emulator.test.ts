// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { deleteApp as deleteAdmin, initializeApp as initializeAdmin } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, Timestamp } from "firebase-admin/firestore";
import type { DocumentReference } from "firebase-admin/firestore";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import {
  collection, connectFirestoreEmulator, doc, documentId, getDocsFromServer, getDocFromServer,
  getFirestore, limit, orderBy, query, Timestamp as ClientTimestamp, deleteDoc, setDoc, startAfter, updateDoc, where, writeBatch,
} from "firebase/firestore";
import { afterAll, describe, expect, it } from "vitest";
import { backfillTeamActivity, publishActivity } from "../src/activity-feed";
import { registerPayment } from "../src/register-payment";
import { approveInterest } from "../src/approve-interest";
import { chargeMemberInterest, getInterestPeriod } from "../src/daily-interest";
import { joinDefaultTeam } from "../src/activity-membership";

const projectId = "demo-gsb-activity";
const host = process.env.FIRESTORE_EMULATOR_HOST ?? "";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "";
const onLoopback = /^127\.0\.0\.1:\d+$/;
const enabled = onLoopback.test(host) && onLoopback.test(authHost);
const app = enabled ? initializeAdmin({ projectId }, "activity-test") : null;
const clients: ReturnType<typeof initializeApp>[] = [];
const teamsToRemove: DocumentReference[] = [];

afterAll(async () => {
  await Promise.all(clients.map(deleteApp));
  if (app) {
    await Promise.all(teamsToRemove.map((team) => getAdminFirestore(app).recursiveDelete(team)));
    await deleteAdmin(app);
  }
});

async function client(role: string) {
  const name = `${role}-${randomUUID()}`;
  const clientApp = initializeApp({ projectId, apiKey: "fake-api-key" }, name);
  clients.push(clientApp);
  const auth = getAuth(clientApp);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const [addr, port] = host.split(":");
  const firestore = getFirestore(clientApp);
  connectFirestoreEmulator(firestore, addr, Number(port));
  const user = role === "anonymous" ? null :
    (await createUserWithEmailAndPassword(auth, `${name}@example.test`, "example-password")).user;
  return { firestore, userId: user?.uid ?? "" };
}

function fixture() {
  if (!app) throw new Error("Run with the loopback emulators.");
  const db = getAdminFirestore(app);
  const team = db.collection("teams").doc(randomUUID());
  teamsToRemove.push(team);
  return { db, team, logs: team.collection("activityLog"), feed: team.collection("activityFeed") };
}

describe.skipIf(!enabled)("team activity with Firestore rules", () => {
  it("projects safe history, normalizes legacy dates and enforces the team boundary", async () => {
    const { db, team, logs, feed } = fixture();
    const [member, admin, inactive, outside, anonymous] = await Promise.all(
      ["member", "admin", "inactive", "outside", "anonymous"].map(client),
    );
    const batch = db.batch();
    batch.set(team, { name: "Team A" });
    for (const [user, role, isActive] of [[member, "member", true], [admin, "admin", true], [inactive, "member", false]] as const) {
      batch.set(team.collection("members").doc(user.userId), { userId: user.userId, role, isActive });
    }
    const otherTeam = db.collection("teams").doc(randomUUID());
    teamsToRemove.push(otherTeam);
    batch.set(otherTeam.collection("members").doc(outside.userId), { userId: outside.userId, role: "admin", isActive: true });
    batch.set(db.collection("users").doc(member.userId), { name: "Ida Spiller", email: "private@example.test" });
    const date = Timestamp.fromDate(new Date("2026-11-20T12:00:00Z"));
    for (let index = 0; index < 51; index++) {
      batch.set(logs.doc(`old-${String(index).padStart(2, "0")}`), {
        teamId: team.id, entityType: "interestCharge", entityId: `interest-${index}`, actorId: "system",
        action: "interest.charged", createdAt: index === 0 ? date.toDate().toISOString() : date,
        metadata: { userId: member.userId, amount: 5, chargedOn: "2026-11-20", reason: "Private details",
          triggeringFineIds: ["private-fine"] },
      });
    }
    batch.set(logs.doc("private"), { teamId: team.id, entityId: "run", actorId: admin.userId,
      action: "interest.exempted", createdAt: date, metadata: { reason: "private" } });
    await batch.commit();
    await expect(backfillTeamActivity(db, team.id, true)).resolves.toMatchObject({ published: 51, skipped: 1 });
    expect((await feed.get()).size).toBe(0);
    await expect(backfillTeamActivity(db, team.id, false)).resolves.toMatchObject({ published: 51, skipped: 1 });
    await expect(backfillTeamActivity(db, team.id, false)).resolves.toMatchObject({ existing: 51, skipped: 1 });

    const feedPath = `teams/${team.id}/activityFeed`;
    const records = collection(member.firestore, feedPath);
    const filters = [where("action", "==", "interest.charged"), where("memberIds", "array-contains", member.userId),
      orderBy("createdAt", "desc"), orderBy(documentId(), "desc")];
    const page = await getDocsFromServer(query(records, ...filters, limit(50)));
    const tail = await getDocsFromServer(query(records, ...filters, startAfter(page.docs[49]), limit(50)));
    expect(new Set([...page.docs, ...tail.docs].map((record) => record.id)).size).toBe(51);
    expect(tail.size).toBe(1);
    expect(page.docs[0].data()).toMatchObject({ actorName: "Systemet", subjectNames: ["Ida Spiller"], amount: 5 });
    expect(JSON.stringify(page.docs[0].data())).not.toMatch(/private|triggeringFineIds/);
    expect((await getDocsFromServer(collection(admin.firestore, feedPath))).size).toBe(51);
    for (const forbidden of [inactive, outside, anonymous]) {
      await expect(getDocsFromServer(collection(forbidden.firestore, feedPath))).rejects.toMatchObject({ code: "permission-denied" });
    }
    await expect(getDocFromServer(doc(member.firestore, logs.doc("private").path))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(admin.firestore, feed.doc("fake").path), {})).rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(member.firestore, team.collection("members").doc(member.userId).path), {
      userId: member.userId, role: "admin", isActive: true,
    })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(setDoc(doc(outside.firestore, team.collection("members").doc(outside.userId).path), {
      userId: outside.userId, role: "member", isActive: true,
    })).rejects.toMatchObject({ code: "permission-denied" });
  }, 50_000);

  it("registers interest-only payments once, records genuine claims and preserves a decline followed by a new attempt", async () => {
    const { db, team, logs, feed } = fixture();
    const [member, admin] = await Promise.all(["payer", "reviewer"].map(client));
    const batch = db.batch();
    batch.set(team, { name: "Open team", slug: "gsb" });
    for (const [user, role] of [[member, "member"], [admin, "admin"]] as const) {
      batch.set(team.collection("members").doc(user.userId), { userId: user.userId, role, isActive: true });
    }
    batch.set(team.collection("seasons").doc("active"), { isActive: true });
    batch.set(team.collection("interestCharges").doc("charge"), { userId: member.userId, amount: 5, seasonId: "active" });
    batch.set(team.collection("interestCharges").doc("deleted"), { userId: member.userId, amount: 5, deletedAt: Timestamp.now() });
    await batch.commit();

    const request = { teamId: team.id, fineIds: [], interestChargeIds: ["charge"], amount: 5, attemptId: randomUUID() };
    await expect(registerPayment(db, member.userId, { ...request, interestChargeIds: ["deleted"] })).rejects.toThrow(/findes ikke/);
    await expect(registerPayment(db, member.userId, { ...request, interestChargeIds: ["charge", "charge"] })).rejects.toThrow();
    await expect(registerPayment(db, admin.userId, request)).rejects.toThrow(/dine egne/);
    const [first, retry] = await Promise.all([registerPayment(db, member.userId, request), registerPayment(db, member.userId, request)]);
    expect(first).toEqual(retry);
    await expect(registerPayment(db, member.userId, { ...request, attemptId: randomUUID() })).rejects.toThrow(/allerede i gang/);

    const payment = team.collection("payments").doc(first.id);
    const getNotification = (id: string) => team.collection("users").doc(member.userId).collection("notifications").doc(id);

    async function transition(user: typeof member, paymentId: string, status: string, action: string, notify = true) {
      const currentPayment = team.collection("payments").doc(paymentId);
      const entry = logs.doc();
      const write = writeBatch(user.firestore);
      const createdAt = new Date().toISOString();
      write.update(doc(user.firestore, currentPayment.path), { activityId: entry.id, status });
      write.set(doc(user.firestore, entry.path), {
        teamId: team.id, actorId: user.userId, entityType: "payment", entityId: paymentId,
        action, createdAt: ClientTimestamp.fromDate(new Date(createdAt)), metadata: { userId: member.userId, amount: 5 },
      });
      if (notify && (action === "payment.approved" || action === "payment.denied")) {
        write.set(doc(user.firestore, getNotification(entry.id).path), {
          id: entry.id, userId: member.userId, teamId: team.id, type: action, paymentId,
          message: "Betaling behandlet", read: false, createdAt,
        });
      }
      await write.commit();
      return entry.id;
    }

    await expect(transition(member, first.id, "approved", "payment.approved")).rejects.toMatchObject({ code: "permission-denied" });
    await transition(member, first.id, "claimed", "payment.claimed");
    await expect(transition(admin, first.id, "unpaid", "payment.denied", false)).rejects.toMatchObject({ code: "permission-denied" });
    expect((await payment.get()).get("status")).toBe("claimed");
    const reviews = await Promise.allSettled([
      transition(admin, first.id, "unpaid", "payment.denied"), transition(admin, first.id, "unpaid", "payment.denied"),
    ]);
    const review = reviews.find((result) => result.status === "fulfilled");
    expect(reviews.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    if (!review) throw new Error("Missing successful review");
    const notification = getNotification(review.value);
    const recipientRef = doc(member.firestore, notification.path);
    await expect(getDocFromServer(recipientRef)).resolves.toMatchObject({ id: notification.id });
    await expect(getDocFromServer(doc(admin.firestore, notification.path))).rejects.toMatchObject({ code: "permission-denied" });
    await expect(updateDoc(recipientRef, { message: "edited" })).rejects.toMatchObject({ code: "permission-denied" });
    await updateDoc(recipientRef, { read: true });
    expect((await notification.get()).get("read")).toBe(true);

    const next = await registerPayment(db, member.userId, { ...request, attemptId: randomUUID() });
    await transition(member, next.id, "claimed", "payment.claimed");
    const approved = await transition(admin, next.id, "approved", "payment.approved");
    expect((await getDocFromServer(doc(member.firestore, getNotification(approved).path))).data()?.type).toBe("payment.approved");

    const events = (await logs.get()).docs;
    await Promise.all(events.map((snapshot) => publishActivity(db, team.id, snapshot)));
    await Promise.all(events.map((snapshot) => publishActivity(db, team.id, snapshot)));
    expect((await feed.get()).docs.map((record) => record.get("action")).sort()).toEqual([
      "payment.approved", "payment.claimed", "payment.claimed", "payment.denied", "payment.initiated", "payment.initiated",
    ]);

    const closedTeam = db.collection("teams").doc("!closed-activity-team");
    teamsToRemove.push(closedTeam);
    await closedTeam.set({ slug: "gsb" });
    const inactiveId = randomUUID();
    await closedTeam.collection("members").doc(inactiveId).set({ isActive: false, role: "member", userId: inactiveId });
    await expect(joinDefaultTeam(db, inactiveId)).rejects.toThrow(/ikke aktivt/);
  }, 50_000);
  it("recovers a rule created through a legacy proposal approval exactly once", async () => {
    const { db, team, logs, feed } = fixture();
    const createdAt = Timestamp.fromDate(new Date("2026-10-25T02:30:01Z"));
    await team.collection("fineRules").doc("new-rule").set({
      teamId: team.id, createdAt, createdBy: "past-admin", title: "Bold uden for banen", amount: 25,
    });
    await logs.doc("proposal-approved").set({
      teamId: team.id, action: "rule.proposed_approved", entityId: "past-proposal", actorId: "past-admin",
      createdAt: createdAt.toDate().toISOString(), metadata: { ruleId: "new-rule" },
    });
    await backfillTeamActivity(db, team.id, false);
    await logs.doc("later-canonical-audit").set({
      teamId: team.id, action: "rule.created", entityId: "new-rule", actorId: "past-admin", createdAt,
      metadata: { title: "Bold uden for banen", amount: 25 },
    });
    await backfillTeamActivity(db, team.id, false);
    const rules = await feed.where("action", "==", "rule.created").get();
    expect(rules.size).toBe(1);
    expect(rules.docs[0].data()).toMatchObject({ title: "Bold uden for banen", amount: 25, actorName: "En bruger", createdAt });
  }, 50_000);

  it("journals proposal edits privately and projects a committed withdrawal", async () => {
    const { db, team, logs, feed } = fixture();
    const [member, other] = await Promise.all(["proposer", "teammate"].map(client));
    const data = db.batch();
    for (const user of [member, other]) {
      data.set(team.collection("members").doc(user.userId), { userId: user.userId, role: "member", isActive: true });
    }
    const proposal = team.collection("fineRuleProposals").doc("suggestion");
    data.set(proposal, { teamId: team.id, proposedBy: member.userId, status: "pending", title: "Sen ankomst", amount: 25 });
    await data.commit();

    const proposalRef = doc(member.firestore, proposal.path);
    const edit = logs.doc("edit");
    const withdraw = logs.doc("proposal-withdrawn-suggestion");
    const record = (userId: string, action: string) => ({
      teamId: team.id, actorId: userId, action, entityType: "fine_rule_proposal", entityId: proposal.id,
      metadata: { title: "Sen ankomst", amount: 50 }, createdAt: new Date().toISOString(),
    });
    await expect(updateDoc(proposalRef, { amount: 50 })).rejects.toMatchObject({ code: "permission-denied" });
    const update = writeBatch(member.firestore);
    update.update(proposalRef, { amount: 50, editActivityId: edit.id });
    update.set(doc(member.firestore, edit.path), record(member.userId, "rule.proposal_updated"));
    await update.commit();

    await expect(deleteDoc(proposalRef)).rejects.toMatchObject({ code: "permission-denied" });
    const spoof = writeBatch(other.firestore);
    spoof.delete(doc(other.firestore, proposal.path));
    spoof.set(doc(other.firestore, withdraw.path), record(other.userId, "rule.proposal_withdrawn"));
    await expect(spoof.commit()).rejects.toMatchObject({ code: "permission-denied" });

    const remove = writeBatch(member.firestore);
    remove.delete(proposalRef);
    remove.set(doc(member.firestore, withdraw.path), record(member.userId, "rule.proposal_withdrawn"));
    await remove.commit();
    await expect(backfillTeamActivity(db, team.id, false)).resolves.toMatchObject({ published: 1, skipped: 1 });
    expect((await feed.get()).docs.map((entry) => entry.data())).toMatchObject([
      { action: "rule.proposal_withdrawn", title: "Sen ankomst", amount: 50 },
    ]);
  }, 50_000);

  it("preserves safe change details, repairs legacy player attribution, and shows a credit award once", async () => {
    const { db, team, logs, feed } = fixture();
    const at = Timestamp.fromDate(new Date("2026-10-25T02:30:01Z"));
    const base = { teamId: team.id, actorId: "admin", createdAt: at };
    const batch = db.batch();
    batch.set(team.collection("fines").doc("removed-fine"), { assignedTo: ["player"], deletedAt: at });
    batch.set(logs.doc("member-fine"), { ...base, action: "fine.deleted", entityId: "removed-fine", entityType: "fine",
      metadata: { title: "Bøde", amount: 25, reason: "member.removed" } });
    batch.set(logs.doc("amount"), { ...base, action: "rule.updated", entityId: "rule", entityType: "fineRule",
      metadata: { title: "Sen ankomst", previousAmount: 25, amount: 50 } });
    batch.set(logs.doc("role"), { ...base, action: "member.roleChanged", entityId: "player", entityType: "membership",
      metadata: { previousRole: "member", role: "admin" } });
    batch.set(logs.doc("credit"), { ...base, action: "credit.tournament_awarded", entityId: "balance", entityType: "userSeasonBalance",
      metadata: { userId: "player", amount: 35, appliedImmediately: true } });
    batch.set(logs.doc("synthetic"), { ...base, action: "fine.assigned", entityId: "credit-fine", entityType: "fine",
      metadata: { title: "Turnering kredit 🏆", amount: -35, paymentId: "credit-payment" } });
    const oldProjection = feed.doc(`audit-${createHash("sha256").update("synthetic").digest("hex")}`);
    batch.set(oldProjection, { action: "fine.assigned", createdAt: at });
    for (const action of ["team.mobilePayDestinationChanged", "season.balancesRepaired", "maintenance.bulkReset"]) {
      batch.set(logs.doc(action), { ...base, action, entityId: "operational" });
    }
    await batch.commit();
    await backfillTeamActivity(db, team.id, true);
    expect((await oldProjection.get()).exists).toBe(true);
    await backfillTeamActivity(db, team.id, false);
    await backfillTeamActivity(db, team.id, false);
    const rows = Object.fromEntries((await feed.get()).docs.map((entry) => [entry.get("action"), entry.data()]));
    expect(rows).toMatchObject({
      "rule.updated": { previousAmount: 25, amount: 50 },
      "member.roleChanged": { previousRole: "member", role: "admin" },
      "fine.deleted": { subjectIds: ["player"], memberIds: ["player", "admin"] },
      "credit.tournament_awarded": { amount: 35, appliedImmediately: true },
    });
    expect(Object.keys(rows)).toHaveLength(4);
    expect((await logs.get()).size).toBe(8);
  }, 50_000);

  it("uses one charge and audit event across manual approval retries and the scheduled writer", async () => {
    const { db, team, logs, feed } = fixture();
    const [admin, member] = await Promise.all(["interest-admin", "interest-member"].map(client));
    const period = getInterestPeriod(new Date());
    const run = team.collection("interestRuns").doc("review");
    const batch = db.batch();
    batch.set(team.collection("members").doc(admin.userId), { userId: admin.userId, role: "admin", isActive: true });
    batch.set(team.collection("members").doc(member.userId), { userId: member.userId, role: "member", isActive: true });
    batch.set(team.collection("seasons").doc("active"), { isActive: true });
    batch.set(run, { seasonId: "active", status: "pending_review", month: period.month, candidateUserIds: [member.userId] });
    batch.set(team.collection("fines").doc("late"), {
      seasonId: "active", assignedTo: [member.userId], amount: 25, createdAt: period.previousMonthStart,
    });
    await batch.commit();
    const approve = () => approveInterest(db, admin.userId, { teamId: team.id, runId: run.id });
    await expect(approveInterest(db, member.userId, { teamId: team.id, runId: run.id })).rejects.toThrow(/administrator/);
    await Promise.all([approve(), approve()]);
    await expect(chargeMemberInterest(db, team, "active", run, member.userId, period)).resolves.toBe(false);
    expect((await team.collection("interestCharges").get()).size).toBe(1);
    expect((await team.collection("userSeasonBalances").get()).docs[0].get("interestBalance")).toBe(5);
    expect((await run.get()).get("chargesCreated")).toBe(1);
    for (const audit of (await logs.get()).docs) await publishActivity(db, team.id, audit);
    const entries = (await feed.get()).docs;
    expect(entries).toHaveLength(1);
    expect(entries[0].data()).toMatchObject({ action: "interest.charged", amount: 5, subjectIds: [member.userId] });
  }, 50_000);

});
