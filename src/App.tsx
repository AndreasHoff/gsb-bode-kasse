import { useCallback, useEffect, useRef, useState } from "react";
import type { User as FirebaseUser } from "firebase/auth";
import patchNotesMarkdown from "../docs/PATCH_NOTES.md?raw";
import { VersionBadge } from "patch-notes";
import TeamOverview, { type SelectedMember } from "./features/overview/TeamOverview";
import FineRulesCatalog from "./features/fine-rules/FineRulesCatalog";
import AssignFine from "./features/fines/AssignFine";
import AwardTournamentCredit from "./features/credits/AwardTournamentCredit";
import Evangeliet from "./features/evangeliet/Evangeliet";
import ActivityLog from "./features/activity/ActivityLog";
import { changeMemberRole } from "./services/membershipService";
import WelcomeAuth from "./features/auth/WelcomeAuth";
import Proposals from "./features/proposals/Proposals";
import UserProfile from "./features/profile/UserProfile";
import MemberProfile from "./features/personal/MemberProfile";
import NotificationCenter from "./features/personal/NotificationCenter";
import PatchNotesPage from "./features/patch-notes/PatchNotes";
import BottomNavbar from "./components/BottomNavbar";
import UndoToast from "./components/UndoToast";
import AdminSettings from "./features/settings/AdminSettings";
import { canAssignFines, canApprovePayments } from "./lib/permissions";
import {
  ensurePersistentAuth,
  onAuthChange,
  registerWithEmail,
  signInWithEmail,
  signOut,
} from "./lib/auth";
import {
  ensureUserProfile,
  getActiveMembershipsForUser,
  getTeams,
  bulkSoftDeleteFines,
  upsertMembership,
} from "./lib/firestore";
import type { Role, Membership } from "./types/domain";
import "./App.css";

type Tab =
  | "overview"
  | "assign-fine"
  | "personal"
  | "fine-rules"
  | "evangeliet"
  | "activity"
  | "proposals"
  | "patch-notes"
  | "settings";
type AppStatus = "checking" | "signed-out" | "ready" | "no-membership";
type ColorTheme = "green" | "violet";

const THEME_STORAGE_KEY = "gsb-color-theme";
const APP_VERSION_STORAGE_KEY = "gsb-last-seen-version";

