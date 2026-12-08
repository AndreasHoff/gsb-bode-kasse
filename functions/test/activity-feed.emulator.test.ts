// @vitest-environment node
import { randomUUID } from "node:crypto";
import { deleteApp as deleteAdmin, initializeApp as initializeAdmin } from "firebase-admin/app";
import { getFirestore as getAdminFirestore, Timestamp } from "firebase-admin/firestore";
import type { DocumentReference } from "firebase-admin/firestore";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from "firebase/auth";
import {
  collection, connectFirestoreEmulator, doc, documentId, getDocsFromServer, getDocFromServer,
  getFirestore, limit, orderBy, query, setDoc, startAfter, where, writeBatch,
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
    async function transition(user: typeof member, status: string, action: string) {
      const entry = logs.doc();
      const write = writeBatch(user.firestore);
      write.update(doc(user.firestore, payment.path), { activityId: entry.id, status });
      write.set(doc(user.firestore, entry.path), {
        teamId: team.id, actorId: user.userId, entityType: "payment", entityId: payment.id,
        action, createdAt: new Date().toISOString(), metadata: { userId: member.userId, amount: 5 },
      });
      return write.commit();
    }
    await expect(transition(member, "approved", "payment.approved")).rejects.toMatchObject({ code: "permission-denied" });
    await transition(member, "claimed", "payment.claimed");
    const reviews = await Promise.allSettled([
      transition(admin, "unpaid", "payment.denied"), transition(admin, "unpaid", "payment.denied"),
    ]);
    expect(reviews.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    await registerPayment(db, member.userId, { ...request, attemptId: randomUUID() });

    const events = (await logs.get()).docs;
    await Promise.all(events.map((snapshot) => publishActivity(db, team.id, snapshot)));
    await Promise.all(events.map((snapshot) => publishActivity(db, team.id, snapshot)));
    expect((await feed.get()).docs.map((record) => record.get("action")).sort()).toEqual([
      "payment.claimed", "payment.denied", "payment.initiated", "payment.initiated",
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
