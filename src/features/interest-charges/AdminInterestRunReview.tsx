import { useEffect, useState, useCallback } from "react";
import type { InterestRun, Fine, User, Payment, Role } from "../../types/domain";
import {
  getFines,
  getUsers,
  getPayments,
  exemptMemberFromInterestRun,
  approveInterestRun,
  skipInterestRun,
} from "../../lib/firestore";
import { formatAmount, formatRelativeTime } from "../../lib/utils";
import { canManageInterestRuns } from "../../lib/permissions";

interface AdminInterestRunReviewProps {
  teamId: string;
  run: InterestRun;
  onComplete: () => void;
  userRole?: Role | null;
  userId: string;
}

type CandidateStatus = "qualifying" | "pending_payment" | "excluded";

type CandidateInfo = {
  userId: string;
  userName: string;
  status: CandidateStatus;
  qualifyingFines: Fine[];
};

export default function AdminInterestRunReview({
  teamId,
  run,
  onComplete,
  userRole,
  userId,
}: AdminInterestRunReviewProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<CandidateInfo[]>([]);
  const [isApproving, setIsApproving] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exemptingUserId, setExemptingUserId] = useState<string | null>(null);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [allFines, allUsers, allPayments] = await Promise.all([
        getFines(teamId),
        getUsers(),
        getPayments(teamId),
      ]);

      const userMap = new Map<string, User>();
      for (const u of allUsers) {
        userMap.set(u.id, u);
      }

      const infos: CandidateInfo[] = run.candidateUserIds.map((candidateUserId) => {
        const user = userMap.get(candidateUserId);
        const isExcluded = run.excludedUserIds.includes(candidateUserId);

        // Find qualifying fines for this candidate
        const qualifyingFines = allFines.filter((fine) => {
          if (fine.deletedAt) return false;
          if (fine.amount <= 0) return false;
          if (!fine.assignedTo.includes(candidateUserId)) return false;

          // Check month
          const fineMonth = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Europe/Copenhagen",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          })
            .format(new Date(fine.createdAt))
            .substring(0, 7);

          if (fineMonth !== run.month) return false;

          // Not blocked by payment
          const blockingPayment = allPayments.find((p) => {
            const fineIds: string[] = p.fineIds ?? [];
            const legacyFineId: string = p.fineId ?? "";
            const coversThisFine =
              fineIds.includes(fine.id) || legacyFineId === fine.id;
            if (!coversThisFine) return false;
            const status = p.status ?? "";
            return (
              status === "pending" || status === "claimed" || status === "approved"
            );
          });

          return !blockingPayment;
        });

        // Check if candidate has a pending payment on any of their fines
        const hasPendingPayment = allFines
          .filter(
            (fine) =>
              fine.assignedTo.includes(candidateUserId) &&
              !fine.deletedAt &&
              fine.amount > 0,
          )
          .some((fine) => {
            return allPayments.some((p: Payment) => {
              const fineIds: string[] = p.fineIds ?? [];
              const legacyFineId: string = p.fineId ?? "";
              const coversThisFine =
                fineIds.includes(fine.id) || legacyFineId === fine.id;
              if (!coversThisFine) return false;
              const status = p.status ?? "";
              return status === "pending" || status === "claimed";
            });
          });

        const status: CandidateStatus = isExcluded
          ? "excluded"
          : hasPendingPayment
          ? "pending_payment"
          : "qualifying";

        return {
          userId: candidateUserId,
          userName: user?.name ?? "Ukendt bruger",
          status,
          qualifyingFines,
        };
      });

      setCandidates(infos);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukendt fejl";
      setError(`Kunne ikke hente kandidater (${message}).`);
    } finally {
      setLoading(false);
    }
  }, [teamId, run]);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  async function handleExempt(candidateUserId: string): Promise<void> {
    if (!canManageInterestRuns(userRole ?? null)) return;
    setExemptingUserId(candidateUserId);
    setActionError(null);
    try {
      await exemptMemberFromInterestRun(
        teamId,
        run.id,
        candidateUserId,
        "Fritaget af admin",
        userId,
      );
      // Update local state immediately
      setCandidates((prev) =>
        prev.map((c) =>
          c.userId === candidateUserId ? { ...c, status: "excluded" as const } : c,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukendt fejl";
      setActionError(`Kunne ikke fritage medlem (${message}).`);
    } finally {
      setExemptingUserId(null);
    }
  }

  async function handleApprove(): Promise<void> {
    if (!canManageInterestRuns(userRole ?? null)) return;
    setIsApproving(true);
    setActionError(null);
    try {
      const count = await approveInterestRun(teamId, run.id, run, userId);
      alert(`✅ ${count} rentegebyr oprettet.`);
      onComplete();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukendt fejl";
      setActionError(`Kunne ikke godkende rentekørsel (${message}).`);
    } finally {
      setIsApproving(false);
    }
  }

  async function handleSkip(): Promise<void> {
    if (!canManageInterestRuns(userRole ?? null)) return;
    setIsSkipping(true);
    setActionError(null);
    try {
      await skipInterestRun(teamId, run.id, userId);
      onComplete();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ukendt fejl";
      setActionError(`Kunne ikke springe rentekørsel over (${message}).`);
    } finally {
      setIsSkipping(false);
    }
  }

  const activeCandidates = candidates.filter(
    (c) => c.status !== "excluded" && c.qualifyingFines.length > 0,
  );
  const excludedCandidates = candidates.filter((c) => c.status === "excluded");
  const qualifyingCount = candidates.filter(
    (c) => c.status === "qualifying" && c.qualifyingFines.length > 0,
  ).length;

  return (
    <div className="interest-run-review">
      <div className="interest-run-review__header">
        <h2 className="interest-run-review__title">
          Rentekørsel for {run.month}
        </h2>
        <p className="interest-run-review__subtitle">
          {qualifyingCount} kandidat{qualifyingCount !== 1 ? "er" : ""} ikke fritaget
        </p>
      </div>

      {error && <p className="status-error mb-4">{error}</p>}

      {loading && <p className="status-note">Henter kandidater...</p>}

      {!loading && !error && (
        <>
          {/* Active candidates */}
          {activeCandidates.length > 0 && (
            <section className="interest-run-candidates">
              <h3 className="interest-run-candidates__title">Kandidater</h3>
              <div className="interest-run-candidate-list">
                {activeCandidates.map((candidate) => (
                  <article
                    key={candidate.userId}
                    className={`interest-run-candidate-card ${
                      candidate.status === "pending_payment"
                        ? "interest-run-candidate-card--warning"
                        : ""
                    }`}
                  >
                    <div className="interest-run-candidate-card__header">
                      <div className="interest-run-candidate-card__info">
                        <p className="interest-run-candidate-card__name">
                          {candidate.userName}
                        </p>
                        {candidate.status === "pending_payment" && (
                          <p className="interest-run-candidate-card__warning">
                            ⚠️ Betaling afventer – rente pauset
                          </p>
                        )}
                      </div>
                      {canManageInterestRuns(userRole ?? null) && (
                        <button
                          type="button"
                          className="btn-secondary btn-small"
                          disabled={exemptingUserId === candidate.userId}
                          onClick={() => void handleExempt(candidate.userId)}
                        >
                          {exemptingUserId === candidate.userId ? "Fritager…" : "Fritag"}
                        </button>
                      )}
                    </div>

                    {/* Fine list */}
                    {candidate.qualifyingFines.length > 0 && (
                      <ul className="interest-run-fine-list">
                        {candidate.qualifyingFines.map((fine) => (
                          <li key={fine.id} className="interest-run-fine-item">
                            <span className="interest-run-fine-item__title">
                              {fine.title}
                            </span>
                            <span className="interest-run-fine-item__meta">
                              {formatAmount(fine.amount)} ·{" "}
                              {formatRelativeTime(fine.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Excluded candidates */}
          {excludedCandidates.length > 0 && (
            <section className="interest-run-excluded">
              <h3 className="interest-run-excluded__title">Fritaget</h3>
              <div className="interest-run-candidate-list">
                {excludedCandidates.map((candidate) => (
                  <div
                    key={candidate.userId}
                    className="interest-run-candidate-card interest-run-candidate-card--excluded"
                  >
                    <p className="interest-run-candidate-card__name">
                      {candidate.userName}
                    </p>
                    <span className="interest-run-excluded__badge">Fritaget</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeCandidates.length === 0 && excludedCandidates.length === 0 && (
            <div className="empty-state">
              <span className="empty-state__emoji">✅</span>
              <p className="empty-state__text">Ingen kandidater til rentekørsel</p>
            </div>
          )}

          {activeCandidates.length === 0 &&
            excludedCandidates.length > 0 &&
            candidates.some((c) => c.qualifyingFines.length === 0) && (
              <div className="empty-state">
                <span className="empty-state__emoji">✅</span>
                <p className="empty-state__text">
                  Alle kandidater er enten fritaget eller uden udestående bøder
                </p>
              </div>
            )}

          {actionError && <p className="status-error mt-4">{actionError}</p>}

          {/* Actions */}
          {canManageInterestRuns(userRole ?? null) && (
            <div className="interest-run-review__actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={isSkipping || isApproving}
                onClick={() => void handleSkip()}
              >
                {isSkipping ? "Springer over…" : "Spring over"}
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  qualifyingCount === 0 || isApproving || isSkipping
                }
                onClick={() => void handleApprove()}
              >
                {isApproving
                  ? "Opkræver…"
                  : `Opkræv renter for ${qualifyingCount} kandidat${
                      qualifyingCount !== 1 ? "er" : ""
                    }`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
