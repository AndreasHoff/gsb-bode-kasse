import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeamOverview from "./TeamOverview";
import type { Season } from "../../types/domain";

const firestore = vi.hoisted(() => ({
  getActiveSeason: vi.fn(),
  getUsers: vi.fn(),
  getUsersByIds: vi.fn(),
  getMemberships: vi.fn(),
  getSeasonBalances: vi.fn(),
  getPaymentsForReconciliation: vi.fn(),
  getClaimedPaymentCount: vi.fn(),
  getInterestChargesForSeason: vi.fn(),
  getPendingInterestRunForTeam: vi.fn(),
}));
vi.mock("../../lib/firestore", () => firestore);

const season = { id: "season-1", name: "Sæson 26/27" } satisfies Pick<Season, "id" | "name">;
const balance = {
  userId: "member-1", outstandingBalance: 50, pendingBalance: 0, approvedBalance: 25, interestBalance: 5,
};

function renderHold(userRole: "member" | "admin" = "member") {
  const onMemberSelect = vi.fn();
  const onSeasonChange = vi.fn();
  const view = (isVisible: boolean, teamId = "team-1", revision = 0) => (
    <StrictMode>
      <div hidden={!isVisible}>
        <TeamOverview
          key={teamId}
          teamId={teamId}
          userRole={userRole}
          revision={revision}
          isVisible={isVisible}
          onSeasonChange={onSeasonChange}
          onMemberSelect={onMemberSelect}
        />
      </div>
    </StrictMode>
  );
  return { ...render(view(true)), view, onMemberSelect, onSeasonChange };
}

