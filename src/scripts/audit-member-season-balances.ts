import { applicationDefault, deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { auditMemberSeasonBalances } from "../lib/member-season-balance-audit";
import type { Fine, InterestCharge, Payment, UserSeasonBalance } from "../types/domain";

async function main() {
  const args = process.argv.slice(2);
  const usage = "Usage: npx tsx src/scripts/audit-member-season-balances.ts <project-id> <team-id> <season-id>";
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args.length !== 3 || args.some((id) => !id || id.includes("/") || id.startsWith("-"))) {
    throw new Error(usage);
  }
  const [projectId, teamId, seasonId] = args;
  const app = initializeApp({ projectId, credential: applicationDefault() });
  try {
    const db = getFirestore(app);
    const team = db.collection("teams").doc(teamId);
    const seasonRef = team.collection("seasons").doc(seasonId);
    const report = await db.runTransaction(async (transaction) => {
      const season = await transaction.get(seasonRef);
      if (!season.exists) throw new Error(`Season ${seasonId} was not found for team ${teamId}.`);
      const cutoff = season.readTime;
      const [fines, interestCharges, payments, legacyBalances] = await Promise.all([
        transaction.get(team.collection("fines").where("seasonId", "==", seasonId)),
        transaction.get(team.collection("interestCharges").where("seasonId", "==", seasonId)),
        transaction.get(team.collection("payments")),
        transaction.get(team.collection("userSeasonBalances").where("seasonId", "==", seasonId)),
      ]);
      return {
        projectId,
        teamId,
        seasonId,
        readAt: cutoff.toDate().toISOString(),
        documents: {
          fines: fines.size,
          interestCharges: interestCharges.size,
          payments: payments.size,
          legacyBalances: legacyBalances.size,
        },
        members: auditMemberSeasonBalances({
          teamId,
          seasonId,
          fines: fines.docs.map((entry) => ({ ...entry.data(), id: entry.id }) as Fine),
          interestCharges: interestCharges.docs.map((entry) => ({ ...entry.data(), id: entry.id }) as InterestCharge),
          payments: payments.docs.map((entry) => ({ ...entry.data(), id: entry.id }) as Payment),
          legacyBalances: legacyBalances.docs.map((entry) => ({ ...entry.data(), id: entry.id }) as UserSeasonBalance),
        }),
      };
    }, { readOnly: true });
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await deleteApp(app);
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
