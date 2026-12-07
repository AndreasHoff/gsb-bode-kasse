import { StrictMode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeamOverview from "./TeamOverview";
import type { Season } from "../../types/domain";

const firestore = vi.hoisted(() => ({
  getActiveSeason: vi.fn(),
  getUsers: vi.fn(),
  getMemberships: vi.fn(),
  getSeasonBalances: vi.fn(),
  getPaymentsForReconciliation: vi.fn(),
  getInterestChargesForSeason: vi.fn(),
  getPendingInterestRunForTeam: vi.fn(),
}));
const getClaimedPayments = vi.hoisted(() => vi.fn());
vi.mock("../../lib/firestore", () => firestore);
vi.mock("../../lib/firestore/payments", () => ({ getClaimedPayments }));

const season = { id: "season-1", name: "Sæson 26/27" } satisfies Pick<Season, "id" | "name">;
const balance = {
  userId: "member-1", outstandingBalance: 50, pendingBalance: 0, approvedBalance: 25,
};

function renderHold() {
  const onMemberSelect = vi.fn();
  const onSeasonChange = vi.fn();
  const view = (isVisible: boolean, teamId = "team-1", revision = 0) => (
    <StrictMode>
      <div hidden={!isVisible}>
        <TeamOverview
          key={teamId}
          teamId={teamId}
          userRole="member"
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
    firestore.getUsers.mockResolvedValue([{ id: "member-1", name: "Spiller En" }]);
    firestore.getMemberships.mockResolvedValue([{ userId: "member-1", role: "member" }]);
    firestore.getSeasonBalances.mockResolvedValue([balance]);
    firestore.getPaymentsForReconciliation.mockResolvedValue([]);
    firestore.getInterestChargesForSeason.mockResolvedValue([{ userId: "member-1", amount: 5 }]);
    firestore.getPendingInterestRunForTeam.mockResolvedValue(null);
    getClaimedPayments.mockResolvedValue([]);
  });

  it("reuses Hold on Back and passes the existing balance and season to the profile", async () => {
    const { rerender, view, onMemberSelect } = renderHold();
    fireEvent.click(await screen.findByRole("button", { name: /Spiller En/ }));
    expect(onMemberSelect).toHaveBeenCalledWith({ userId: "member-1", name: "Spiller En", season, balance, interestTotal: 5 });

    rerender(view(false));
    rerender(view(true));
    expect(screen.getByRole("button", { name: /Spiller En/ })).toBeVisible();
    expect(firestore.getActiveSeason).toHaveBeenCalledTimes(1);
    expect(firestore.getPaymentsForReconciliation).toHaveBeenCalledTimes(1);
    expect(firestore.getInterestChargesForSeason).toHaveBeenCalledTimes(1);
    expect(firestore.getPendingInterestRunForTeam).not.toHaveBeenCalled();
    expect(getClaimedPayments).not.toHaveBeenCalled();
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
      await waitFor(() => expect(firestore.getPaymentsForReconciliation).toHaveBeenCalledTimes(2));
    } finally {
      now.mockRestore();
    }
  });

  it("drops an in-flight result when the team scope changes", async () => {
    let resolveOld!: (value: typeof season) => void;
    firestore.getActiveSeason.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const { rerender, view, onSeasonChange } = renderHold();
    firestore.getActiveSeason.mockResolvedValue({ id: "season-2", name: "Sæson 27/28" });
    firestore.getUsers.mockResolvedValue([{ id: "member-2", name: "Spiller To" }]);
    rerender(view(true, "team-2"));
    expect(await screen.findByRole("button", { name: /Spiller To/ })).toBeVisible();

    await act(async () => { resolveOld(season); });
    expect(screen.queryByRole("button", { name: /Spiller En/ })).not.toBeInTheDocument();
    expect(onSeasonChange).toHaveBeenCalledTimes(1);
    expect(onSeasonChange).toHaveBeenCalledWith("season-2");
  });
});
