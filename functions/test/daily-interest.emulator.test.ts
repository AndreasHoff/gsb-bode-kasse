import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { afterAll, describe, expect, it } from "vitest";
import { chargeMemberInterest, getInterestPeriod } from "../src/daily-interest";

const loopbackEmulator = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? "");
const app = loopbackEmulator ? initializeApp({ projectId: "demo-gsb-interest" }, "interest-integration") : null;
afterAll(async () => { if (app) await deleteApp(app); });

async function seed() {
  if (!app) throw new Error("This test runs against a local Firestore emulator.");
  const db = getFirestore(app);
  const team = db.collection("teams").doc(randomUUID());
  const period = getInterestPeriod(new Date("2026-11-30T23:01:00Z"));
  const memberId = "member-1";
  const season = team.collection("seasons").doc("season-1");
  const run = team.collection("interestRuns").doc("november");
  const balance = team.collection("userSeasonBalances").doc("balance-1");
  const fines = team.collection("fines");
  const batch = db.batch();
  batch.set(season, { isActive: true });
  batch.set(run, { seasonId: season.id, status: "approved", month: period.month, candidateUserIds: [memberId] });
  batch.set(team.collection("members").doc(memberId), { isActive: true });
  batch.set(balance, { userId: memberId, seasonId: season.id, interestBalance: 0 });
  batch.set(fines.doc("inside"), { seasonId: season.id, assignedTo: [memberId], amount: 50, createdAt: period.previousMonthStart });
  batch.set(fines.doc("outside"), { seasonId: season.id, assignedTo: [memberId], amount: 50, createdAt: period.currentMonthStart });
  batch.set(fines.doc("deleted"), { seasonId: season.id, assignedTo: [memberId], amount: 50, createdAt: period.previousMonthStart, deletedAt: Timestamp.now() });
  await batch.commit();
  return { team, period, memberId, balance, charge: () => chargeMemberInterest(db, team, season.id, run, memberId, period) };
}

describe.skipIf(!loopbackEmulator)("daily interest Firestore integration", () => {
  it("commits the charge and balance once when two invocations overlap or retry", async () => {
    const { team, balance, charge } = await seed();
    const results = await Promise.all([charge(), charge()]);
    expect(results.filter(Boolean)).toHaveLength(1);
    await expect(charge()).resolves.toBe(false);
    const charges = await team.collection("interestCharges").get();
    expect(charges.size).toBe(1);
    expect(charges.docs[0].get("triggeringFineIds")).toEqual(["inside"]);
    expect((await team.collection("activityLog").get()).size).toBe(1);
    expect((await balance.get()).get("interestBalance")).toBe(5);
  }, 30_000);

  it("excludes a member with legacy claimed payment coverage", async () => {
    const { team, memberId, balance, charge } = await seed();
    await team.collection("payments").doc("claimed").set({ userId: memberId, status: "claimed", fineId: "inside" });
    await expect(charge()).resolves.toBe(false);
    expect((await team.collection("interestCharges").get()).empty).toBe(true);
    expect((await balance.get()).get("interestBalance")).toBe(0);
  }, 30_000);
});
