import {
  type FirestoreDataConverter,
  type QueryDocumentSnapshot,
  type DocumentData,
  type WithFieldValue,
  Timestamp,
} from "firebase/firestore";
import type {
  User,
  Team,
  Membership,
  Season,
  FineRule,
  Fine,
  Payment,
  InterestCharge,
  InterestRun,
  InterestRunStatus,
  ActivityLog,
  FeatureProposal,
  PaymentStatus,
  ProposalStatus,
  Role,
  UserSeasonBalance,
} from "../../types/domain";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type TimestampLike = Timestamp | Date | string | { toDate: () => Date };

function toIso(value: TimestampLike): string {
  if (typeof value === "string") {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }

  return value.toDate().toISOString();
}

function toIsoOpt(value: TimestampLike | undefined): string | undefined {
  return value ? toIso(value) : undefined;
}

// ---------------------------------------------------------------------------
// Firestore document shapes (Timestamps in place of ISO strings, no `id`)
// ---------------------------------------------------------------------------

interface UserDoc extends DocumentData {
  name: string;
  email: string;
  avatarUrl?: string;
  createdAt: Timestamp;
}

interface TeamDoc extends DocumentData {
  name: string;
  slug: string;
  logoUrl?: string;
  mobilePayRecipient?: string; // Legacy field, deprecated
  mobilePayBoxUrl?: string;
  decemberFineEnabled?: boolean;
  createdAt: Timestamp;
}

interface MembershipDoc extends DocumentData {
  name?: string; // Legacy field, deprecated. Use User.name instead.
  userId: string;
  teamId?: string; // Legacy field, deprecated. Derive from collection path instead.
  role: Role;
  joinedAt: Timestamp;
  isActive: boolean;
  inactiveAt?: Timestamp;
  removedAt?: Timestamp;
}

interface SeasonDoc extends DocumentData {
  teamId: string;
  name: string;
  startDate: Timestamp;
  endDate?: Timestamp;
  isActive: boolean;
  totalApprovedBalance?: number;
  totalPendingBalance?: number;
  totalOutstanding?: number;
}

interface UserSeasonBalanceDoc extends DocumentData {
  userId: string;
  teamId: string;
  seasonId: string;
  outstandingBalance: number;
  pendingBalance: number;
  approvedBalance: number;
  pendingCredit?: number;
  interestBalance?: number;
  updatedAt: Timestamp;
}

interface FineRuleDoc extends DocumentData {
  teamId: string;
  title: string;
  description?: string;
  amount: number;
  emoji?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Timestamp;
}

interface FineDoc extends DocumentData {
  teamId: string;
  seasonId: string;
  fineRuleId?: string;
  title: string;
  amount: number;
  assignedTo: string[];
  assignedBy: string;
  note?: string;
  isShared: boolean;
  createdAt: Timestamp;
  deletedAt?: Timestamp;
}

interface PaymentDoc extends DocumentData {
  fineId?: string; // Legacy: single fine (deprecated)
  fineIds?: string[]; // V2: supports combined payments
  interestChargeIds?: string[]; // Interest charges included in this payment
  userId: string;
  amount: number;
  status: PaymentStatus;
  initiatedAt?: Timestamp;
  approvedAt?: Timestamp;
  approvedBy?: string;
  seasonId?: string;
  activityId?: string;
}

interface InterestChargeDoc extends DocumentData {
  userId: string;
  teamId: string;
  seasonId: string;
  amount: number;
  chargedOn: string; // ISO 8601 date (YYYY-MM-DD) - stored as string for date comparison
  month: string; // YYYY-MM (e.g., "2026-09")
  reason: string;
  triggeringFineIds?: string[];
  createdAt: Timestamp;
  deletedAt?: Timestamp;
}

