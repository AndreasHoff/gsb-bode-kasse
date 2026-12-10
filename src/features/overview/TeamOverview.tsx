import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getActiveSeason,
  getMemberships,
  getUsersByIds,
  getSeasonBalances,
  getClaimedPaymentCount,
  getInterestChargesForSeason,
  getPendingInterestRunForTeam,
} from "../../lib/firestore";
import { formatAmount } from "../../lib/utils";
import { canManageMembers, canApprovePayments, canManageInterestRuns } from "../../lib/permissions";
import type { Membership, User, Role, UserSeasonBalance, InterestRun, Season } from "../../types/domain";
import "./team-overview.css";

interface TeamOverviewProps {
  teamId: string;
  isVisible: boolean;
  revision: number;
  onSeasonChange: (seasonId: string) => void;
  onMemberSelect: (member: SelectedMember) => void;
  userRole?: Role | null;
  onOpenAdminApprovals?: () => void;
  onOpenAdminSettings?: () => void;
}

export interface SelectedMember {
  userId: string;
  name: string;
  season: Season;
  balance: UserSeasonBalance | null;
  interestTotal: number;
}

const HOLD_FRESHNESS_MS = 30_000;

type MemberRole = "admin" | "member";

type MemberStat = {
  user: User;
  balance: UserSeasonBalance | null;
  interestTotal: number;
  totalDebt: number;
  paidAmount: number;
  totalIssued: number;
  role: MemberRole;
  hasPending: boolean;
};

type HoldSnapshot = {
  season: Season | null;
  memberStats: MemberStat[];
  totalIssued: number;
  totalOwed: number;
  totalPaid: number;
};

async function getHoldSnapshot(teamId: string): Promise<HoldSnapshot> {
  const [season, memberships] = await Promise.all([
    getActiveSeason(teamId),
    getMemberships(teamId),
  ]);
  if (!season) {
    return { season: null, memberStats: [], totalIssued: 0, totalOwed: 0, totalPaid: 0 };
  }

  const membershipByUserId = new Map<string, Membership>();
  for (const membership of memberships) {
    if (membership.isActive && membership.userId) membershipByUserId.set(membership.userId, membership);
  }
  const [users, seasonBalanceData, interestCharges] = await Promise.all([
    getUsersByIds([...membershipByUserId.keys()]),
    getSeasonBalances(teamId, season.id),
    getInterestChargesForSeason(teamId, season.id),
  ]);

  // Build lookup for user balances
  const balanceByUserId = new Map<string, UserSeasonBalance>();
  for (const balance of seasonBalanceData) {
    balanceByUserId.set(balance.userId, balance);
  }

  // Build lookup for user interest charges (excluding deleted ones)
  const interestByUserId = new Map<string, number>();
  for (const charge of interestCharges) {
    if (charge.deletedAt) continue;
    const current = interestByUserId.get(charge.userId) ?? 0;
    interestByUserId.set(charge.userId, current + charge.amount);
  }

  // Calculate team aggregates from member balances + interest charges.
  // Only include balances for active members so that stale balance records
  // from removed/inactive members do not inflate the totals.
  let aggIssued = 0;
  let aggOwed = 0;
  let aggPaid = 0;

  for (const balance of seasonBalanceData) {
    if (!membershipByUserId.has(balance.userId)) continue;
    aggIssued += balance.outstandingBalance + balance.pendingBalance + balance.approvedBalance;
    aggOwed += balance.outstandingBalance + balance.pendingBalance;
    aggPaid += balance.approvedBalance;
  }

  // Add unpaid interest charges to both issued and owed (only for active members)
  for (const [userId, interestAmount] of interestByUserId.entries()) {
    if (!membershipByUserId.has(userId)) continue;
    aggIssued += interestAmount;
    aggOwed += interestAmount;
  }

  const stats: MemberStat[] = users.map((user) => {
    const balance = balanceByUserId.get(user.id);
    const membership = membershipByUserId.get(user.id);
    const role: MemberRole = membership?.role === "admin" ? "admin" : "member";

    // totalDebt = outstanding + pending (both are unpaid) + unpaid interest charges
    const baseDebt = (balance?.outstandingBalance ?? 0) + (balance?.pendingBalance ?? 0);
    const interestDebt = interestByUserId.get(user.id) ?? 0;
    const totalDebt = baseDebt + interestDebt;
    const paidAmount = balance?.approvedBalance ?? 0;

    // totalIssued = all fines issued (paid + unpaid) + interest
    const totalIssued = totalDebt + paidAmount;

    return {
      user,
      balance: balance ?? null,
      interestTotal: interestDebt,
      totalDebt,
      paidAmount,
      totalIssued,
      role,
      hasPending: (balance?.pendingBalance ?? 0) > 0,
    };
  });

  return {
    season,
    memberStats: stats,
    totalIssued: aggIssued,
    totalOwed: aggOwed,
    totalPaid: aggPaid,
  };
}

