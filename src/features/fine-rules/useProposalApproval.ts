import { useState } from "react";
import { doc, runTransaction } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { activityLogCol, fineRuleDoc, fineRuleProposalDoc } from "../../lib/firestore/refs";
import type { ActivityLog, FineRuleProposal } from "../../types/domain";

export function useProposalApproval() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function review(teamId: string, proposalId: string, adminId: string, approved: boolean) {
    setLoading(true);
    setError(null);
    const proposalRef = fineRuleProposalDoc(teamId, proposalId);
    const ruleRef = fineRuleDoc(teamId, `proposal-${proposalId}`);
    const logRef = doc(activityLogCol(teamId));

    try {
      return await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(proposalRef);
        if (!snapshot.exists()) {
          if (approved && (await transaction.get(ruleRef)).exists()) return ruleRef.id;
          throw new Error("Forslag blev ikke fundet");
        }

        const proposal = snapshot.data() as FineRuleProposal;
        const now = new Date().toISOString();
        const metadata = { title: proposal.title, amount: proposal.amount };
        if (approved) {
          const createdLog = doc(activityLogCol(teamId));
          transaction.set(ruleRef, {
            id: ruleRef.id, teamId, ...metadata,
            ...(proposal.description && { description: proposal.description }),
            ...(proposal.emoji && { emoji: proposal.emoji }),
            isActive: true, createdBy: adminId, createdAt: now,
          });
          transaction.set(createdLog, {
            id: createdLog.id, teamId, actorId: adminId, action: "rule.created",
            entityType: "fineRule", entityId: ruleRef.id, metadata, createdAt: now,
          } satisfies ActivityLog);
        }
        transaction.set(logRef, {
          id: logRef.id, teamId, actorId: adminId,
          action: approved ? "rule.proposal_approved" : "rule.proposal_denied",
          entityType: "fine_rule_proposal", entityId: proposalId,
          metadata, createdAt: now,
        } satisfies ActivityLog);
        transaction.delete(proposalRef);
        return ruleRef.id;
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Kunne ikke behandle forslaget. Prøv igen.");
      throw reason;
    } finally {
      setLoading(false);
    }
  }

  return {
    loading,
    error,
    approveProposal: (teamId: string, proposalId: string, adminId: string) => review(teamId, proposalId, adminId, true),
    denyProposal: async (teamId: string, proposalId: string, adminId: string) => {
      await review(teamId, proposalId, adminId, false);
    },
  };
}
