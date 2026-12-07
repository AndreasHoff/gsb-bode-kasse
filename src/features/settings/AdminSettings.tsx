// Feature: Admin Settings (F021, F022, F015, F023, F029, F032, F033)
// Tabbed admin panel: payment approval, refunds/reconciliation, season management, member management, team configuration, interest charges.

import { useState } from "react";
import type { Role } from "../../types/domain";
import { canApprovePayments, canManageSeasons, canManageMembers, canManageInterestRuns } from "../../lib/permissions";
import AdminApproval from "../payments/AdminApproval";
import MemberManagement from "./MemberManagement";
import RefundReconcile from "./RefundReconcile";
import TeamConfiguration from "./TeamConfiguration";
import AdminInterestCharges from "../interest-charges/AdminInterestCharges";
import "./admin-settings.css";

type AdminTab = "payments" | "refunds" | "fines" | "members" | "config" | "interest";

interface Props {
  teamId: string;
  actorId: string;
  userRole: Role | null;
  onSeasonClosed: () => void;
}

export default function AdminSettings({ teamId, actorId, userRole, onSeasonClosed }: Props) {
  const [activeTab, setActiveTab] = useState<AdminTab>("payments");

  const showPayments = canApprovePayments(userRole);
  const showSeason = canManageSeasons(userRole);
  const showMembers = canManageMembers(userRole);
  const showInterest = canManageInterestRuns(userRole);

  return (
    <div className="admin-settings">
      <nav className="admin-settings__tabs" aria-label="Admin-sektioner">
        {showPayments && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "payments" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("payments")}
          >
            Betalinger
          </button>
        )}
        {showPayments && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "refunds" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("refunds")}
          >
            Refunder
          </button>
        )}
        {/* {showSeason && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "fines" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("fines")}
          >
            Bøder
          </button>
        )} */}
        {showMembers && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "members" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("members")}
          >
            Medlemmer
          </button>
        )}
        {showSeason && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "config" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("config")}
          >
            Indstillinger
          </button>
        )}
        {showInterest && (
          <button
            type="button"
            className={`admin-settings__tab${activeTab === "interest" ? " admin-settings__tab--active" : ""}`}
            onClick={() => setActiveTab("interest")}
          >
            Rentegebyr
          </button>
        )}
      </nav>

      <div className="admin-settings__content">
        {activeTab === "payments" && showPayments && (
          <AdminApproval
            teamId={teamId}
            actorId={actorId}
            userRole={userRole}
          />
        )}
        {activeTab === "refunds" && showPayments && (
          <RefundReconcile teamId={teamId} actorId={actorId} />
        )}
        {/* {activeTab === "fines" && showSeason && (
          <ImportFineRules teamId={teamId} actorId={actorId} />
        )} */}
        {activeTab === "members" && showMembers && (
          <MemberManagement teamId={teamId} actorId={actorId} />
        )}
        {activeTab === "config" && showSeason && (
          <TeamConfiguration teamId={teamId} actorId={actorId} onSeasonClosed={onSeasonClosed} />
        )}
        {activeTab === "interest" && showInterest && (
          <AdminInterestCharges teamId={teamId} userRole={userRole} userId={actorId} />
        )}
      </div>
    </div>
  );
}
