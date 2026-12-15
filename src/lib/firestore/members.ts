import { getFunctions, httpsCallable } from "firebase/functions";
import {
  getDoc,
  getDocs,
  doc,
  writeBatch,
  runTransaction,
  collectionGroup,
  query,
  where,
  deleteDoc,
  deleteField,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "../firebase";
import { membersCol, memberDoc, activityLogCol, finesCol, userDoc, userSeasonBalancesCol } from "./refs";
import { membershipConverter } from "./converters";
import { getUsers } from "./users";
import type { Membership, ActivityLog, Fine, UserSeasonBalance } from "../../types/domain";

type MembershipWriteData = Pick<
  Membership,
  "userId" | "role" | "joinedAt" | "isActive"
>;

export async function joinDefaultTeam(): Promise<Membership | null> {
  const join = httpsCallable<void, { teamId: string } | null>(getFunctions(), "joinDefaultActivityTeam");
  const { data } = await join();
  if (!data) return null;
  return auth.currentUser ? getMembership(data.teamId, auth.currentUser.uid) : null;
}

export async function getMemberships(teamId: string): Promise<Membership[]> {
  const snap = await getDocs(membersCol(teamId));
  return snap.docs.map((d) => d.data());
}

export async function getMembership(
  teamId: string,
  membershipId: string,
): Promise<Membership | null> {
  const snap = await getDoc(memberDoc(teamId, membershipId));
  return snap.exists() ? snap.data() : null;
}

export async function getActiveMembershipsForUser(
  userId: string,
): Promise<Membership[]> {
  const membersGroup = collectionGroup(db, "members").withConverter(
    membershipConverter,
  );
  const activeMembershipsQuery = query(
    membersGroup,
    where("userId", "==", userId),
    where("isActive", "==", true),
  );

  const snap = await getDocs(activeMembershipsQuery);
  return snap.docs.map((d) => d.data());
}

/**
 * Creates or updates a membership and writes an ActivityLog entry atomically.
 *
 * The Firestore document ID is always the `userId` so that security rules can
 * resolve role via `get(/teams/{teamId}/members/{request.auth.uid})`.
 * This enforces one active membership per user per team at the document level.
 *
 * Note: `name` and `teamId` are deprecated fields no longer stored with membership.
 * TeamId is derived from the collection path. Name is always fetched from User.name.
 */
export async function upsertMembership(
  data: MembershipWriteData,
  actorId: string,
  action: "member.added" | "member.roleChanged",
  teamId: string,
): Promise<Membership> {
  const memberRef = memberDoc(teamId, data.userId);
  const logRef = doc(activityLogCol(teamId));

  if (action === "member.roleChanged") {
    return runTransaction(db, async (transaction) => {
      const current = await transaction.get(memberRef);
      if (!current.exists() || !current.data().isActive) throw new Error("Medlemskabet er ikke aktivt.");
      const existing = current.data();
      if (existing.role === data.role) return existing;

      transaction.update(memberRef, { role: data.role });
      transaction.set(logRef, {
        id: logRef.id, teamId, actorId, action, entityType: "membership", entityId: memberRef.id,
        metadata: { userId: data.userId, previousRole: existing.role, role: data.role },
        createdAt: new Date().toISOString(),
      } satisfies ActivityLog);
      return { ...existing, role: data.role };
    });
  }

  const batch = writeBatch(db);
  const membershipDoc: MembershipWriteData = {
    userId: data.userId,
    role: data.role,
    joinedAt: data.joinedAt,
    isActive: data.isActive,
  };
  const membership: Membership = { ...membershipDoc, id: data.userId, teamId };
  batch.set(memberRef, membershipDoc);

  const logEntry: ActivityLog = {
    id: logRef.id,
    teamId,
    actorId,
    action,
    entityType: "membership",
    entityId: memberRef.id,
    metadata: { userId: data.userId, role: data.role },
    createdAt: new Date().toISOString(),
  };
  batch.set(logRef, logEntry);

  await batch.commit();
  return membership;
}

/**
 * Ensures all user profiles have an active membership in the given team.
 * Missing memberships are created as `member`.
 */
export async function backfillTeamMembershipsForAllUsers(
  teamId: string,
): Promise<{ created: number; existing: number }> {
  const actorId = auth.currentUser?.uid;
  if (!actorId) throw new Error("Log ind for at tilføje medlemmer.");
  const [users, currentMemberships] = await Promise.all([
    getUsers(),
    getMemberships(teamId),
  ]);

  const existingUserIds = new Set(currentMemberships.map((m) => m.userId));

  let batch = writeBatch(db);
  let pendingWrites = 0;
  let created = 0;
  let existing = 0;

  for (const user of users) {
    if (existingUserIds.has(user.id)) {
      existing += 1;
      continue;
    }

    const membership: Membership = {
      id: user.id,
      userId: user.id,
      teamId,
      role: "member",
      joinedAt: new Date().toISOString(),
      isActive: true,
    };

    batch.set(memberDoc(teamId, user.id), membership);
    const audit = doc(activityLogCol(teamId));
    batch.set(audit, {
      id: audit.id, teamId, actorId, action: "member.added", entityType: "membership",
      entityId: user.id, metadata: { userId: user.id }, createdAt: membership.joinedAt,
    } satisfies ActivityLog);
    pendingWrites += 2;
    created += 1;

    if (pendingWrites >= 450) {
      await batch.commit();
      batch = writeBatch(db);
      pendingWrites = 0;
    }
  }

  if (pendingWrites > 0) {
    await batch.commit();
  }

  return { created, existing };
}

export async function setMemberActive(
  teamId: string,
  userId: string,
  isActive: boolean,
  actorId: string,
): Promise<Membership> {
  if (!isActive && userId === actorId) {
    throw new Error("Du kan ikke gøre dig selv inaktiv.");
  }

  const memberRef = memberDoc(teamId, userId);
  const logRef = doc(activityLogCol(teamId));
  const now = new Date().toISOString();

  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(memberRef);
    if (!snapshot.exists()) throw new Error(`Membership not found for user ${userId}`);
    const existing = snapshot.data();
    if (existing.removedAt) throw new Error("Medlemmet er fjernet og skal oprettes på ny.");
    if (existing.isActive === isActive) return existing;
    if (isActive && !existing.inactiveAt) {
      throw new Error("Kun inaktive medlemmer kan genaktiveres.");
    }

    const action = isActive ? "member.reactivated" : "member.deactivated";
    transaction.update(memberRef, {
      isActive,
      inactiveAt: isActive ? deleteField() : serverTimestamp(),
    });
    transaction.set(logRef, {
      id: logRef.id,
      teamId,
      actorId,
      action,
      entityType: "membership",
      entityId: userId,
      metadata: { userId, previousIsActive: existing.isActive, isActive },
      createdAt: now,
    } satisfies ActivityLog);

    return {
      ...existing,
      isActive,
      inactiveAt: isActive ? undefined : now,
    };
  });
}

