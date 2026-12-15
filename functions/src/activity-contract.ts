export const activityCategories = {
  "fine.assigned": "fine",
  "fine.deleted": "fine",
  "fine.restored": "fine",
  "fine.memberRemoved": "fine",
  "rule.created": "rule",
  "rule.updated": "rule",
  "rule.deactivated": "rule",
  "rule.proposal_created": "rule",
  "rule.proposal_approved": "rule",
  "rule.proposal_denied": "rule",
  "rule.proposal_withdrawn": "rule",
  "payment.initiated": "payment",
  "payment.claimed": "payment",
  "payment.approved": "payment",
  "payment.denied": "payment",
  "payment.disputed": "payment",
  "payment.refunded": "payment",
  "payment.reconciled": "payment",
  "interest.charged": "interest",
  "interest.deleted": "interest",
  "member.added": "member",
  "member.roleChanged": "member",
  "member.deactivated": "member",
  "member.reactivated": "member",
  "member.removed": "member",
  "season.created": "season",
  "season.closed": "season",
  "credit.tournament_awarded": "credit",
  "credit.applied": "credit",
  "credit.expired": "credit",
} as const;

export type ActivityAction = keyof typeof activityCategories;
export type AuditAction = ActivityAction
  | "balance.updated"
  | "interest.exempted"
  | "interest.run.approved"
  | "interest.run.skipped"
  | "payment.created"
  | "rule.proposal_updated"
  | "team.mobilePayDestinationChanged"
  | "maintenance.bulkReset"
  | "season.balancesRepaired";

export type ActivityMemberRole = "member" | "admin";

export type ActivityCategory = (typeof activityCategories)[ActivityAction];

export interface ActivityFeedFields {
  version: 1;
  action: ActivityAction;
  category: ActivityCategory;
  entityId: string;
  actorName: string;
  memberIds: string[];
  subjectIds: string[];
  subjectNames: string[];
  linkMemberId?: string;
  title?: string;
  amount?: number;
  previousAmount?: number;
  role?: ActivityMemberRole;
  previousRole?: ActivityMemberRole;
  appliedImmediately?: boolean;
  chargedOn?: string;
}
