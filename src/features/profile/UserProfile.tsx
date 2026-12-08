// Feature: User Profile (F012, F032)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createCombinedPayment,
  subscribeToPaymentsForUser,
  subscribeToFinesForUser,
  getTeam,
  updateUserProfile,
  subscribeToInterestChargesForUser,
} from "../../lib/firestore";
import { formatAmount } from "../../lib/utils";
import ClaimPaymentButton from "./ClaimPaymentButton";
import { getClaimablePendingPayment, getPaymentStatuses } from "../../lib/payment-status";
import type { Fine, InterestCharge, Payment } from "../../types/domain";
// import InstallAppOption from "../pwa-install/InstallAppOption";
import "./profile.css";

function makePaymentAttemptId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface UserProfileProps {
  userId: string;
  teamId: string;
  email: string;
  displayName: string;
  onNameChange: (newName: string) => void;
  onPaymentRegistered?: () => void;
}

type UnpaidFineSummary = {
  id: string;
  title: string;
  amount: number;
};

type UnpaidInterestSummary = {
  id: string;
  month: string;
  amount: number;
};

export default function UserProfile({
  userId,
  teamId,
  email,
  displayName,
  onNameChange,
  onPaymentRegistered,
}: UserProfileProps) {
  const paymentDraftStorageKey = `gsb:payment-draft:${teamId}:${userId}`;
  const [editedName, setEditedName] = useState(displayName);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [paidTotal, setPaidTotal] = useState<number | null>(null);
  const [outstandingTotal, setOutstandingTotal] = useState<number | null>(null);
  const [pendingTotal, setPendingTotal] = useState<number | null>(null);
  const [unpaidFines, setUnpaidFines] = useState<UnpaidFineSummary[]>([]);
  const [unpaidInterestCharges, setUnpaidInterestCharges] = useState<UnpaidInterestSummary[]>([]);
  const [selectedFineIds, setSelectedFineIds] = useState<string[]>([]);
  const [selectedInterestChargeIds, setSelectedInterestChargeIds] = useState<string[]>([]);
  const [claimedFineIds, setClaimedFineIds] = useState<Set<string>>(new Set());
  const [claimedInterestChargeIds, setClaimedInterestChargeIds] = useState<Set<string>>(new Set());
  const registeringPayment = useRef(false);
  const [isRegisteringPayment, setIsRegisteringPayment] = useState(false);
  const [pendingPayment, setPendingPayment] = useState<Payment | null>(null);
  const [paymentFeedback, setPaymentFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const paymentFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mobilePayBoxUrl, setMobilePayBoxUrl] = useState<string | undefined>(
    undefined,
  );
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsReloadKey, setStatsReloadKey] = useState(0);

  // Sync editedName when parent displayName changes (e.g. after save)
  useEffect(() => {
    setEditedName(displayName);
  }, [displayName]);

  /**
   * Helper to get fine IDs from a payment, handling backward compatibility.
   */
  function getFineIdsFromPayment(payment: { fineId?: string; fineIds?: string[] }): string[] {
    if (payment.fineIds && payment.fineIds.length > 0) {
      return payment.fineIds;
    }
    if (payment.fineId) {
      return [payment.fineId];
    }
    return [];
  }

  useEffect(() => {
    let isActive = true;
    let fines: Fine[] | undefined;
    let payments: Payment[] | undefined;
    let interestCharges: InterestCharge[] | undefined;
    let hasTeamSettings = false;
    let hasFailed = false;

    setIsLoadingStats(true);
    setStatsError(null);

    function updateStats() {
      if (!isActive || hasFailed || !hasTeamSettings || !fines || !payments || !interestCharges) return;

      const paymentStatuses = getPaymentStatuses(payments);
      const awaitingAdminApproval = [...paymentStatuses.fines.values(), ...paymentStatuses.interestCharges.values()]
        .some((status) => status === "claimed");
      console.log("[user-profile] awaiting admin approval:", awaitingAdminApproval);

      const pendingFineIds = new Set<string>();
      const claimedFineIds = new Set<string>();
      const approvedFineIds = new Set<string>();
      const pendingInterestChargeIds = new Set<string>();
      const claimedInterestChargeIds = new Set<string>();
      const approvedInterestChargeIds = new Set<string>();

      for (const p of payments) {
        const fineIds = getFineIdsFromPayment(p);
        if (p.status === "pending") {
          fineIds.forEach((id) => pendingFineIds.add(id));
          if (p.interestChargeIds) {
            p.interestChargeIds.forEach((id) => pendingInterestChargeIds.add(id));
          }
        }
        if (p.status === "claimed") {
          fineIds.forEach((id) => claimedFineIds.add(id));
          if (p.interestChargeIds) {
            p.interestChargeIds.forEach((id) => claimedInterestChargeIds.add(id));
          }
        }
        if (p.status === "approved") {
          fineIds.forEach((id) => approvedFineIds.add(id));
          if (p.interestChargeIds) {
            p.interestChargeIds.forEach((id) => approvedInterestChargeIds.add(id));
          }
        }
      }

      // Compute totals per fine and interest charge to avoid double counting
      let paid = 0;
      let outstanding = 0;
      let pending = 0;
      const nextUnpaidFines: UnpaidFineSummary[] = [];
      const nextUnpaidInterestCharges: UnpaidInterestSummary[] = [];
      const unpaidIds: string[] = [];
      const unpaidInterestIds: string[] = [];

      // Process fines
      for (const fine of fines) {
        if (approvedFineIds.has(fine.id)) {
          paid += fine.amount;
        } else if (pendingFineIds.has(fine.id) || claimedFineIds.has(fine.id)) {
          pending += fine.amount;
        } else {
          outstanding += fine.amount;
          unpaidIds.push(fine.id);
          nextUnpaidFines.push({
            id: fine.id,
            title: fine.title,
            amount: fine.amount,
          });
        }
      }

      // Process interest charges
      for (const charge of interestCharges) {
        if (approvedInterestChargeIds.has(charge.id)) {
          paid += charge.amount;
        } else if (pendingInterestChargeIds.has(charge.id) || claimedInterestChargeIds.has(charge.id)) {
          pending += charge.amount;
        } else {
          outstanding += charge.amount;
          unpaidInterestIds.push(charge.id);
          nextUnpaidInterestCharges.push({
            id: charge.id,
            month: charge.month,
            amount: charge.amount,
          });
        }
      }

      setPaidTotal(paid);
      setOutstandingTotal(outstanding);
      setPendingTotal(pending);
      const activeFineIds = new Set(fines.map((fine) => fine.id));
      const activeInterestChargeIds = new Set(interestCharges.map((charge) => charge.id));
      const paymentsWithActiveItems = payments.filter((payment) => {
        if (payment.status !== "pending") return true;
        const fineIds = getFineIdsFromPayment(payment);
        const chargeIds = payment.interestChargeIds ?? [];
        return (fineIds.length > 0 || chargeIds.length > 0)
          && fineIds.every((id) => activeFineIds.has(id))
          && chargeIds.every((id) => activeInterestChargeIds.has(id));
      });
      setPendingPayment(getClaimablePendingPayment(paymentsWithActiveItems));
      setUnpaidFines(nextUnpaidFines);
      setUnpaidInterestCharges(nextUnpaidInterestCharges);
      setClaimedFineIds(claimedFineIds);
      setClaimedInterestChargeIds(claimedInterestChargeIds);
      setSelectedFineIds((previous) => {
        const unpaidSet = new Set(unpaidIds);
        const stillUnpaid = previous.filter((id) => unpaidSet.has(id));
        return stillUnpaid.length > 0 ? stillUnpaid : unpaidIds;
      });
      setSelectedInterestChargeIds((previous) => {
        const unpaidSet = new Set(unpaidInterestIds);
        const stillUnpaid = previous.filter((id) => unpaidSet.has(id));
        return stillUnpaid.length > 0 ? stillUnpaid : unpaidInterestIds;
      });
      setIsLoadingStats(false);
    }

    function handleError(error: unknown) {
      if (!isActive) return;
      hasFailed = true;
      const message = error instanceof Error ? error.message : "Ukendt fejl";
      setPaidTotal(0);
      setOutstandingTotal(0);
      setPendingTotal(0);
      setUnpaidFines([]);
      setUnpaidInterestCharges([]);
      setSelectedFineIds([]);
      setSelectedInterestChargeIds([]);
      setPendingPayment(null);
      setMobilePayBoxUrl(undefined);
      setStatsError(`Kunne ikke hente betalingsoversigt (${message}).`);
      setIsLoadingStats(false);
    }

    const unsubscribeFines = subscribeToFinesForUser(teamId, userId, (items) => {
      fines = items;
      updateStats();
    }, handleError);
    const unsubscribePayments = subscribeToPaymentsForUser(teamId, userId, (items) => {
      payments = items;
      updateStats();
    }, handleError);
    const unsubscribeInterest = subscribeToInterestChargesForUser(teamId, userId, (items) => {
      interestCharges = items;
      updateStats();
    }, handleError);
    void getTeam(teamId).then((team) => {
      if (!isActive || hasFailed) return;
      setMobilePayBoxUrl(team?.mobilePayBoxUrl?.trim() || undefined);
      hasTeamSettings = true;
      updateStats();
    }).catch(handleError);

    return () => {
      isActive = false;
      unsubscribeFines();
      unsubscribePayments();
      unsubscribeInterest();
    };
  }, [userId, teamId, statsReloadKey]);

  async function handleSaveName(): Promise<void> {
    const trimmed = editedName.trim();
    if (!trimmed || trimmed === displayName) return;

    setIsSaving(true);
    setSaveFeedback(null);

    try {
      await updateUserProfile(userId, { name: trimmed });
      onNameChange(trimmed);
      setSaveFeedback({ type: "success", message: "Brugernavn gemt ✓" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ukendt fejl";
      setSaveFeedback({
        type: "error",
        message: `Kunne ikke gemme (${message})`,
      });
    } finally {
      setIsSaving(false);
    }
  }

  const settlePaymentDraft = useCallback(async (): Promise<void> => {
    if (registeringPayment.current) return;

    const rawDraft = window.sessionStorage.getItem(paymentDraftStorageKey);
    if (!rawDraft) return;

    type PaymentDraft = { fineIds: string[]; interestChargeIds: string[]; amount: number; attemptId?: string };
    let parsed: PaymentDraft | null = null;
    try {
      parsed = JSON.parse(rawDraft) as PaymentDraft;
    } catch {
      window.sessionStorage.removeItem(paymentDraftStorageKey);
      return;
    }

    if (!parsed || (parsed.fineIds.length === 0 && parsed.interestChargeIds.length === 0) || parsed.amount <= 0) {
      window.sessionStorage.removeItem(paymentDraftStorageKey);
      return;
    }

    registeringPayment.current = true;
    setIsRegisteringPayment(true);
    setPaymentFeedback(null);
    const attemptId = parsed.attemptId ?? makePaymentAttemptId();
    window.sessionStorage.setItem(paymentDraftStorageKey, JSON.stringify({ ...parsed, attemptId }));

    try {
      await createCombinedPayment(
        teamId,
        parsed.fineIds,
        userId,
        parsed.amount,
        userId,
        parsed.interestChargeIds,
        attemptId,
      );
      window.sessionStorage.removeItem(paymentDraftStorageKey);
      setPaymentFeedback({
        type: "success",
        message:
          "Betaling registreret og afventer godkendelse.",
      });
      onPaymentRegistered?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ukendt fejl";
      if (message.includes("allerede i gang")) {
        window.sessionStorage.removeItem(paymentDraftStorageKey);
        setPaymentFeedback({
          type: "success",
          message:
            "Betaling registreret og afventer godkendelse.",
        });
        onPaymentRegistered?.();
      } else {
        setPaymentFeedback({
          type: "error",
          message: `Kunne ikke registrere betaling (${message}).`,
        });
      }
    } finally {
      registeringPayment.current = false;
      setIsRegisteringPayment(false);
    }
  }, [onPaymentRegistered, paymentDraftStorageKey, teamId, userId]);

  // Auto-dismiss payment feedback toast after 6 seconds
  useEffect(() => {
    if (!paymentFeedback) return;
    if (paymentFeedbackTimerRef.current) {
      clearTimeout(paymentFeedbackTimerRef.current);
    }
    paymentFeedbackTimerRef.current = setTimeout(() => {
      setPaymentFeedback(null);
    }, 6000);
    return () => {
      if (paymentFeedbackTimerRef.current) {
        clearTimeout(paymentFeedbackTimerRef.current);
      }
    };
  }, [paymentFeedback]);

  useEffect(() => {
    const handleFocus = () => {
      void settlePaymentDraft();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void settlePaymentDraft();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    void settlePaymentDraft();

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [settlePaymentDraft]);

  function startPayment(fineIds: string[], interestChargeIds: string[], amount: number): void {
    if (!mobilePayBoxUrl || (fineIds.length === 0 && interestChargeIds.length === 0) || amount <= 0) return;

    setPaymentFeedback(null);
    window.sessionStorage.setItem(
      paymentDraftStorageKey,
      JSON.stringify({ fineIds, interestChargeIds, amount, attemptId: makePaymentAttemptId() }),
    );

    // Navigate the current tab to MobilePay so that iOS does not leave the
    // user stranded in an empty new tab (window.open("_blank") causes a blank
    // tab when MobilePay redirects to its native app deep-link).
    // The sessionStorage draft persists across the navigation and is settled
    // when the user returns and the app reloads.
    window.location.href = mobilePayBoxUrl;
  }

  function handlePaySelected(): void {
    if (selectedFineIds.length === 0 && selectedInterestChargeIds.length === 0) return;
    const selectedFineIdsSet = new Set(selectedFineIds);
    const selectedInterestIdsSet = new Set(selectedInterestChargeIds);
    const selectedAmount = 
      unpaidFines.reduce(
        (sum, fine) => (selectedFineIdsSet.has(fine.id) ? sum + fine.amount : sum),
        0,
      ) +
      unpaidInterestCharges.reduce(
        (sum, charge) => (selectedInterestIdsSet.has(charge.id) ? sum + charge.amount : sum),
        0,
      );
    startPayment(selectedFineIds, selectedInterestChargeIds, selectedAmount);
  }

  function handlePayAll(): void {
    if (!outstandingTotal || (unpaidFines.length === 0 && unpaidInterestCharges.length === 0)) return;
    startPayment(
      unpaidFines.map((fine) => fine.id),
      unpaidInterestCharges.map((charge) => charge.id),
      outstandingTotal,
    );
  }

  const canSaveName =
    editedName.trim().length > 0 &&
    editedName.trim() !== displayName &&
    !isSaving;

  const hasMobilePayBoxUrl = (mobilePayBoxUrl ?? "").trim().length > 0;
  const selectedTotal = useMemo(() => {
    const selectedFineIdsSet = new Set(selectedFineIds);
    const selectedInterestIdsSet = new Set(selectedInterestChargeIds);
    return (
      unpaidFines.reduce(
        (sum, fine) => (selectedFineIdsSet.has(fine.id) ? sum + fine.amount : sum),
        0,
      ) +
      unpaidInterestCharges.reduce(
        (sum, charge) => (selectedInterestIdsSet.has(charge.id) ? sum + charge.amount : sum),
        0,
      )
    );
  }, [selectedFineIds, selectedInterestChargeIds, unpaidFines, unpaidInterestCharges]);
  const canPaySelected =
    !isLoadingStats &&
    (selectedFineIds.length > 0 || selectedInterestChargeIds.length > 0) &&
    selectedTotal > 0 &&
    hasMobilePayBoxUrl &&
    (unpaidFines.length > 0 || unpaidInterestCharges.length > 0) &&
    !isRegisteringPayment;
  const canPayAll =
    !isLoadingStats &&
    (outstandingTotal ?? 0) > 0 &&
    hasMobilePayBoxUrl &&
    (unpaidFines.length > 0 || unpaidInterestCharges.length > 0) &&
    !isRegisteringPayment;

  const initials = displayName
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="profile-page">
      {/* Hero */}
      <div className="profile-hero">
        <div className="profile-avatar">{initials || "👤"}</div>
        <p className="profile-hero__name">{displayName}</p>
        <p className="profile-hero__email">{email}</p>
      </div>

      {/* Financial summary */}
      {statsError && (
        <div className="profile-stats-error">
          <p className="status-error">{statsError}</p>
          <button
            type="button"
            className="btn-secondary profile-retry-btn"
            onClick={() => {
              setStatsReloadKey((prev) => prev + 1);
            }}
            disabled={isLoadingStats}
          >
            Prøv igen
          </button>
        </div>
      )}

       {(unpaidInterestCharges.length > 0) && (
          <div className="profile-warning mt-3">
            <p className="profile-warning__text">
              Du har ubetalte bøder fra sidste måned! Dine renter er nu {formatAmount(unpaidInterestCharges.reduce((sum, charge) => sum + charge.amount, 0))}
            </p>
          </div>
        )}

      <div className="profile-stats">
        <div className="profile-stat-card profile-stat-card--paid">
          <span className="profile-stat-card__emoji">✅</span>
          <span className="profile-stat-card__label">Indbetalt i alt</span>
          <span className="profile-stat-card__value">
            {isLoadingStats ? "…" : formatAmount(paidTotal ?? 0)}
          </span>
        </div>
        <div className="profile-stat-card profile-stat-card--outstanding">
          <span className="profile-stat-card__emoji">⏳</span>
          <span className="profile-stat-card__label">Udestående</span>
          <span className="profile-stat-card__value">
            {isLoadingStats ? "…" : formatAmount(outstandingTotal ?? 0)}
          </span>
        </div>
      </div>

      {/* Pay now */}
      {!isLoadingStats && unpaidFines.length > 0 && (
        <section className="profile-payment-section">
          <p className="profile-section__title">Vælg bøder til betaling</p>
          <div className="profile-fine-selection-list">
            {unpaidFines.map((fine) => {
              const isClaimed = claimedFineIds.has(fine.id);
              return (
                <label
                  key={fine.id}
                  className={`profile-fine-selection-item${isClaimed ? " profile-fine-selection-item--claimed" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedFineIds.includes(fine.id)}
                    disabled={isClaimed}
                    onChange={(event) => {
                      setSelectedFineIds((previous) => {
                        if (event.target.checked) {
                          return previous.includes(fine.id)
                            ? previous
                            : [...previous, fine.id];
                        }
                        return previous.filter((id) => id !== fine.id);
                      });
                    }}
                  />
                  <span>{fine.title}</span>
                  {isClaimed && <span className="profile-fine-status">⏳ Afventer godkendelse</span>}
                  <strong>{formatAmount(fine.amount)}</strong>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Interest charges */}
      {!isLoadingStats && unpaidInterestCharges.length > 0 && (
        <section className="profile-payment-section">
          <p className="profile-section__title">Rentegebyrer</p>
          <div className="profile-fine-selection-list">
            {unpaidInterestCharges.map((charge) => {
              const isClaimed = claimedInterestChargeIds.has(charge.id);
              return (
                <label
                  key={charge.id}
                  className={`profile-fine-selection-item${isClaimed ? " profile-fine-selection-item--claimed" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedInterestChargeIds.includes(charge.id)}
                    disabled={isClaimed}
                    onChange={(event) => {
                      setSelectedInterestChargeIds((previous) => {
                        if (event.target.checked) {
                          return previous.includes(charge.id)
                            ? previous
                            : [...previous, charge.id];
                        }
                        return previous.filter((id) => id !== charge.id);
                      });
                    }}
                  />
                  <span>Rente fra {charge.month}</span>
                  {isClaimed && <span className="profile-fine-status">⏳ Afventer godkendelse</span>}
                  <strong>{formatAmount(charge.amount)}</strong>
                </label>
              );
            })}
          </div>
        </section>
      )}
      <button
        type="button"
        className="profile-pay-btn"
        onClick={handlePaySelected}
        disabled={!canPaySelected}
        aria-label="Betal valgte bøder via MobilePay"
      >
        <span>💸</span>
        <span>
          Betal valgte
          {canPaySelected ? ` – ${formatAmount(selectedTotal)}` : ""}
        </span>
      </button>
      <button
        type="button"
        className="profile-pay-btn profile-pay-btn--secondary"
        onClick={handlePayAll}
        disabled={!canPayAll}
        aria-label="Betal alle udestående bøder via MobilePay"
      >
        <span>🧾</span>
        <span>
          Betal alle
          {canPayAll ? ` – ${formatAmount(outstandingTotal ?? 0)}` : ""}
        </span>
      </button>

      {pendingPayment && (
        <ClaimPaymentButton
          key={pendingPayment.id}
          teamId={teamId}
          payment={pendingPayment}
          userId={userId}
          onClaimed={() => {
            onPaymentRegistered?.();
            setPaymentFeedback({
              type: "success",
              message: "Din betaling venter på godkendelse. Du får besked når den er behandlet.",
            });
          }}
        />
      )}

      {!isLoadingStats &&
        (outstandingTotal ?? 0) > 0 &&
        !hasMobilePayBoxUrl && (
          <p className="status-note mt-2">
            MobilePay Box URL mangler for holdet. Kontakt en admin for at
            konfigurere den.
          </p>
        )}
      {paymentFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`profile-payment-toast profile-payment-toast--${paymentFeedback.type}`}
          onClick={() => setPaymentFeedback(null)}
        >
          <span className="profile-payment-toast__icon" aria-hidden="true">
            {paymentFeedback.type === "success" ? "✅" : "⚠️"}
          </span>
          <span className="profile-payment-toast__message">{paymentFeedback.message}</span>
        </div>
      )}
      {!isLoadingStats && (pendingTotal ?? 0) > 0 && (
        <p className="status-note mt-2">
          Midlertidigt betalt: {formatAmount(pendingTotal ?? 0)} (afventer
          godkendelse)
        </p>
      )}

      {/* Profile fields */}
      <div className="profile-section">
        <p className="profile-section__title">Kontooplysninger</p>

        {/* Email — read only */}
        <div className="profile-field">
          <label className="profile-field__label" htmlFor="profile-email">
            E-mail
          </label>
          <input
            id="profile-email"
            type="email"
            className="profile-field__input"
            value={email}
            disabled
            aria-disabled="true"
            readOnly
          />
        </div>

        {/* Username — editable */}
        <div className="profile-field">
          <label className="profile-field__label" htmlFor="profile-name">
            Brugernavn
          </label>
          <div className="profile-name-row">
            <input
              id="profile-name"
              type="text"
              className="profile-field__input"
              value={editedName}
              onChange={(e) => {
                setEditedName(e.target.value);
                setSaveFeedback(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && canSaveName) {
                  void handleSaveName();
                }
              }}
              maxLength={60}
              placeholder="Dit brugernavn"
              aria-label="Brugernavn"
            />
            <button
              type="button"
              className="profile-name-save-btn"
              onClick={() => void handleSaveName()}
              disabled={!canSaveName}
              aria-label="Gem brugernavn"
            >
              Gem
            </button>
          </div>
          {saveFeedback && (
            <p
              className={`profile-feedback profile-feedback--${saveFeedback.type}`}
            >
              {saveFeedback.message}
            </p>
          )}
        </div>
      </div>

      {/* <InstallAppOption /> */}
    </div>
  );
}