export default function TeamOverview({
  teamId,
  isVisible,
  revision,
  onSeasonChange,
  onMemberSelect,
  userRole,
  onOpenAdminApprovals,
  onOpenAdminSettings,
}: TeamOverviewProps) {
  const [snapshot, setSnapshot] = useState<HoldSnapshot | null>(null);
  const [claimedPaymentsCount, setClaimedPaymentsCount] = useState(0);
  const [pendingInterestRun, setPendingInterestRun] = useState<InterestRun | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const completed = useRef<{ revision: number; time: number } | null>(null);
  const inFlight = useRef<{ revision: number; request: Promise<HoldSnapshot> } | null>(null);
  const isMounted = useRef(false);
  const latestRequest = useRef<Promise<HoldSnapshot> | null>(null);

  const loadData = useCallback((force = false) => {
    if (!force && completed.current?.revision === revision && Date.now() - completed.current.time < HOLD_FRESHNESS_MS) {
      return;
    }
    if (inFlight.current?.revision === revision) return;

    setIsLoading(true);
    setErrorMessage(null);
    const request = getHoldSnapshot(teamId);
    inFlight.current = { revision, request };
    latestRequest.current = request;
    void request.then((data) => {
      if (!isMounted.current || inFlight.current?.request !== request) return;
      completed.current = { revision, time: Date.now() };
      setSnapshot(data);
      onSeasonChange(data.season?.id ?? "");

      setClaimedPaymentsCount(0);
      setPendingInterestRun(null);
      if (!data.season) return;

      function isCurrentRequest() {
        return isMounted.current && latestRequest.current === request;
      }

      if (canApprovePayments(userRole ?? null)) {
        void getClaimedPaymentCount(teamId).then((count) => {
          if (isCurrentRequest()) setClaimedPaymentsCount(count);
        }).catch((error: unknown) => console.warn("[hold] Could not load claimed payment count", error));
      }
      if (canManageInterestRuns(userRole ?? null)) {
        void getPendingInterestRunForTeam(teamId).then((run) => {
          if (isCurrentRequest()) setPendingInterestRun(run);
        }).catch((error: unknown) => console.warn("[hold] Could not load pending interest run", error));
      }
    }).catch((error: unknown) => {
      if (!isMounted.current || inFlight.current?.request !== request) return;
      completed.current = null;
      const message = error instanceof Error ? error.message : "Ukendt fejl";
      setErrorMessage(`Kunne ikke hente holdoversigt (${message}).`);
    }).finally(() => {
      if (!isMounted.current || inFlight.current?.request !== request) return;
      inFlight.current = null;
      setIsLoading(false);
    });
  }, [onSeasonChange, revision, teamId, userRole]);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    loadData();

    function refreshOnVisible() {
      if (document.visibilityState === "visible") loadData();
    }

    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => document.removeEventListener("visibilitychange", refreshOnVisible);
  }, [isVisible, loadData]);

  const season = snapshot?.season ?? null;
  const [totalIssued, totalOwed, totalPaid] = [snapshot?.totalIssued ?? 0, snapshot?.totalOwed ?? 0, snapshot?.totalPaid ?? 0];
  const sortedMembers = useMemo(
    () => [...(snapshot?.memberStats ?? [])].sort((a, b) => b.totalDebt - a.totalDebt),
    [snapshot],
  );

  const topIssuedMembers = useMemo(
    () => [...(snapshot?.memberStats ?? [])].sort((a, b) => b.totalIssued - a.totalIssued),
    [snapshot],
  );

  return (
    <div className="app-page">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
        <h1 className="app-title">Hold</h1>
        {canManageMembers(userRole ?? null) && (
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={isLoading}
            title="Genindlæs holdoversigt"
            style={{
              background: "none",
              border: "none",
              fontSize: "1.5rem",
              cursor: "pointer",
              opacity: isLoading ? 0.5 : 1,
              transition: "opacity 0.2s",
            }}
          >
            🔄
          </button>
        )}
      </div>
      <p className="app-subtitle mb-6">{season?.name ?? "Holdets oversigt"}</p>

      {/* Payment claim notification badge for admins */}
      {canApprovePayments(userRole ?? null) && claimedPaymentsCount > 0 && (
        <div className="payment-claim-notification">
          <div className="payment-claim-notification__content">
            <span className="payment-claim-notification__badge">{claimedPaymentsCount}</span>
            <span className="payment-claim-notification__text">
              {claimedPaymentsCount === 1
                ? "1 betaling afventer godkendelse"
                : `${claimedPaymentsCount} betalinger afventer godkendelse`}
            </span>
          </div>
          {onOpenAdminApprovals && (
            <button
              type="button"
              onClick={onOpenAdminApprovals}
              className="payment-claim-notification__button"
            >
              Gennemgå nu →
            </button>
          )}
        </div>
      )}

      {/* Pending interest run notification for admins */}
      {canManageInterestRuns(userRole ?? null) && pendingInterestRun && (
        <div className="interest-run-notification">
          <div className="interest-run-notification__content">
            <span>📋</span>
            <span>Renter for {pendingInterestRun.month} afventer godkendelse</span>
          </div>
          {onOpenAdminSettings && (
            <button
              type="button"
              onClick={onOpenAdminSettings}
              className="interest-run-notification__button"
            >
              Gennemgå →
            </button>
          )}
        </div>
      )}

      {isLoading && <p className="status-note" role="status">{snapshot ? "Opdaterer holdoversigten…" : "Henter data..."}</p>}

      {errorMessage && (
        <div>
          <p className="status-error" role="alert">{snapshot ? "Viser senest hentede data. " : ""}{errorMessage}</p>
          <button type="button" className="btn-secondary" onClick={() => loadData(true)}>Prøv igen</button>
        </div>
      )}

      {snapshot && !season && (
        <div className="empty-state py-8">
          <p className="text-4xl mb-3">📅</p>
          <p className="text-sm font-medium">Ingen aktiv sæson</p>
          <p className="text-xs text-[var(--color-text-muted)] mt-1">
            En admin skal oprette en sæson, før bøder kan tildeles.
          </p>
        </div>
      )}

      {season && sortedMembers.length === 0 && (
        <div className="empty-state py-8">
          <p className="text-4xl mb-3">🏸</p>
          <p className="text-sm">Ingen medlemmer endnu.</p>
        </div>
      )}

      {season && sortedMembers.length > 0 && (
        <>
          {/* Bødekasse Saldo header card */}
          <div className="team-saldo-card">
            <p className="team-saldo-card__label">Bødekasse Saldo</p>
            <p className="team-saldo-card__value">{formatAmount(totalPaid)}</p>
          </div>

          {/* Podium - Top 3 members by total issued fines */}
          {sortedMembers.length >= 3 && topIssuedMembers.some(m => m.totalIssued > 0) && (
            <div className="podium">
              {topIssuedMembers.slice(0, 3).map((item, idx) => {
                const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : "🥉";
                const initials = item.user.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase()
                  .slice(0, 2);
                return (
                  <div key={item.user.id} className={`podium-slot podium-slot--rank-${idx + 1}`}>
                    <div className="podium-rank">{medal}</div>
                    <div className="podium-avatar">{initials}</div>
                    <div className="podium-name">{item.user.name}</div>
                    <div className="podium-amount">{formatAmount(item.totalIssued)}</div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Celebration when all debts cleared */}
          {totalOwed === 0 && totalPaid > 0 && (
            <div className="celebration-card">
              <p className="celebration-card__emoji">🎉</p>
              <p className="celebration-card__title">Alle bøder betalt!</p>
              <p className="celebration-card__text">
                Hele holdet har betalt deres bøder. Kassen har {formatAmount(totalPaid)}!
              </p>
            </div>
          )}

          {/* 3 stat cards */}
          <div className="team-stats">
            <div className="team-stat-card">
              <span className="team-stat-card__emoji">📋</span>
              <span className="team-stat-card__label">Udstedt bøder</span>
              <span className="team-stat-card__value">{formatAmount(totalIssued)}</span>
            </div>
            <div className="team-stat-card team-stat-card--owed">
              <span className="team-stat-card__emoji">⏳</span>
              <span className="team-stat-card__label">Skyldigt</span>
              <span className="team-stat-card__value">{formatAmount(totalOwed)}</span>
            </div>
            <div className="team-stat-card team-stat-card--paid">
              <span className="team-stat-card__emoji">✅</span>
              <span className="team-stat-card__label">Indbetalt</span>
              <span className="team-stat-card__value">{formatAmount(totalPaid)}</span>
            </div>
          </div>

          {/* Member list */}
          <section aria-label="Holdoversigt">
            <h2 className="member-list-header">Medlemmer ({sortedMembers.length})</h2>
            <ul className="team-member-list">
              {sortedMembers.map((item) => {
                const initials = item.user.name
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase()
                  .slice(0, 2);
                const roleLabel =
                  item.role === "admin"
                    ? "Admin"
                    : "Medlem";
                return (
                  <li key={item.user.id}>
                    <button
                      type="button"
                      className="team-member-row"
                      onClick={() => onMemberSelect({
                        userId: item.user.id,
                        name: item.user.name,
                        season,
                        balance: item.balance,
                        interestTotal: item.interestTotal,
                      })}
                    >
                      <div className="team-member-row__left">
                        <div className="team-member-avatar">{initials || "👤"}</div>
                        <div className="team-member-info">
                          <p className="team-member-info__name">
                            {item.user.name}
                            {item.hasPending && <span className="badge badge--pending">Afventer</span>}
                          </p>
                          <p className="team-member-info__role">{roleLabel}</p>
                        </div>
                      </div>
                      <div className="team-member-row__right">
                        {item.totalDebt > 0 ? (
                          <>
                            <p className="team-member-saldo team-member-saldo--owed">
                              {formatAmount(item.totalDebt)}
                            </p>
                            <p className="team-member-saldo__sub">skylder</p>
                          </>
                        ) : item.paidAmount > 0 ? (
                          <>
                            <p className="team-member-saldo team-member-saldo--paid">
                              {formatAmount(item.paidAmount)}
                            </p>
                            <p className="team-member-saldo__sub">betalt ✓</p>
                          </>
                        ) : (
                          <p className="team-member-saldo team-member-saldo--zero">0 kr.</p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