interface ActivityLogDoc extends DocumentData {
  teamId: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  createdAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Converters
// toFirestore accepts WithFieldValue<T> per FirestoreDataConverter interface.
// We immediately cast to the concrete domain type since we only ever call
// setDoc/addDoc with plain domain objects (never with FieldValue sentinels in
// these field positions).
// ---------------------------------------------------------------------------

export const userConverter: FirestoreDataConverter<User, UserDoc> = {
  toFirestore(modelObject: WithFieldValue<User>): UserDoc {
    const user = modelObject as User;
    return {
      name: user.name,
      email: user.email,
      ...(user.avatarUrl !== undefined && { avatarUrl: user.avatarUrl }),
      createdAt: Timestamp.fromDate(new Date(user.createdAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<UserDoc>): User {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      name: d.name,
      email: d.email,
      avatarUrl: d.avatarUrl,
      createdAt: toIso(d.createdAt),
    };
  },
};

export const teamConverter: FirestoreDataConverter<Team, TeamDoc> = {
  toFirestore(modelObject: WithFieldValue<Team>): TeamDoc {
    const team = modelObject as Team;
    return {
      name: team.name,
      ...(team.decemberFineEnabled !== undefined && { decemberFineEnabled: team.decemberFineEnabled }),
      slug: team.slug,
      ...(team.logoUrl !== undefined && { logoUrl: team.logoUrl }),
      ...(team.mobilePayBoxUrl !== undefined && {
        mobilePayBoxUrl: team.mobilePayBoxUrl,
      }),
      createdAt: Timestamp.fromDate(new Date(team.createdAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<TeamDoc>): Team {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      name: d.name,
      slug: d.slug,
      logoUrl: d.logoUrl,
      decemberFineEnabled: d.decemberFineEnabled === true,
      mobilePayBoxUrl: d.mobilePayBoxUrl ?? d.mobilePayRecipient, // Fallback for backward compatibility
      createdAt: toIso(d.createdAt),
    };
  },
};

export const membershipConverter: FirestoreDataConverter<Membership, MembershipDoc> = {
  toFirestore(modelObject: WithFieldValue<Membership>): MembershipDoc {
    const m = modelObject as Membership;
    return {
      userId: m.userId,
      role: m.role,
      joinedAt: Timestamp.fromDate(new Date(m.joinedAt)),
      isActive: m.isActive,
      ...(m.inactiveAt !== undefined && { inactiveAt: Timestamp.fromDate(new Date(m.inactiveAt)) }),
      ...(m.removedAt !== undefined && { removedAt: Timestamp.fromDate(new Date(m.removedAt)) }),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<MembershipDoc>): Membership {
    const d = snapshot.data() as Record<string, unknown>;

    // Extract teamId from the document path: teams/{teamId}/members/{userId}
    const pathSegments = snapshot.ref.path.split("/");
    const isValidMembershipPath =
      pathSegments.length >= 4 &&
      pathSegments[0] === "teams" &&
      pathSegments[2] === "members";

    if (!isValidMembershipPath) {
      throw new Error(
        `Invalid membership document path '${snapshot.ref.path}'. Expected teams/{teamId}/members/{userId}.`,
      );
    }

    const teamId = pathSegments[1];

    let role = (d.role as string) || "member";

    // Backward compatibility: Check for old admin field names if role is not set
    // This handles legacy data that still has isTeamAdmin, isSuperAdmin, or isAdmin fields
    if (role === "member" && (d.isTeamAdmin === true || d.isSuperAdmin === true || d.isAdmin === true)) {
      const oldFields = [];
      if (d.isTeamAdmin === true) oldFields.push("isTeamAdmin");
      if (d.isSuperAdmin === true) oldFields.push("isSuperAdmin");
      if (d.isAdmin === true) oldFields.push("isAdmin");
      console.log(`[converter] Converting legacy admin fields to role:admin`, {
        userId: d.userId,
        legacyFields: oldFields,
      });
      role = "admin";
    }

    return {
      id: snapshot.id,
      userId: d.userId as string,
      teamId,
      role: role as "member" | "admin",
      joinedAt: toIso(d.joinedAt as Timestamp),
      isActive: typeof d.isActive === "boolean" ? d.isActive : true,
      inactiveAt: toIsoOpt(d.inactiveAt as Timestamp | undefined),
      removedAt: toIsoOpt(d.removedAt as Timestamp | undefined),
    };
  },
};

export const seasonConverter: FirestoreDataConverter<Season, SeasonDoc> = {
  toFirestore(modelObject: WithFieldValue<Season>): SeasonDoc {
    const s = modelObject as Season;
    return {
      teamId: s.teamId,
      name: s.name,
      startDate: Timestamp.fromDate(new Date(s.startDate)),
      ...(s.endDate !== undefined && {
        endDate: Timestamp.fromDate(new Date(s.endDate)),
      }),
      isActive: s.isActive,
      ...(s.totalApprovedBalance !== undefined && {
        totalApprovedBalance: s.totalApprovedBalance,
      }),
      ...(s.totalPendingBalance !== undefined && {
        totalPendingBalance: s.totalPendingBalance,
      }),
      ...(s.totalOutstanding !== undefined && {
        totalOutstanding: s.totalOutstanding,
      }),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<SeasonDoc>): Season {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      teamId: d.teamId,
      name: d.name,
      startDate: toIso(d.startDate),
      endDate: toIsoOpt(d.endDate),
      isActive: d.isActive,
      totalApprovedBalance: d.totalApprovedBalance,
      totalPendingBalance: d.totalPendingBalance,
      totalOutstanding: d.totalOutstanding,
    };
  },
};

export const userSeasonBalanceConverter: FirestoreDataConverter<
  UserSeasonBalance,
  UserSeasonBalanceDoc
> = {
  toFirestore(modelObject: WithFieldValue<UserSeasonBalance>): UserSeasonBalanceDoc {
    const b = modelObject as UserSeasonBalance;
    return {
      userId: b.userId,
      teamId: b.teamId,
      seasonId: b.seasonId,
      outstandingBalance: b.outstandingBalance,
      pendingBalance: b.pendingBalance,
      approvedBalance: b.approvedBalance,
      ...(b.pendingCredit !== undefined && { pendingCredit: b.pendingCredit }),
      ...(b.interestBalance !== undefined && { interestBalance: b.interestBalance }),
      updatedAt: Timestamp.fromDate(new Date(b.updatedAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<UserSeasonBalanceDoc>): UserSeasonBalance {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      userId: d.userId,
      teamId: d.teamId,
      seasonId: d.seasonId,
      outstandingBalance: d.outstandingBalance ?? 0,
      pendingBalance: d.pendingBalance ?? 0,
      approvedBalance: d.approvedBalance ?? 0,
      pendingCredit: d.pendingCredit ?? 0,
      interestBalance: d.interestBalance ?? 0,
      updatedAt: toIso(d.updatedAt),
    };
  },
};

export const fineRuleConverter: FirestoreDataConverter<FineRule, FineRuleDoc> = {
  toFirestore(modelObject: WithFieldValue<FineRule>): FineRuleDoc {
    const r = modelObject as FineRule;
    return {
      teamId: r.teamId,
      title: r.title,
      ...(r.description !== undefined && { description: r.description }),
      amount: r.amount,
      ...(r.emoji !== undefined && { emoji: r.emoji }),
      isActive: r.isActive,
      createdBy: r.createdBy,
      createdAt: Timestamp.fromDate(new Date(r.createdAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<FineRuleDoc>): FineRule {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      teamId: d.teamId,
      title: d.title,
      description: d.description,
      amount: d.amount,
      emoji: d.emoji,
      isActive: d.isActive,
      createdBy: d.createdBy,
      createdAt: toIso(d.createdAt),
    };
  },
};

export const fineConverter: FirestoreDataConverter<Fine, FineDoc> = {
  toFirestore(modelObject: WithFieldValue<Fine>): FineDoc {
    const f = modelObject as Fine;
    return {
      teamId: f.teamId,
      seasonId: f.seasonId,
      ...(f.fineRuleId !== undefined && { fineRuleId: f.fineRuleId }),
      title: f.title,
      amount: f.amount,
      assignedTo: f.assignedTo,
      assignedBy: f.assignedBy,
      ...(f.note !== undefined && { note: f.note }),
      isShared: f.isShared,
      createdAt: Timestamp.fromDate(new Date(f.createdAt)),
      ...(f.deletedAt !== undefined && {
        deletedAt: Timestamp.fromDate(new Date(f.deletedAt)),
      }),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<FineDoc>): Fine {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      teamId: d.teamId,
      seasonId: d.seasonId,
      fineRuleId: d.fineRuleId,
      title: d.title,
      amount: d.amount,
      assignedTo: d.assignedTo,
      assignedBy: d.assignedBy,
      note: d.note,
      isShared: d.isShared,
      createdAt: toIso(d.createdAt),
      deletedAt: toIsoOpt(d.deletedAt),
    };
  },
};

export const paymentConverter: FirestoreDataConverter<Payment, PaymentDoc> = {
  toFirestore(modelObject: WithFieldValue<Payment>): PaymentDoc {
    const p = modelObject as Payment;
    return {
      ...(p.fineId !== undefined && { fineId: p.fineId }),
      ...(p.fineIds !== undefined && { fineIds: p.fineIds }),
      ...(p.interestChargeIds !== undefined && p.interestChargeIds.length > 0 && { interestChargeIds: p.interestChargeIds }),
      userId: p.userId,
      amount: p.amount,
      status: p.status,
      ...(p.initiatedAt !== undefined && {
        initiatedAt: Timestamp.fromDate(new Date(p.initiatedAt)),
      }),
      ...(p.approvedAt !== undefined && {
        approvedAt: Timestamp.fromDate(new Date(p.approvedAt)),
      }),
      ...(p.approvedBy !== undefined && { approvedBy: p.approvedBy }),
      ...(p.seasonId !== undefined && { seasonId: p.seasonId }),
      ...(p.activityId !== undefined && { activityId: p.activityId }),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<PaymentDoc>): Payment {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      fineId: d.fineId,
      fineIds: d.fineIds,
      interestChargeIds: d.interestChargeIds,
      userId: d.userId,
      amount: d.amount,
      status: d.status,
      initiatedAt: toIsoOpt(d.initiatedAt),
      approvedAt: toIsoOpt(d.approvedAt),
      approvedBy: d.approvedBy,
      ...(d.seasonId !== undefined && { seasonId: d.seasonId }),
      ...(d.activityId !== undefined && { activityId: d.activityId }),
    };
  },
};

export const interestChargeConverter: FirestoreDataConverter<
  InterestCharge,
  InterestChargeDoc
> = {
  toFirestore(modelObject: WithFieldValue<InterestCharge>): InterestChargeDoc {
    const ic = modelObject as InterestCharge;
    return {
      userId: ic.userId,
      teamId: ic.teamId,
      seasonId: ic.seasonId,
      amount: ic.amount,
      chargedOn: ic.chargedOn,
      month: ic.month,
      reason: ic.reason,
      ...(ic.triggeringFineIds !== undefined && { triggeringFineIds: ic.triggeringFineIds }),
      createdAt: Timestamp.fromDate(new Date(ic.createdAt)),
      ...(ic.deletedAt !== undefined && {
        deletedAt: Timestamp.fromDate(new Date(ic.deletedAt)),
      }),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<InterestChargeDoc>): InterestCharge {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      userId: d.userId,
      teamId: d.teamId,
      seasonId: d.seasonId,
      amount: d.amount,
      chargedOn: d.chargedOn,
      month: d.month,
      reason: d.reason,
      triggeringFineIds: d.triggeringFineIds ?? [],
      createdAt: toIso(d.createdAt),
      deletedAt: toIsoOpt(d.deletedAt),
    };
  },
};

// ---------------------------------------------------------------------------
// InterestRun
// ---------------------------------------------------------------------------

interface InterestRunDoc extends DocumentData {
  teamId: string;
  seasonId: string;
  month: string;
  status: InterestRunStatus;
  candidateUserIds: string[];
  excludedUserIds: string[];
  chargesCreated: number;
  approvedBy?: string;
  approvedAt?: Timestamp;
  createdAt: Timestamp;
}

export const interestRunConverter: FirestoreDataConverter<InterestRun, InterestRunDoc> = {
  toFirestore(modelObject: WithFieldValue<InterestRun>): InterestRunDoc {
    const r = modelObject as InterestRun;
    return {
      teamId: r.teamId,
      seasonId: r.seasonId,
      month: r.month,
      status: r.status,
      candidateUserIds: r.candidateUserIds,
      excludedUserIds: r.excludedUserIds,
      chargesCreated: r.chargesCreated,
      ...(r.approvedBy !== undefined && { approvedBy: r.approvedBy }),
      ...(r.approvedAt !== undefined && {
        approvedAt: Timestamp.fromDate(new Date(r.approvedAt)),
      }),
      createdAt: Timestamp.fromDate(new Date(r.createdAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<InterestRunDoc>): InterestRun {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      teamId: d.teamId,
      seasonId: d.seasonId,
      month: d.month,
      status: d.status,
      candidateUserIds: d.candidateUserIds ?? [],
      excludedUserIds: d.excludedUserIds ?? [],
      chargesCreated: d.chargesCreated ?? 0,
      approvedBy: d.approvedBy,
      approvedAt: toIsoOpt(d.approvedAt),
      createdAt: toIso(d.createdAt),
    };
  },
};

export const activityLogConverter: FirestoreDataConverter<ActivityLog, ActivityLogDoc> = {  toFirestore(modelObject: WithFieldValue<ActivityLog>): ActivityLogDoc {
    const log = modelObject as ActivityLog;
    // Clean metadata: remove undefined values (Firestore doesn't allow them)
    const cleanMetadata = log.metadata
      ? Object.fromEntries(
          Object.entries(log.metadata).filter(([, v]) => v !== undefined)
        )
      : undefined;
    return {
      teamId: log.teamId,
      actorId: log.actorId,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      ...(cleanMetadata !== undefined && Object.keys(cleanMetadata).length > 0 && { metadata: cleanMetadata }),
      createdAt: Timestamp.fromDate(new Date(log.createdAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<ActivityLogDoc>): ActivityLog {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      teamId: d.teamId,
      actorId: d.actorId,
      action: d.action as ActivityLog["action"],
      entityType: d.entityType,
      entityId: d.entityId,
      metadata: d.metadata,
      createdAt: toIso(d.createdAt),
    };
  },
};

// ---------------------------------------------------------------------------
// FeatureProposal
// ---------------------------------------------------------------------------

interface FeatureProposalDoc extends DocumentData {
  title: string;
  problem: string;
  desiredOutcome: string;
  creatorId: string;
  creatorName: string;
  whereInApp?: string;
  priority?: 1 | 2 | 3 | 4;
  status: ProposalStatus;
  statusUpdatedAt?: Timestamp;
  githubIssueId?: string;
  githubIssueNumber?: number;
  githubIssueUrl?: string;
  githubIssueRepo?: string;
  exportedToGithubAt?: Timestamp;
  approvedAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export const featureProposalConverter: FirestoreDataConverter<FeatureProposal, FeatureProposalDoc> = {
  toFirestore(modelObject: WithFieldValue<FeatureProposal>): FeatureProposalDoc {
    const p = modelObject as FeatureProposal;
    return {
      title: p.title,
      problem: p.problem,
      desiredOutcome: p.desiredOutcome,
      creatorId: p.creatorId,
      creatorName: p.creatorName,
      ...(p.whereInApp !== undefined && { whereInApp: p.whereInApp }),
      ...(p.priority !== undefined && { priority: p.priority }),
      status: p.status,
      ...(p.statusUpdatedAt !== undefined && {
        statusUpdatedAt: Timestamp.fromDate(new Date(p.statusUpdatedAt)),
      }),
      ...(p.githubIssueId !== undefined && { githubIssueId: p.githubIssueId }),
      ...(p.githubIssueNumber !== undefined && { githubIssueNumber: p.githubIssueNumber }),
      ...(p.githubIssueUrl !== undefined && { githubIssueUrl: p.githubIssueUrl }),
      ...(p.githubIssueRepo !== undefined && { githubIssueRepo: p.githubIssueRepo }),
      ...(p.exportedToGithubAt !== undefined && {
        exportedToGithubAt: Timestamp.fromDate(new Date(p.exportedToGithubAt)),
      }),
      ...(p.approvedAt !== undefined && {
        approvedAt: Timestamp.fromDate(new Date(p.approvedAt)),
      }),
      createdAt: Timestamp.fromDate(new Date(p.createdAt)),
      updatedAt: Timestamp.fromDate(new Date(p.updatedAt)),
    };
  },
  fromFirestore(snapshot: QueryDocumentSnapshot<FeatureProposalDoc>): FeatureProposal {
    const d = snapshot.data();
    return {
      id: snapshot.id,
      title: d.title,
      problem: d.problem,
      desiredOutcome: d.desiredOutcome,
      creatorId: d.creatorId ?? "",
      creatorName: d.creatorName ?? "Ukendt bruger",
      whereInApp: d.whereInApp,
      priority: d.priority,
      status: d.status,
      statusUpdatedAt: toIsoOpt(d.statusUpdatedAt),
      githubIssueId: d.githubIssueId,
      githubIssueNumber: d.githubIssueNumber,
      githubIssueUrl: d.githubIssueUrl,
      githubIssueRepo: d.githubIssueRepo,
      exportedToGithubAt: toIsoOpt(d.exportedToGithubAt),
      approvedAt: toIsoOpt(d.approvedAt),
      createdAt: toIso(d.createdAt),
      updatedAt: toIso(d.updatedAt),
    };
  },
};
