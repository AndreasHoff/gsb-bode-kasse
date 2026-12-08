import { getDoc, getDocs, deleteField, doc, runTransaction, setDoc } from "firebase/firestore";
import { activityLogCol, teamDoc, teamsCol } from "./refs";
import { db } from "../firebase";
import type { ActivityLog, Team } from "../../types/domain";

export async function getTeam(teamId: string): Promise<Team | null> {
  const snap = await getDoc(teamDoc(teamId));
  return snap.exists() ? snap.data() : null;
}

export async function createTeam(data: Omit<Team, "id">): Promise<Team> {
  const colRef = teamsCol();
  const docRef = doc(colRef);
  const team: Team = { id: docRef.id, ...data };
  await setDoc(docRef, team);
  return team;
}

export async function getTeams(): Promise<Team[]> {
  const snap = await getDocs(teamsCol());
  return snap.docs.map((d) => d.data());
}

/** Save payment instructions and record the change without copying payment URLs into the journal. */
export async function updateMobilePayDestination(teamId: string, url: string, actorId: string): Promise<void> {
  const ref = teamDoc(teamId);
  const audit = doc(activityLogCol(teamId));
  const destination = url.trim();
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error("Holdet kunne ikke findes.");
    const previous = snapshot.data().mobilePayBoxUrl?.trim() ?? "";
    if (previous === destination) return;

    transaction.update(ref, { mobilePayBoxUrl: destination || deleteField() });
    transaction.set(audit, {
      id: audit.id, teamId, actorId, action: "team.mobilePayDestinationChanged",
      entityType: "team", entityId: teamId,
      metadata: { previouslyConfigured: !!previous, configured: !!destination },
      createdAt: new Date().toISOString(),
    } satisfies ActivityLog);
  });
}
