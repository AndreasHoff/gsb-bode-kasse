import type { ActivityFeedFields, AuditAction } from "../../functions/src/activity-contract";
// Domain entity types for the GSB Bødekasse platform

export type Role = "member" | "admin";

export type PaymentStatus = "unpaid" | "pending" | "claimed" | "approved" | "disputed";

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  createdAt: string;
  outstandingFineBalance?: number; // New field for outstanding balance
  totalPaidAmount?: number;     // New field for total paid amount
}

export interface Team {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string;
  mobilePayBoxUrl?: string;
  decemberFineEnabled?: boolean;
  createdAt: string;
}

export interface Membership {
  id: string;
  userId: string;
  teamId: string;
  role: Role;
  joinedAt: string;
  isActive: boolean;
  inactiveAt?: string;
  removedAt?: string;
}

export interface Season {
  id: string;
  teamId: string;
  name: string;
  startDate: string;
  endDate?: string;
  isActive: boolean;
  totalApprovedBalance?: number;
  totalPendingBalance?: number;
  totalOutstanding?: number;
}

export interface FineRule {
  id: string;
  teamId: string;
  title: string;
  description?: string;
  amount: number;
  emoji?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export type FineRuleProposalStatus = "pending" | "approved" | "denied";

export interface FineRuleProposal {
  id: string;
  teamId: string;
  seasonId: string;
  title: string;
  description?: string;
  amount: number;
  emoji?: string;
  status: FineRuleProposalStatus;
  proposedBy: string;
  proposedByName: string;
  createdAt: string;
  approvedAt?: string;
  deniedAt?: string;
}

export interface Fine {
  id: string;
  teamId: string;
  seasonId: string;
  fineRuleId?: string;
  title: string;
  amount: number;
  assignedTo: string[];
  assignedBy: string;
  note?: string;
  isShared: boolean;
  createdAt: string;
  deletedAt?: string;
}

export interface Payment {
  id: string;
  fineId?: string; // Legacy: single fine (deprecated, kept for backward compatibility)
  fineIds?: string[]; // V2: supports combined payments
  interestChargeIds?: string[]; // Interest charges included in this payment
  userId: string;
  amount: number;
  status: PaymentStatus;
  initiatedAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  seasonId?: string; // Season whose balance was updated at registration
  activityId?: string; // Audit record for the last payment transition
}

export interface InterestCharge {
  id: string;
  userId: string;
  teamId: string;
  seasonId: string;
  amount: number; // Always 5 DKK
  chargedOn: string; // ISO 8601 date (YYYY-MM-DD)
  month: string; // YYYY-MM (e.g., "2026-09" for Sept fines)
  reason: string; // "monthly_outstanding_fine_interest"
  triggeringFineIds?: string[]; // Which fines triggered this charge
  createdAt: string;
  deletedAt?: string;
}

export type InterestRunStatus = "pending_review" | "approved" | "skipped";

export interface InterestRun {
  id: string;
  teamId: string;
  seasonId: string;
  month: string; // YYYY-MM (the month whose fines this run covers)
  status: InterestRunStatus;
  candidateUserIds: string[];
  excludedUserIds: string[];
  chargesCreated: number;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
}

export interface ActivityFeedEntry extends ActivityFeedFields {
  id: string;
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  teamId: string;
  actorId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface UserSeasonBalance {
  id: string;
  userId: string;
  teamId: string;
  seasonId: string;
  outstandingBalance: number;
  pendingBalance: number;
  approvedBalance: number;
  pendingCredit?: number; // Tournament credit to apply to next fine (DKK)
  interestBalance?: number; // Sum of unpaid InterestCharge amounts (DKK)
  updatedAt: string;
}

export type ProposalStatus =
  | "new"
  | "triaged"
  | "planned"
  | "implemented"
  | "done"
  | "abandoned";

export interface FeatureProposal {
  id: string;
  title: string;
  problem: string;
  desiredOutcome: string;
  creatorId: string;
  creatorName: string;
  whereInApp?: string;
  priority?: 1 | 2 | 3 | 4;
  status: ProposalStatus;
  statusUpdatedAt?: string;
  githubIssueId?: string;
  githubIssueNumber?: number;
  githubIssueUrl?: string;
  githubIssueRepo?: string;
  exportedToGithubAt?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  teamId: string;
  type: "payment.approved" | "payment.denied";
  paymentId: string;
  message: string;
  read: boolean;
  createdAt: string;
  deletedAt?: string;
}
