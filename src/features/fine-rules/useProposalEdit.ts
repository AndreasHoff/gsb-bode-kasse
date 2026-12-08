import { useState } from "react";
import { doc, runTransaction } from "firebase/firestore";
import { auth, db } from "../../lib/firebase";
import { activityLogCol, fineRuleProposalDoc } from "../../lib/firestore/refs";
import type { ActivityLog } from "../../types/domain";

interface UseProposalEditResult {
  loading: boolean;
  error: string | null;
  updateProposal: (
    teamId: string,
    proposalId: string,
    data: {
      title: string;
      description?: string;
      amount: number;
      emoji?: string;
    },
  ) => Promise<void>;
  retractProposal: (teamId: string, proposalId: string) => Promise<void>;
}

export function useProposalEdit(): UseProposalEditResult {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateProposal = async (
    teamId: string,
    proposalId: string,
    data: {
      title: string;
      description?: string;
      amount: number;
      emoji?: string;
    },
  ): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const actorId = auth.currentUser?.uid;
      if (!actorId) throw new Error("Log ind for at redigere forslaget.");
      const proposalRef = fineRuleProposalDoc(teamId, proposalId);
      const audit = doc(activityLogCol(teamId));
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(proposalRef);
        const current = snapshot.data();
        if (!current || current.proposedBy !== actorId || current.status !== "pending") {
          throw new Error("Forslaget kan ikke redigeres.");
        }
        const updated = {
          title: data.title.trim(),
          description: data.description?.trim() || null,
          amount: data.amount,
          emoji: data.emoji?.trim() || null,
        };
        const changedFields = Object.keys(updated).filter((key) =>
          updated[key as keyof typeof updated] !== (current[key] ?? null));
        if (!changedFields.length) return;

        transaction.update(proposalRef, { ...updated, editActivityId: audit.id });
        transaction.set(audit, {
          id: audit.id, teamId, actorId, action: "rule.proposal_updated", entityType: "fine_rule_proposal",
          entityId: proposalId,
          metadata: { title: updated.title, amount: updated.amount, previousAmount: current.amount, changedFields },
          createdAt: new Date().toISOString(),
        } satisfies ActivityLog);
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Kunne ikke opdatere forslaget. Prøv igen.";
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const retractProposal = async (
    teamId: string,
    proposalId: string,
  ): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const actorId = auth.currentUser?.uid;
      if (!actorId) throw new Error("Log ind for at trække forslaget tilbage.");
      const proposalRef = fineRuleProposalDoc(teamId, proposalId);
      const audit = doc(activityLogCol(teamId), `proposal-withdrawn-${proposalId}`);
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(proposalRef);
        if (!snapshot.exists()) return;
        const current = snapshot.data();
        if (current.proposedBy !== actorId || current.status !== "pending") {
          throw new Error("Forslaget kan ikke trækkes tilbage.");
        }
        transaction.delete(proposalRef);
        transaction.set(audit, {
          id: audit.id, teamId, actorId, action: "rule.proposal_withdrawn", entityType: "fine_rule_proposal",
          entityId: proposalId, metadata: { title: current.title, amount: current.amount },
          createdAt: new Date().toISOString(),
        } satisfies ActivityLog);
      });
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Kunne ikke slette forslaget. Prøv igen.";
      setError(errorMessage);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return { loading, error, updateProposal, retractProposal };
}
