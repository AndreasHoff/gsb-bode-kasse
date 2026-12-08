// Public API for the Firestore data access layer.
// Features import from here — never path-walk into subfiles.

export type { ActivityLogAction, LogActivityInput, ActivityLogCursor } from "./activityLog";
export { logActivity, getActivityLogEntries } from "./activityLog";

export { getTeam, createTeam, getTeams } from "./teams";

export { getUserProfile, getUsers, getUsersByIds, ensureUserProfile, updateUserProfile, resetUserFinancialTotals, wipeFineDataForTeam } from "./users";

export {
  getMemberships,
  getMembership,
  getActiveMembershipsForUser,
  backfillTeamMembershipsForAllUsers,
  upsertMembership,
  removeMember,
} from "./members";

export type { MemberSnapshot } from "./members-snapshot";
export { getMemberSnapshot, getTeamMemberSnapshots } from "./members-snapshot";

export {
  getSeasons,
  getActiveSeason,
  getSeason,
  createSeason,
  closeSeason,
} from "./seasons";

export {
  getUserSeasonBalance,
  getOrCreateUserSeasonBalance,
  updateUserSeasonBalance,
  applySeasonDeltas,
  getSeasonBalances,
  getUserBalances,
} from "./balances";
export type { BalanceDelta, SeasonDeltaAccumulator } from "./balances";

export {
  getFineRules,
  getFineRule,
  createFineRule,
  updateFineRule,
  deactivateFineRule,
  bulkCreateFineRules,
} from "./fineRules";

export {
  getFines,
  getFinesForUser,
  subscribeToFinesForUser,
  getFine,
  assignFine,
  assignFineWithPayment,
  softDeleteFine,
  restoreFine,
  removeMemberFromFine,
  bulkSoftDeleteFines,
  bulkRestoreFines,
} from "./fines";

export {
  getPayments,
  getPaymentsForUser,
  subscribeToPaymentsForUser,
  getPayment,
  createPayment,
  initiatePayment,
  createCombinedPayment,
  approvePayment,
  disputePayment,
  getPendingPayments,
  getClaimedPaymentCount,
  getApprovedPayments,
  getPaymentsForReconciliation,
  refundPayment,
  reconcilePayment,
} from "./payments";

export {
  getInterestChargesForUser,
  subscribeToInterestChargesForUser,
  getInterestChargesForSeason,
  getInterestCharges,
  getInterestCharge,
  createInterestCharge,
  softDeleteInterestCharge,
} from "./interest-charges";

export {
  getInterestRunForMonth,
  getPendingInterestRunForTeam,
  exemptMemberFromInterestRun,
  approveInterestRun,
  skipInterestRun,
} from "./interest-runs";

export type { CreateProposalInput, UpdateProposalInput } from "./proposals";
export {
  getProposals,
  getProposal,
  createProposal,
  updateProposal,
  updateProposalStatus,
  approveProposal,
} from "./proposals";

export type { ReconciliationResult } from "./reconciliation";
export { reconcileSeasonTotals, reconcileAllSeasons } from "./reconciliation";

export {
  awardTournamentCredit,
  expireSeasonCredits,
  calculatePendingCreditApplication,
  TOURNAMENT_CREDIT_AMOUNT,
} from "./credits";