/**
 * Deactivates a membership and soft-deletes all fines assigned to that user.
 * Resets all pending tournament credits to 0 (F031).
 * Writes a member.removed ActivityLog entry and individual fine.deleted entries.
 * Processes fines and credits in batches to stay within Firestore's 500-op limit.
 */
export async function removeMember(
  teamId: string,
  userId: string,
  actorId: string,
): Promise<void> {
  const memberRef = memberDoc(teamId, userId);
  const memberSnap = await getDoc(memberRef);
  if (!memberSnap.exists()) throw new Error(`Membership not found for user ${userId}`);

  const existing = memberSnap.data();

  // Deactivate membership + write member.removed log
  const memberBatch = writeBatch(db);
  memberBatch.set(memberRef, {
    ...existing,
    isActive: false,
    inactiveAt: existing.inactiveAt,
    removedAt: new Date().toISOString(),
  });

  const logColRef = activityLogCol(teamId);
  const removedLogRef = doc(logColRef);
  const removedLog: ActivityLog = {
    id: removedLogRef.id,
    teamId,
    actorId,
    action: "member.removed",
    entityType: "membership",
    entityId: userId,
    metadata: { userId, role: existing.role },
    createdAt: new Date().toISOString(),
  };
  memberBatch.set(removedLogRef, removedLog);
  await memberBatch.commit();

  // Soft-delete all active fines assigned to this user
  const finesSnap = await getDocs(
    query(finesCol(teamId), where("assignedTo", "array-contains", userId)),
  );
  const activeFines = finesSnap.docs.filter((d) => !d.data().deletedAt);
  
  const MAX_OPS = 450;
  const now = new Date().toISOString();
  let fineBatch = writeBatch(db);
  let opsCount = 0;

  for (const fineDocSnap of activeFines) {
    const fine = fineDocSnap.data() as Fine;
    fineBatch.set(fineDocSnap.ref, { ...fine, deletedAt: now });

    const fineLogRef = doc(logColRef);
    const fineLog: ActivityLog = {
      id: fineLogRef.id,
      teamId,
      actorId,
      action: "fine.deleted",
      entityType: "fine",
      entityId: fineDocSnap.id,
      metadata: { title: fine.title, amount: fine.amount, assignedTo: fine.assignedTo, reason: "member.removed" },
      createdAt: now,
    };
    fineBatch.set(fineLogRef, fineLog);

    opsCount += 2;
    if (opsCount >= MAX_OPS) {
      await fineBatch.commit();
      fineBatch = writeBatch(db);
      opsCount = 0;
    }
  }

  if (opsCount > 0) {
    await fineBatch.commit();
  }

  // Reset all unpaid balances and pending credits for all seasons.
  // When a member is removed their fines are soft-deleted above, but the
  // UserSeasonBalance documents are not automatically updated by that batch.
  // We must explicitly zero out outstandingBalance and pendingBalance here so
  // that team aggregate totals (e.g. "SKYLDIGT" on TeamOverview) stay correct.
  const balancesSnap = await getDocs(
    query(
      userSeasonBalancesCol(teamId),
      where("userId", "==", userId),
    ),
  );

  const balancesToReset = balancesSnap.docs.filter((d) => {
    const balance = d.data() as UserSeasonBalance;
    return (
      balance.outstandingBalance > 0 ||
      balance.pendingBalance > 0 ||
      (balance.pendingCredit ?? 0) > 0
    );
  });

  if (balancesToReset.length > 0) {
    let balanceBatch = writeBatch(db);
    let balanceOpsCount = 0;

    for (const balanceDocSnap of balancesToReset) {
      const balance = balanceDocSnap.data() as UserSeasonBalance;
      const creditLost = balance.pendingCredit ?? 0;

      const updated: UserSeasonBalance = {
        ...balance,
        outstandingBalance: 0,
        pendingBalance: 0,
        pendingCredit: 0,
        updatedAt: now,
      };
      balanceBatch.set(balanceDocSnap.ref, updated);

      if (creditLost > 0) {
        const creditLogRef = doc(logColRef);
        balanceBatch.set(creditLogRef, {
          id: creditLogRef.id,
          teamId,
          actorId,
          action: "credit.expired",
          entityType: "userSeasonBalance",
          entityId: balance.id,
          metadata: { userId, creditLost },
          createdAt: now,
        } satisfies ActivityLog);
        balanceOpsCount += 1;
      }

      const balanceLogRef = doc(logColRef);
      balanceBatch.set(balanceLogRef, {
        id: balanceLogRef.id,
        teamId,
        actorId,
        action: "balance.updated",
        entityType: "userSeasonBalance",
        entityId: balance.id,
        metadata: {
          userId,
          seasonId: balance.seasonId,
          delta: {
            outstandingBalance: -balance.outstandingBalance,
            pendingBalance: -balance.pendingBalance,
          },
          trigger: "member.removed",
        },
        createdAt: now,
      } satisfies ActivityLog);

      balanceOpsCount += 2;
      if (balanceOpsCount >= MAX_OPS) {
        await balanceBatch.commit();
        balanceBatch = writeBatch(db);
        balanceOpsCount = 0;
      }
    }

    if (balanceOpsCount > 0) {
      await balanceBatch.commit();
    }
  }

  // Delete the user document from the users collection
  await deleteDoc(userDoc(userId));
}