/**
 * charge-interest-daily.ts
 *
 * Local script to simulate the daily interest charging that would run in Cloud Functions.
 * This can be run manually each day or scheduled via local cron/scheduler.
 *
 * Usage:
 *   npx tsx charge-interest-daily.ts
 *
 * This script:
 * 1. Finds all teams with active seasons
 * 2. For each team, checks if there's an "approved" InterestRun for the previous month
 * 3. For each eligible member (non-excluded), creates InterestCharges for all dates
 *    from the 1st of the current month up to today (catch-up charging)
 * 4. Each charge is for unpaid fines from the previous month (amount > 0, not deleted)
 * 5. No active payment (pending/claimed/approved) can block the charge
 * 6. Updates UserSeasonBalance.interestBalance (+5 DKK per day per member)
 * 7. Creates activity log entries
 *
 * Example:
 *   If we're on December 2 and InterestRun for November is approved:
 *   - Creates charges for each member for Dec 1 (chargedOn: 2026-12-01)
 *   - Creates charges for each member for Dec 2 (chargedOn: 2026-12-02)
 */

import fs from "node:fs";
import path from "node:path";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const sa = JSON.parse(fs.readFileSync(path.resolve("firebase-service-account.json"), "utf8"));
initializeApp({ credential: cert(sa) });
const db = getFirestore();

/**
 * Get all dates from the 1st of current month to today (Copenhagen timezone)
 */
function getDatesInCurrentMonth(today: Date): string[] {
  const copenhagenDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(today);

  const [year, month, day] = copenhagenDateStr.split("-").map(Number);
  const dates: string[] = [];

  // Generate dates from 1st of current month to today
  for (let d = 1; d <= day; d++) {
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    dates.push(dateStr);
  }

  return dates;
}

