/**
 * Test-script: Opretter en InterestRun for den aktive sæson i hvert team,
 * så du kan teste F033-flowet i appen uden at vente til 1. januar.
 *
 * Kør med:
 *   npx tsx create-test-interest-run.ts
 *
 * Slet testkørslen igen med:
 *   npx tsx create-test-interest-run.ts --delete
 */

import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import * as fs from "fs";
import * as path from "path";

const DELETE_MODE = process.argv.includes("--delete");
const MONTH = "2026-11"; // Forrige måned — den måned renterne er for

const serviceAccountPath = path.resolve("firebase-service-account.json");
const serviceAccountJson = JSON.parse(fs.readFileSync(serviceAccountPath, "utf-8"));
initializeApp({ credential: cert(serviceAccountJson) });
const db = getFirestore();

async function run() {
  console.log(`\n=== ${DELETE_MODE ? "SLETTER" : "OPRETTER"} TEST-INTEREST-RUNS ===\n`);

  const teamsSnap = await db.collection("teams").get();

  for (const teamDoc of teamsSnap.docs) {
    const teamId = teamDoc.id;
    const teamName = (teamDoc.data() as { name: string }).name;

    // Find aktiv sæson
    const seasonSnap = await db
      .collection("teams")
      .doc(teamId)
      .collection("seasons")
      .where("isActive", "==", true)
      .limit(1)
      .get();

    if (seasonSnap.empty) {
      console.log(`⏭  Team "${teamName}" har ingen aktiv sæson — springer over`);
      continue;
    }

    const seasonId = seasonSnap.docs[0].id;
    const deterministicId = `${teamId}_${MONTH}`;
    const runRef = db
      .collection("teams")
      .doc(teamId)
      .collection("interestRuns")
      .doc(deterministicId);

    if (DELETE_MODE) {
      await runRef.delete();
      console.log(`🗑  Slettet InterestRun for team "${teamName}" (${MONTH})`);
      continue;
    }

    // Find aktive medlemmer
    const membersSnap = await db
      .collection("teams")
      .doc(teamId)
      .collection("members")
      .where("isActive", "==", true)
      .get();

    const memberUserIds: string[] = membersSnap.docs
      .map((d) => (d.data() as { userId?: string }).userId)
      .filter((id): id is string => !!id);

    if (memberUserIds.length === 0) {
      console.log(`⏭  Team "${teamName}" har ingen aktive medlemmer — springer over`);
      continue;
    }

    // Tjek om der allerede eksisterer en kørsel
    const existingSnap = await runRef.get();
    if (existingSnap.exists) {
      console.log(
        `⚠️  InterestRun for team "${teamName}" (${MONTH}) eksisterer allerede — springer over`,
      );
      console.log(
        `   Status: ${(existingSnap.data() as { status: string }).status}`,
      );
      continue;
    }

    // Opret InterestRun med alle aktive medlemmer som kandidater
    await runRef.set({
      teamId,
      seasonId,
      month: MONTH,
      status: "pending_review",
      candidateUserIds: memberUserIds,
      excludedUserIds: [],
      chargesCreated: 0,
      createdAt: Timestamp.now(),
    });

    // Skriv ActivityLog
    await db
      .collection("teams")
      .doc(teamId)
      .collection("activityLog")
      .add({
        teamId,
        actorId: "test-script",
        action: "interest.run.created",
        entityType: "interestRun",
        entityId: deterministicId,
        metadata: { month: MONTH, candidateCount: memberUserIds.length, testScript: true },
        createdAt: Timestamp.now(),
      });

    console.log(`✅  Oprettet InterestRun for team "${teamName}"`);
    console.log(`   ID: ${deterministicId}`);
    console.log(`   Sæson: ${seasonId}`);
    console.log(`   Kandidater (${memberUserIds.length}): ${memberUserIds.join(", ")}`);
  }

  console.log("\nFærdig! Åbn appen og gå til 'Hold' eller 'Rentegebyr' for at se banneret.\n");
  process.exit(0);
}

run().catch((err) => {
  console.error("Fejl:", err);
  process.exit(1);
});