describe("Hold snapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firestore.getActiveSeason.mockResolvedValue(season);
    firestore.getUsersByIds.mockResolvedValue([{ id: "member-1", name: "Spiller En" }]);
    firestore.getMemberships.mockResolvedValue([{ userId: "member-1", role: "member", isActive: true }]);
    firestore.getSeasonBalances.mockResolvedValue([balance]);
    firestore.getPaymentsForReconciliation.mockResolvedValue([]);
    firestore.getPendingInterestRunForTeam.mockResolvedValue(null);
    firestore.getClaimedPaymentCount.mockResolvedValue(0);
  });

  it("reuses Hold on Back and passes the existing balance and season to the profile", async () => {
    const { rerender, view, onMemberSelect } = renderHold();
    fireEvent.click(await screen.findByRole("button", { name: /Spiller En/ }));
    expect(onMemberSelect).toHaveBeenCalledWith({ userId: "member-1", name: "Spiller En", season, balance, interestTotal: 5 });

    rerender(view(false));
    rerender(view(true));
    expect(screen.getByRole("button", { name: /Spiller En/ })).toBeVisible();
    expect(firestore.getActiveSeason).toHaveBeenCalledTimes(1);
    expect(firestore.getPaymentsForReconciliation).not.toHaveBeenCalled();
    expect(firestore.getInterestChargesForSeason).not.toHaveBeenCalled();
    expect(firestore.getPendingInterestRunForTeam).not.toHaveBeenCalled();
    expect(firestore.getClaimedPaymentCount).not.toHaveBeenCalled();
  });

  it("only looks up profiles for active members of the selected team", async () => {
    firestore.getMemberships.mockResolvedValue([
      { userId: "member-1", role: "member", isActive: true },
      { userId: "inactive", role: "member", isActive: false },
    ]);
    renderHold();
    expect(await screen.findByRole("button", { name: /Spiller En/ })).toBeVisible();
    expect(firestore.getUsersByIds).toHaveBeenCalledWith(["member-1"]);
    expect(firestore.getUsers).not.toHaveBeenCalled();
  });

  it("uses the season balance for pending badges without loading payment history", async () => {
    firestore.getSeasonBalances.mockResolvedValue([{ ...balance, pendingBalance: 25 }]);
    renderHold();

    expect(await screen.findByRole("button", { name: /Spiller En Afventer/ })).toBeVisible();
    expect(firestore.getPaymentsForReconciliation).not.toHaveBeenCalled();
  });

  it("shows the roster while the admin payment count is loading", async () => {
    let resolveCount!: (value: number) => void;
    firestore.getClaimedPaymentCount.mockImplementationOnce(() => new Promise((resolve) => { resolveCount = resolve; }));
    renderHold("admin");

    expect(await screen.findByRole("button", { name: /Spiller En/ })).toBeVisible();
    expect(firestore.getClaimedPaymentCount).toHaveBeenCalledWith("team-1");
    expect(firestore.getClaimedPaymentCount).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/betalinger afventer godkendelse/)).not.toBeInTheDocument();

    await act(async () => { resolveCount(2); });
    expect(screen.getByText("2 betalinger afventer godkendelse")).toBeVisible();
    expect(firestore.getPaymentsForReconciliation).not.toHaveBeenCalled();
  });

  it("refreshes the expired snapshot once and keeps it visible when retrying a failure", async () => {
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(100_000);
      const { rerender, view } = renderHold();
      expect(await screen.findByRole("button", { name: /Spiller En/ })).toBeVisible();
      rerender(view(false));
      now.mockReturnValue(131_000);
      firestore.getActiveSeason.mockRejectedValueOnce(new Error("Offline"));
      rerender(view(true));
      fireEvent(document, new Event("visibilitychange"));

      expect(await screen.findByRole("alert")).toHaveTextContent(/Viser senest hentede data/);
      expect(screen.getByRole("button", { name: /Spiller En/ })).toBeVisible();
      expect(firestore.getActiveSeason).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByRole("button", { name: "Prøv igen" }));
      await waitFor(() => expect(firestore.getSeasonBalances).toHaveBeenCalledTimes(2));
    } finally {
      now.mockRestore();
    }
  });

  it("drops an in-flight result when the team scope changes", async () => {
    let resolveOld!: (value: typeof season) => void;
    firestore.getActiveSeason.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const { rerender, view, onSeasonChange } = renderHold();
    firestore.getActiveSeason.mockResolvedValue({ id: "season-2", name: "Sæson 27/28" });
    firestore.getUsersByIds.mockResolvedValue([{ id: "member-2", name: "Spiller To" }]);
    rerender(view(true, "team-2"));
    expect(await screen.findByRole("button", { name: /Spiller To/ })).toBeVisible();

    await act(async () => { resolveOld(season); });
    expect(screen.queryByRole("button", { name: /Spiller En/ })).not.toBeInTheDocument();
    expect(onSeasonChange).toHaveBeenCalledTimes(1);
    expect(onSeasonChange).toHaveBeenCalledWith("season-2");
  });

  it("keeps paused-member balances but excludes removed members from team totals", async () => {
    firestore.getMemberships.mockResolvedValue([
      { userId: "active-1", role: "member", isActive: true },
      {
        userId: "inactive-1",
        role: "member",
        isActive: false,
        inactiveAt: "2026-12-15T10:00:00.000Z",
      },
      {
        userId: "removed-1",
        role: "member",
        isActive: false,
        removedAt: "2026-12-14T10:00:00.000Z",
      },
    ]);
    firestore.getSeasonBalances.mockResolvedValue([
      { userId: "active-1", outstandingBalance: 100, pendingBalance: 0, approvedBalance: 0 },
      { userId: "inactive-1", outstandingBalance: 50, pendingBalance: 0, approvedBalance: 665, interestBalance: 75 },
      { userId: "removed-1", outstandingBalance: 200, pendingBalance: 0, approvedBalance: 500 },
    ]);
    firestore.getUsersByIds.mockResolvedValue([
      { id: "active-1", name: "Aktiv Spiller" },
      { id: "inactive-1", name: "Inaktiv Spiller" },
    ]);

    renderHold();
    await screen.findByRole("button", { name: /Aktiv Spiller/ });

    expect(screen.getByText("Skyldigt").closest(".team-stat-card")).toHaveTextContent("225 kr");
    expect(screen.getByText("Indbetalt").closest(".team-stat-card")).toHaveTextContent("665 kr");
    expect(screen.getByRole("button", { name: /Inaktiv Spiller Inaktiv/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Fjernet Spiller/ })).not.toBeInTheDocument();
  });
});
