import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { backfillTeamActivity } from "./activity-feed";

async function main() {
  const [projectId, teamId, mode, ...extra] = process.argv.slice(2);
  if (!projectId || !teamId || teamId.includes("/") || extra.length ||
      (mode !== undefined && mode !== "--apply")) {
    throw new Error("Usage: node lib/backfill-activity.js PROJECT_ID TEAM_ID [--apply]");
  }
  const db = getFirestore(initializeApp({ projectId }));
  if (!(await db.collection("teams").doc(teamId).get()).exists) throw new Error("Team does not exist");
  const dryRun = mode !== "--apply";
  console.log({ projectId, teamId, dryRun, ...await backfillTeamActivity(db, teamId, dryRun) });
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