function App() {
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [isSideMenuOpen, setIsSideMenuOpen] = useState(false);
  const [status, setStatus] = useState<AppStatus>("checking");
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [teamId, setTeamId] = useState("");
  const [userRole, setUserRole] = useState<Role | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [userId, setUserId] = useState("");
  const [viewingMember, setViewingMember] = useState<SelectedMember | null>(null);
  const [holdRevision, setHoldRevision] = useState(0);
  const [seasonRevision, setSeasonRevision] = useState(0);
  const invalidateHold = useCallback(() => setHoldRevision((revision) => revision + 1), []);
  const [lastAssignedFines, setLastAssignedFines] = useState<{
    teamId: string;
    fineIds: string[];
    memberNames: string[];
  } | null>(null);
  const [isUndoingAssign, setIsUndoingAssign] = useState(false);
  const [colorTheme, setColorTheme] = useState<ColorTheme>(() => getInitialTheme());
  const [isVersionUpdating, setIsVersionUpdating] = useState(false);
  const [activeSeasonId, setActiveSeasonId] = useState("");
  const [assignFineMode, setAssignFineMode] = useState<"assign" | "award-credit">("assign");
  // Holds the name entered during registration so syncUserSession can use it
  // before Firebase Auth's onAuthStateChanged fires (before updateProfile runs).
  const pendingNameRef = useRef<string | null>(null);

  const isAuthLoading = status === "checking" || isSubmittingAuth;

  useEffect(() => {
    let isAlive = true;
    let unsubscribe: (() => void) | null = null;

    void setupAuthListener();

    async function setupAuthListener(): Promise<void> {
      // Check if there's a new version available
      const currentVersion = getCurrentVersionFromPatchNotes(patchNotesMarkdown);
      const lastSeenVersion = window.localStorage.getItem(APP_VERSION_STORAGE_KEY);
      const hasNewVersion = lastSeenVersion !== null && lastSeenVersion !== currentVersion;
      setIsVersionUpdating(hasNewVersion);
      // Store current version for next time
      window.localStorage.setItem(APP_VERSION_STORAGE_KEY, currentVersion);

      try {
        await ensurePersistentAuth();
      } catch {
        // Continue with default persistence if local persistence is unavailable.
      }

      if (!isAlive) {
        return;
      }

      unsubscribe = onAuthChange((user) => {
        void syncUserSession(user);
      });
    }

    async function syncUserSession(user: FirebaseUser | null): Promise<void> {
      if (!isAlive) {
        return;
      }

      setAuthError(null);
      setViewingMember(null);
      setActiveSeasonId("");

      if (!user) {
        setStatus("signed-out");
        setActiveTab("overview");
        setDisplayName("");
        setUserEmail("");
        setTeamId("");
        setUserRole(null);
        setUserId("");
        return;
      }

      setStatus("checking");

      try {
        const resolvedName =
          pendingNameRef.current ||
          user.displayName?.trim() ||
          user.email ||
          "Spiller";

        console.log("[auth] Starting session sync for user:", user.uid);

        const userProfile = await ensureUserProfile({
          id: user.uid,
          name: resolvedName,
          email: user.email || "ukendt@bruger.local",
          avatarUrl: user.photoURL || undefined,
        });
        const rawUserProfile = userProfile as unknown as Record<string, unknown>;
        setUserEmail(userProfile.email);
        const memberships = await getActiveMembershipsForUser(user.uid);

        if (memberships.length === 0) {
          const teams = await getTeams();

          const defaultTeam =
            teams.find((team) => team.slug.trim().toLowerCase() === "gsb") ||
            teams.find((team) => team.name.trim().toLowerCase() === "gsb") ||
            teams[0];

          if (!defaultTeam) {
            setDisplayName(userProfile.name);
            setTeamId("");
            setUserRole(null);
            setUserId(user.uid);
            setStatus("no-membership");
            return;
          }

          const createdMembership = await upsertMembership(
            {
              userId: user.uid,
              role: "member",
              joinedAt: new Date().toISOString(),
              isActive: true,
            },
            user.uid,
            "member.added",
            defaultTeam.id,
          );

          console.log("[auth] Session trace:", {
            authUid: user.uid,
            usersDocumentPath: `users/${user.uid}`,
            usersDocument: {
              createdAt: userProfile.createdAt,
              email: userProfile.email,
              name: userProfile.name,
              role: rawUserProfile.role ?? null,
            },
            membershipDocumentPath: `teams/${defaultTeam.id}/members/${createdMembership.id}`,
            membershipDocument: {
              role: createdMembership.role,
              userId: createdMembership.userId,
              isActive: createdMembership.isActive,
            },
            note: "No active membership existed, so the app created one with role 'member'.",
          });

          setUserId(user.uid);
          setTeamId(defaultTeam.id);
          setUserRole(createdMembership.role);
          setDisplayName(userProfile.name);
          setStatus("ready");
          return;
        }

        const primaryMembership = memberships[0];

        console.log("[auth] Session trace:", {
          authUid: user.uid,
          usersDocumentPath: `users/${user.uid}`,
          usersDocument: {
            createdAt: userProfile.createdAt,
            email: userProfile.email,
            name: userProfile.name,
            role: rawUserProfile.role ?? null,
          },
          membershipDocumentPath: `teams/${primaryMembership.teamId}/members/${primaryMembership.id}`,
          membershipDocument: {
            role: primaryMembership.role,
            userId: primaryMembership.userId,
            isActive: primaryMembership.isActive,
          },
        });
        
        setMembership(primaryMembership);
        setUserId(user.uid);
        setTeamId(primaryMembership.teamId);
        setUserRole(primaryMembership.role);
        setDisplayName(userProfile.name);
        setStatus("ready");
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error("[auth] Session sync failed at unknown step:", {
          error,
          message: errorMessage,
          stack: error instanceof Error ? error.stack : undefined,
        });
        setAuthError(toFriendlyErrorMessage(error));
        setStatus("signed-out");
      }
    }

    return () => {
      isAlive = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", colorTheme);
    window.localStorage.setItem(THEME_STORAGE_KEY, colorTheme);
  }, [colorTheme]);

  function selectTab(tab: Tab) {
    if (activeTab === "settings" && tab !== "settings") invalidateHold();
    setViewingMember(null);
    setActiveTab(tab);
  }

  //const appVersion = getCurrentVersionFromPatchNotes(patchNotesMarkdown);

  async function handleUndoLastAssignedFines(): Promise<void> {
    if (!lastAssignedFines || !userId) {
      return;
    }

    setIsUndoingAssign(true);
    try {
      await bulkSoftDeleteFines(lastAssignedFines.teamId, lastAssignedFines.fineIds, userId);
      invalidateHold();
      setLastAssignedFines(null);
    } catch (error) {
      console.error("[fines] Undo assign failed", error);
    } finally {
      setIsUndoingAssign(false);
    }
  }

  async function handleLoginWithEmail(
    email: string,
    password: string,
  ): Promise<void> {
    setIsSubmittingAuth(true);
    setAuthError(null);

    try {
      await signInWithEmail(email, password);
    } catch (error) {
      console.error("[auth] Login failed", error);
      setAuthError(toFriendlyErrorMessage(error));
    } finally {
      setIsSubmittingAuth(false);
    }
  }

  async function handleRegisterWithEmail(
    name: string,
    email: string,
    password: string,
  ): Promise<void> {
    setIsSubmittingAuth(true);
    setAuthError(null);

    pendingNameRef.current = name.trim();
    try {
      await registerWithEmail(name, email, password);
    } catch (error) {
      console.error("[auth] Registration failed", error);
      setAuthError(toFriendlyErrorMessage(error));
    } finally {
      pendingNameRef.current = null;
      setIsSubmittingAuth(false);
    }
  }

  async function handleSignOut(): Promise<void> {
    await signOut();
  }

  if (status === "signed-out") {
    return (
      <WelcomeAuth
        isLoading={isAuthLoading}
        errorMessage={authError}
        onLogin={handleLoginWithEmail}
        onRegister={handleRegisterWithEmail}
      />
    );
  }

  if (status === "checking") {
    return (
      <div className="app-screen app-screen--center">
        {isVersionUpdating && (
          <div className="startup-loading" role="status" aria-live="polite">
            <span className="startup-loading__spinner" aria-hidden="true" />
            <p className="status-note">Ny version opdateres. Der går lige et par sekunder…</p>
          </div>
        )}
        {!isVersionUpdating && (
          <div className="startup-loading" role="status" aria-live="polite">
            <span className="startup-loading__spinner" aria-hidden="true" />
          </div>
        )}
      </div>
    );
  }

  if (status === "no-membership") {
    return (
      <div className="app-screen">
        <h1 className="app-title">Hej {displayName}</h1>
        <p className="app-subtitle mt-3">
          Din konto er oprettet, men du har endnu ikke et aktivt holdmedlemskab.
        </p>
        <p className="app-subtitle mt-2">
          Kontakt en admin i dit hold for at blive tilføjet.
        </p>
        <button
          type="button"
          onClick={() => {
            void handleSignOut();
          }}
          className="btn-primary mt-6 w-full"
        >
          Log ud
        </button>
      </div>
    );
  }

  const primaryMenuItems: Array<{ tab: Tab; label: string; emoji: string }> = [
    { tab: "overview", label: "Hold", emoji: "🏆" },
    { tab: "personal", label: "Profil", emoji: "👤" },
    { tab: "fine-rules", label: "Bøder", emoji: "📋" },
    { tab: "evangeliet", label: "Evangeliet", emoji: "📜" },
    { tab: "activity", label: "Historik", emoji: "📊" },
  ];
  
  // Bottom navbar items - filter out evangeliet for non-admins
  const bottomNavbarItems = primaryMenuItems.filter(
    (item) => item.tab !== "evangeliet" || userRole === "admin"
  );
  
  // Sidemenu starts with primary items, also filtered for evangeliet
  const menuItems = primaryMenuItems.filter(
    (item) => item.tab !== "evangeliet" || userRole === "admin"
  );

  if (canAssignFines(userRole)) {
    menuItems.splice(1, 0, { tab: "assign-fine", label: "Giv bøde", emoji: "🎯" });
  }

  if (canApprovePayments(userRole)) {
    menuItems.push({ tab: "settings", label: "Indstillinger", emoji: "⚙️" });
  }

  if (userRole === "admin") {
    menuItems.push(
      { tab: "proposals", label: "Idéforslag", emoji: "💡" },
    );
  }

  // Add patch notes to menu for all users
  menuItems.push(
    { tab: "patch-notes", label: "Patchnoter", emoji: "📝" },
  );

  const toggleRole = async () => {
    if (!membership) {
      console.error("No membership loaded");
      return;
    }

    console.log("Current role:", userRole);
    const newRole = membership.role === "admin"
      ? "member"
      : "admin";

    try {
      await changeMemberRole(
        membership,
        newRole,
        userId,
        teamId,
      );

      setUserRole(newRole);

      setMembership({
        ...membership,
        role: newRole,
      });
      console.log("Role changed successfully to:", newRole);
  } catch (error) {
    console.error("Failed to change role:", error);
  }
  };

  return (
    <div className="app-shell">
      {isSideMenuOpen && (
        <button
          type="button"
          className="app-menu-backdrop"
          aria-label="Luk sidemenu"
          onClick={() => setIsSideMenuOpen(false)}
        />
      )}
      {isSideMenuOpen && (
        <aside id="app-side-menu" className="app-side-menu app-side-menu--open">
          <div className="app-side-menu__header">
            {userEmail === "mchoffn@hotmail.com" && (
              <button type="button" onClick={toggleRole}>
                Skift rolle {userRole}
              </button>
            )}
          </div>
          <nav className="app-side-menu__nav">
            {menuItems.map((item) => (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  selectTab(item.tab);
                  setIsSideMenuOpen(false);
                }}
                className={`app-side-menu__button ${
                  activeTab === item.tab ? "app-side-menu__button--active" : ""
                }`}
              >
                <span>{item.emoji}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <button
            type="button"
            onClick={() => {
              void handleSignOut();
            }}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            Log ud
          </button>
        </aside>
      )}
      <header className="app-header">
        <div className="app-navbar">
          <button
            type="button"
            onClick={() => setIsSideMenuOpen((open) => !open)}
            className="app-navbar__burger"
            aria-controls="app-side-menu"
            aria-expanded={isSideMenuOpen}
            aria-label={isSideMenuOpen ? "Luk menu" : "Åbn menu"}
          >
            ☰
          </button>
          <div className="app-navbar__brand">
            <p className="app-title app-title--compact">GSB Bødekasse</p>
            <VersionBadge
              version={getCurrentVersionFromPatchNotes(patchNotesMarkdown)}
              onClick={() => selectTab("patch-notes")}
              title="Se patchnoter"
              className="app-version-link"
            />
          </div>
          <div className="app-navbar__user">
            <button
              type="button"
              onClick={() =>
                setColorTheme((current) =>
                  current === "green" ? "violet" : "green",
                )
              }
              className="app-navbar__theme-toggle"
              aria-label={
                colorTheme === "green"
                  ? "Skift til violet tema"
                  : "Skift til grønt tema"
              }
              title={
                colorTheme === "green"
                  ? "Skift til violet tema"
                  : "Skift til grønt tema"
              }
            >
              🎨
            </button>
            <div className="app-navbar__user-info">
              <p className="app-subtitle app-navbar__user-name">{displayName}</p>
            </div>
          </div>
        </div>
      </header>

      {/* Page content */}
      <main className="app-main">
        {teamId && userId && (
          <NotificationCenter teamId={teamId} userId={userId} />
        )}
        {viewingMember && (
          <MemberProfile
            key={JSON.stringify([teamId, viewingMember.season.id, viewingMember.userId])}
            userId={viewingMember.userId}
            userName={viewingMember.name}
            teamId={teamId}
            actorId={userId}
            actorRole={userRole}
            initialSeason={viewingMember.season}
            initialBalance={viewingMember.balance}
            initialInterestTotal={viewingMember.interestTotal}
            onDataChanged={invalidateHold}
            onBack={() => setViewingMember(null)}
          />
        )}
        <div hidden={Boolean(viewingMember) || activeTab !== "overview"}>
          <TeamOverview
            key={JSON.stringify([userId, teamId, userRole, seasonRevision])}
            teamId={teamId}
            userRole={userRole}
            isVisible={!viewingMember && activeTab === "overview"}
            revision={holdRevision}
            onSeasonChange={setActiveSeasonId}
            onOpenAdminApprovals={() => selectTab("settings")}
            onOpenAdminSettings={() => selectTab("settings")}
            onMemberSelect={setViewingMember}
          />
        </div>
        {!viewingMember && activeTab === "assign-fine" && (
          <div>
            {/* Mode toggle */}
            <div className="assign-fine-mode-toggle" style={{ marginBottom: "1.5rem", display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                onClick={() => setAssignFineMode("assign")}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "0.375rem",
                  border: "1px solid var(--color-border)",
                  backgroundColor: assignFineMode === "assign" ? "var(--color-primary)" : "transparent",
                  color: assignFineMode === "assign" ? "white" : "var(--color-text)",
                  cursor: "pointer",
                  fontWeight: assignFineMode === "assign" ? "600" : "400",
                  transition: "all 0.2s",
                  flex: 1,
                  textAlign: "center",
                }}
              >
                🎯 Giv bøde
              </button>
              <button
                type="button"
                onClick={() => setAssignFineMode("award-credit")}
                style={{
                  padding: "0.5rem 1rem",
                  borderRadius: "0.375rem",
                  border: "1px solid var(--color-border)",
                  backgroundColor: assignFineMode === "award-credit" ? "var(--color-primary)" : "transparent",
                  color: assignFineMode === "award-credit" ? "white" : "var(--color-text)",
                  cursor: "pointer",
                  fontWeight: assignFineMode === "award-credit" ? "600" : "400",
                  transition: "all 0.2s",
                  flex: 1,
                  textAlign: "center",
                }}
              >
                🏆 Turneringspris
              </button>
            </div>

            {/* Assign Fine mode */}
            {assignFineMode === "assign" && (
              <AssignFine
                teamId={teamId}
                actorId={userId}
                actorRole={userRole}
                onAssigned={({ fineIds, memberNames }) => {
                  invalidateHold();
                  setLastAssignedFines({
                    teamId,
                    fineIds,
                    memberNames,
                  });
                }}
              />
            )}

            {/* Award Credit mode */}
            {assignFineMode === "award-credit" && (
              <AwardTournamentCredit
                teamId={teamId}
                actorId={userId}
                actorRole={userRole}
                onAwarded={({ memberName }) => {
                  invalidateHold();
                  setLastAssignedFines({
                    teamId,
                    fineIds: [],
                    memberNames: [memberName],
                  });
                }}
              />
            )}
          </div>
        )}
        {!viewingMember && activeTab === "personal" && (
          <UserProfile
            userId={userId}
            teamId={teamId}
            email={userEmail}
            displayName={displayName}
            onNameChange={(name) => {
              setDisplayName(name);
              invalidateHold();
            }}
            onPaymentRegistered={invalidateHold}
          />
        )}
        {!viewingMember && activeTab === "fine-rules" && (
          <FineRulesCatalog
            teamId={teamId}
            userRole={userRole}
            userId={userId}
            userName={displayName}
            activeSeasonId={activeSeasonId}
          />
        )}
        {!viewingMember && activeTab === "evangeliet" && <Evangeliet teamId={teamId} />}
        {!viewingMember && activeTab === "activity" && <ActivityLog teamId={teamId} />}
        {!viewingMember && activeTab === "proposals" && <Proposals />}
        {!viewingMember && activeTab === "patch-notes" && (
          <PatchNotesPage colorTheme={colorTheme} />
        )}
        {!viewingMember && activeTab === "settings" && (
          <AdminSettings
            teamId={teamId}
            actorId={userId}
            userRole={userRole}
            onSeasonClosed={() => {
              setActiveSeasonId("");
              setSeasonRevision((revision) => revision + 1);
            }}
          />
        )}

      </main>

      {lastAssignedFines && (
        <UndoToast
          message={
            lastAssignedFines.fineIds.length === 1
              ? `Bøde tildelt til ${lastAssignedFines.memberNames[0]}.`
              : `${lastAssignedFines.fineIds.length} bøder tildelt.`
          }
          onUndo={() => {
            void handleUndoLastAssignedFines();
          }}
          isUndoing={isUndoingAssign}
          onHidden={() => {
            setLastAssignedFines(null);
          }}
        />
      )}

      <BottomNavbar
        items={bottomNavbarItems}
        activeTab={activeTab}
        onTabChange={selectTab}
      />
    </div>
  );
}

export default App;

function getCurrentVersionFromPatchNotes(patchNotes: string): string {
  const latestVersionMatch = patchNotes.match(/^##\s+(v\d+\.\d+\.\d+)/m);
  if (!latestVersionMatch) {
    return "v0.0.0";
  }

  return latestVersionMatch[1];
}

function getInitialTheme(): ColorTheme {
  const storedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
  return storedTheme === "violet" ? "violet" : "green";
}

function toFriendlyErrorMessage(error: unknown): string {
  const errorCode = getErrorCode(error);
  const errorMessage = error instanceof Error ? error.message : "Ukendt fejl";

  if (errorCode === "auth/invalid-credential") {
    return "Forkert e-mail eller adgangskode.";
  }

  if (errorCode === "auth/email-already-in-use") {
    return "E-mailen er allerede i brug.";
  }

  if (errorCode === "auth/weak-password") {
    return "Adgangskoden er for svag. Brug mindst 6 tegn.";
  }

  if (errorCode === "auth/popup-closed-by-user") {
    return "Loginvinduet blev lukket før login blev gennemført.";
  }

  if (errorCode === "auth/too-many-requests") {
    return "For mange loginforsøg. Prøv igen om lidt.";
  }

  if (errorCode === "auth/network-request-failed") {
    return "Netværksfejl under login. Tjek forbindelse og prøv igen.";
  }

  if (errorCode === "auth/invalid-email") {
    return "E-mailadressen er ugyldig.";
  }

  if (errorCode === "permission-denied") {
    return "Adgang nægtet af Firestore-regler (permission-denied).";
  }

  if (errorCode === "failed-precondition") {
    return "Mangler backend-konfiguration (failed-precondition), fx Firestore index.";
  }

  if (errorCode) {
    return `Loginfejl (${errorCode}): ${errorMessage}`;
  }

  return `Loginfejl: ${errorMessage}`;
}

function getErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }

  const maybeCode = (error as { code?: unknown }).code;
  return typeof maybeCode === "string" ? maybeCode : null;
}

