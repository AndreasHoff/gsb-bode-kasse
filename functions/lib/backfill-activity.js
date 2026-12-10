"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const activity_feed_1 = require("./activity-feed");
async function main() {
    const [projectId, teamId, mode, ...extra] = process.argv.slice(2);
    if (!projectId || !teamId || teamId.includes("/") || extra.length ||
        (mode !== undefined && mode !== "--apply")) {
        throw new Error("Usage: node lib/backfill-activity.js PROJECT_ID TEAM_ID [--apply]");
    }
    const db = (0, firestore_1.getFirestore)((0, app_1.initializeApp)({ projectId }));
    if (!(await db.collection("teams").doc(teamId).get()).exists)
        throw new Error("Team does not exist");
    const dryRun = mode !== "--apply";
    console.log(Object.assign({ projectId, teamId, dryRun }, await (0, activity_feed_1.backfillTeamActivity)(db, teamId, dryRun)));
}
void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
//# sourceMappingURL=backfill-activity.js.map