async function main() {
  const today = new Date();

  // Format date in Europe/Copenhagen timezone
  const todayIso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(today); // YYYY-MM-DD in Copenhagen time

  // Calculate previous month in Copenhagen timezone
  const copenhagenDateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(today);

  const [year, month] = copenhagenDateStr.split("-").map(Number);
  const prevMonthDate = month === 1 ? new Date(year - 1, 11, 1) : new Date(year, month - 2, 1);
  const previousMonthStr = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}`;

  // Get all dates from 1st of current month to today
  const datesInMonth = getDatesInCurrentMonth(today);

  console.log("[charge-interest-daily] Starting daily interest processing");
  console.log(`  Today: ${todayIso}`);
  console.log(`  Previous month: ${previousMonthStr}`);
  console.log(`  Processing dates: ${datesInMonth.join(", ")}\n`);

  let membersChargedCount = 0;
  let chargesCreatedCount = 0;
  const errors: string[] = [];

  try {
    // 1. Get all teams
    const teamsSnap = await db.collection("teams").get();
    const teams = teamsSnap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    }));

    console.log(`[charge-interest-daily] Found ${teams.length} teams\n`);

    for (const team of teams) {
      const teamId = team.id;

      try {
        // Get active season for this team
        const seasonSnap = await db
          .collection("teams")
          .doc(teamId)
          .collection("seasons")
          .where("isActive", "==", true)
          .get();

        if (seasonSnap.empty) {
          console.log(`  Team "${teamId}": No active season, skipping`);
          continue;
        }

        const seasonId = seasonSnap.docs[0].id;
        const seasonName = seasonSnap.docs[0].data().name;

        // Check if an approved InterestRun exists for previousMonth
        const approvedRunSnap = await db
          .collection("teams")
          .doc(teamId)
          .collection("interestRuns")
          .where("month", "==", previousMonthStr)
          .where("status", "==", "approved")
          .get();

        if (approvedRunSnap.empty) {
          console.log(
            `  Team "${teamId}" (${seasonName}): No approved InterestRun for ${previousMonthStr}, skipping`,
          );
          continue;
        }

        const approvedRun = approvedRunSnap.docs[0].data() as {
          candidateUserIds: string[];
          excludedUserIds: string[];
        };

        const eligibleUserIds = approvedRun.candidateUserIds.filter(
          (uid: string) => !(approvedRun.excludedUserIds ?? []).includes(uid),
        );

        if (eligibleUserIds.length === 0) {
          console.log(
            `  Team "${teamId}" (${seasonName}): No eligible users (all excluded), skipping`,
          );
          continue;
        }

        console.log(
          `  Team "${teamId}" (${seasonName}): Processing ${eligibleUserIds.length} eligible members for ${previousMonthStr}`,
        );

        // Fetch all payments for this team once
        const allPaymentsSnap = await db
          .collection("teams")
          .doc(teamId)
          .collection("payments")
          .get();
        const allPayments = allPaymentsSnap.docs.map((d) => d.data());

        // 2. For each eligible member, check for unpaid fines from the previous month
        for (const userId of eligibleUserIds) {
          try {
            // Get all fines for this user once (reuse for all dates)
            const finesSnap = await db
              .collection("teams")
              .doc(teamId)
              .collection("fines")
              .where("assignedTo", "array-contains", userId)
              .where("seasonId", "==", seasonId)
              .get();

            // Filter: non-deleted, amount > 0, from previousMonth
            const qualifyingFineIds: string[] = [];
            for (const fineDoc of finesSnap.docs) {
              const fine = fineDoc.data() as Record<string, unknown>;
              if (fine.deletedAt) continue;
              if ((fine.amount as number) <= 0) continue;

              const createdAt = fine.createdAt as { toDate: () => Date };
              const fineCreatedMonth = new Intl.DateTimeFormat("en-CA", {
                timeZone: "Europe/Copenhagen",
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              })
                .format(createdAt.toDate())
                .substring(0, 7);

              if (fineCreatedMonth !== previousMonthStr) continue;

              // Check if blocked by payment
              const fineId = fineDoc.id;
              const blockingPayment = allPayments.find((p) => {
                const fineIds = (p.fineIds as string[] | undefined) ?? [];
                const legacyFineId = (p.fineId as string | undefined) ?? "";
                const coversThisFine =
                  fineIds.includes(fineId) || legacyFineId === fineId;
                if (!coversThisFine) return false;
                const status = (p.status as string) ?? "";
                return status === "pending" || status === "claimed" || status === "approved";
              });

              if (!blockingPayment) {
                qualifyingFineIds.push(fineId);
              }
            }

            if (qualifyingFineIds.length === 0) {
              continue;
            }

            // 3. For each date in current month, create charge if not already exists
            for (const chargeDate of datesInMonth) {
              const deterministicId = `${teamId}_${userId}_${previousMonthStr}_${chargeDate}`;
              const existingChargeSnap = await db
                .collection("teams")
                .doc(teamId)
                .collection("interestCharges")
                .doc(deterministicId)
                .get();

              if (existingChargeSnap.exists) {
                // Already charged for this date, skip
                continue;
              }

              // Create InterestCharge atomically with ActivityLog
              const batch = db.batch();

              const chargeRef = db
                .collection("teams")
                .doc(teamId)
                .collection("interestCharges")
                .doc(deterministicId);

              const charge = {
                id: deterministicId,
                userId,
                teamId,
                seasonId,
                amount: 5,
                chargedOn: chargeDate,
                month: previousMonthStr,
                triggeringFineIds: qualifyingFineIds,
                reason: "monthly_outstanding_fine_interest",
                createdAt: new Date().toISOString(),
              };

              batch.set(chargeRef, charge);

              // Add ActivityLog entry
              const logRef = db
                .collection("teams")
                .doc(teamId)
                .collection("activityLog")
                .doc();

              const logEntry = {
                id: logRef.id,
                teamId,
                actorId: "system",
                action: "interest.charged",
                entityType: "interestCharge",
                entityId: deterministicId,
                metadata: {
                  userId,
                  amount: 5,
                  chargedOn: chargeDate,
                  month: previousMonthStr,
                  triggeringFineIds: qualifyingFineIds,
                },
                createdAt: new Date().toISOString(),
              };

              batch.set(logRef, logEntry);

              await batch.commit();

              // Update UserSeasonBalance.interestBalance (+5)
              try {
                const balanceSnap = await db
                  .collection("teams")
                  .doc(teamId)
                  .collection("userSeasonBalances")
                  .where("userId", "==", userId)
                  .where("seasonId", "==", seasonId)
                  .get();

                if (!balanceSnap.empty) {
                  const balanceDoc = balanceSnap.docs[0];
                  const currentBalance = balanceDoc.data() as Record<string, unknown>;
                  const currentInterestBalance = (currentBalance.interestBalance as number) ?? 0;
                  await balanceDoc.ref.update({
                    interestBalance: currentInterestBalance + 5,
                    updatedAt: new Date(),
                  });
                }
              } catch (balanceError) {
                console.warn(
                  `    - User ${userId}: Could not update interestBalance: ${balanceError}`,
                );
              }

              chargesCreatedCount++;

              console.log(
                `    - User ${userId}: Created 5 DKK interest charge for ${chargeDate}`,
              );
            }

            membersChargedCount++;
          } catch (memberError) {
            const errorMsg = `Error processing member ${userId} in team ${teamId}: ${
              memberError instanceof Error ? memberError.message : String(memberError)
            }`;
            console.error(`    - ${errorMsg}`);
            errors.push(errorMsg);
          }
        }
      } catch (teamError) {
        const errorMsg = `Error processing team ${teamId}: ${
          teamError instanceof Error ? teamError.message : String(teamError)
        }`;
        console.error(`  ${errorMsg}`);
        errors.push(errorMsg);
      }
    }

    console.log("\n[charge-interest-daily] Completed");
    console.log(`  Members charged: ${membersChargedCount}`);
    console.log(`  Charges created: ${chargesCreatedCount}`);
    console.log(`  Errors: ${errors.length}`);

    if (errors.length > 0) {
      console.log("\n  Errors occurred:");
      errors.forEach((e) => console.log(`    - ${e}`));
    }

    process.exit(0);
  } catch (error) {
    console.error("[charge-interest-daily] Fatal error:", error);
    process.exit(1);
  }
}

main();
