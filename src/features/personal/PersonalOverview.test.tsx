import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PersonalOverview from "./PersonalOverview";
import type { Fine, Payment } from "../../types/domain";

// Hoist all mocks
const mocks = vi.hoisted(() => ({
  getActiveSeasonMock: vi.fn(),
  getFinesForUserMock: vi.fn(),
  getPaymentsForUserMock: vi.fn(),
  getTeamMock: vi.fn(),
  getUsersMock: vi.fn(),
  createCombinedPaymentMock: vi.fn(),
  getInterestChargesForUserMock: vi.fn(),
  subscribeToPaymentsForUserMock: vi.fn(),
}));

vi.mock("../../lib/firestore", () => ({
  getActiveSeason: mocks.getActiveSeasonMock,
  getFinesForUser: mocks.getFinesForUserMock,
  getPaymentsForUser: mocks.getPaymentsForUserMock,
  getTeam: mocks.getTeamMock,
  getUsers: mocks.getUsersMock,
  createCombinedPayment: mocks.createCombinedPaymentMock,
  getInterestChargesForUser: mocks.getInterestChargesForUserMock,
  subscribeToPaymentsForUser: mocks.subscribeToPaymentsForUserMock,
}));

vi.mock("../../lib/firestore/payments", () => ({ claimPayment: vi.fn() }));

// Suppress MobilePay deep-link navigation in tests
vi.stubGlobal("open", vi.fn());

const activeSeason = {
  id: "season-1",
  teamId: "team-1",
  name: "2026",
  isActive: true,
  startDate: "2026-01-01T00:00:00.000Z",
};

const adminUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const baseFine: Fine = {
  id: "fine-1",
  teamId: "team-1",
  seasonId: "season-1",
  title: "For sent til træning",
  amount: 50,
  assignedTo: ["user-1"],
  assignedBy: "admin-1",
  isShared: false,
  createdAt: "2026-06-01T10:00:00.000Z",
};

const unpaidPayment: Payment = {
  id: "payment-1",
  fineId: "fine-1",
  userId: "user-1",
  amount: 50,
  status: "unpaid",
};

function setupDefaultMocks(withMobilePay = false) {
  mocks.subscribeToPaymentsForUserMock.mockReturnValue(vi.fn());
  mocks.getActiveSeasonMock.mockResolvedValue(activeSeason);
  mocks.getFinesForUserMock.mockResolvedValue([baseFine]);
  mocks.getPaymentsForUserMock.mockResolvedValue([unpaidPayment]);
  mocks.getTeamMock.mockResolvedValue({
    id: "team-1",
    name: "GSB",
    slug: "gsb",
    createdAt: "2026-01-01",
    mobilePayBoxUrl: withMobilePay ? "https://qr.mobilepay.dk/box/test" : null,
  });
  mocks.getUsersMock.mockResolvedValue([adminUser]);
  mocks.getInterestChargesForUserMock.mockResolvedValue([]);
}

describe("PersonalOverview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaultMocks();
  });

  it("refreshes a pending claim when an admin approves the payment", async () => {
    const pending = { ...unpaidPayment, status: "pending" as const };
    mocks.getPaymentsForUserMock.mockResolvedValue([pending]);
    render(<PersonalOverview teamId="team-1" userId="user-1" />);
    expect(await screen.findByRole("button", { name: "Bekræft at betaling er foretaget" })).toBeInTheDocument();

    const onPaymentChange = mocks.subscribeToPaymentsForUserMock.mock.calls[0][2] as () => void;
    act(() => onPaymentChange()); // Initial snapshot
    mocks.getPaymentsForUserMock.mockResolvedValue([{ ...pending, status: "approved" }]);
    act(() => onPaymentChange());

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Betalte bøder" })).toBeInTheDocument();
    });
  });

  it("renders the page title and stat cards", async () => {
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("Min profil")).toBeInTheDocument();
    expect(screen.getByText("Bøder i alt")).toBeInTheDocument();
    expect(screen.getByText("Skylder")).toBeInTheDocument();
    expect(screen.getByText("Betalt")).toBeInTheDocument();
  });

  it("displays unpaid fines with a Betal bøde button when MobilePay is configured", async () => {
    setupDefaultMocks(true);
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("For sent til træning")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Betal bøde" })).toBeInTheDocument();
  });

  it("does not show Betal button when MobilePay is not configured", async () => {
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("For sent til træning")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Betal/ })).not.toBeInTheDocument();
    expect(screen.getByText("MobilePay er ikke konfigureret for dette hold.")).toBeInTheDocument();
  });

  it("shows the correct unpaid total", async () => {
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    // Wait for loading to finish, then check the "Skylder" stat card
    await waitFor(() => {
      const statValues = screen.getAllByText("50 kr.");
      // At least the stat card should show 50 kr.
      expect(statValues.length).toBeGreaterThanOrEqual(1);
    });

    // The "Skylder" label should always be paired with the owed amount
    expect(screen.getByText("Skylder")).toBeInTheDocument();
  });

  it("registers the payment before opening MobilePay and offers the member a claim", async () => {
    setupDefaultMocks(true);
    const user = userEvent.setup();
    const pendingPayment = { ...unpaidPayment, status: "pending" as const };
    let finishRegistration!: (payment: Payment) => void;
    mocks.createCombinedPaymentMock.mockReturnValue(new Promise<Payment>((resolve) => {
      finishRegistration = resolve;
    }));
    mocks.getPaymentsForUserMock.mockResolvedValueOnce([unpaidPayment]).mockResolvedValue([pendingPayment]);
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    await user.click(await screen.findByRole("button", { name: "Betal bøde" }));
    expect(screen.getByText("I alt: 50 kr.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Åbn MobilePay" }));
    expect(mocks.createCombinedPaymentMock).toHaveBeenCalledWith("team-1", ["fine-1"], "user-1", 50, "user-1", []);
    expect(window.open).not.toHaveBeenCalled();

    await act(async () => finishRegistration(pendingPayment));
    expect(window.open).toHaveBeenCalledWith("https://qr.mobilepay.dk/box/test", "_blank", "noopener,noreferrer");
    expect(await screen.findByRole("button", { name: "Bekræft at betaling er foretaget" })).toBeInTheDocument();
  });

  it("shows a claimed fine as awaiting admin approval", async () => {
    mocks.getPaymentsForUserMock.mockResolvedValue([{ ...unpaidPayment, status: "claimed" }]);
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByRole("region", { name: "Afventer godkendelse" })).toHaveTextContent("For sent til træning");
    expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Betal bøde" })).not.toBeInTheDocument();
  });

  it("renders approved fines in the 'Vis betalte bøder' collapsible section", async () => {
    const approvedPayment: Payment = {
      ...unpaidPayment,
      fineIds: ["fine-1"],
      status: "approved",
      approvedAt: "2026-06-02T09:00:00.000Z",
      approvedBy: "admin-1",
    };
    mocks.getPaymentsForUserMock.mockResolvedValue([approvedPayment]);

    const user = userEvent.setup();
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    // Toggle the collapsible
    const toggle = await screen.findByRole("button", { name: /Vis betalte bøder/i });
    await user.click(toggle);

    expect(screen.getByText("For sent til træning")).toBeInTheDocument();
    expect(screen.getByText("✅ Betalt")).toBeInTheDocument();
  });

  it("shows an empty state when the user has no fines", async () => {
    mocks.getFinesForUserMock.mockResolvedValue([]);
    mocks.getPaymentsForUserMock.mockResolvedValue([]);

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("Du har ingen bøder i aktiv sæson.")).toBeInTheDocument();
  });

  it("shows an empty state when there is no active season", async () => {
    mocks.getActiveSeasonMock.mockResolvedValue(null);
    mocks.getFinesForUserMock.mockResolvedValue([]);
    mocks.getPaymentsForUserMock.mockResolvedValue([]);

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("Du har ingen bøder i aktiv sæson.")).toBeInTheDocument();
  });

  it("renders in viewer mode with the member's name as the title", async () => {
    setupDefaultMocks(true);
    render(
      <PersonalOverview teamId="team-1" userId="user-1" viewerName="Morten" />,
    );

    expect(await screen.findByText("Morten")).toBeInTheDocument();

    // In viewer mode there should be no pay button
    expect(screen.queryByRole("button", { name: /Betal/ })).not.toBeInTheDocument();
  });

  it("does not register or open MobilePay when the member cancels before paying", async () => {
    setupDefaultMocks(true);
    const user = userEvent.setup();
    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    await user.click(await screen.findByRole("button", { name: "Betal bøde" }));
    await user.click(screen.getByRole("button", { name: "Annuller" }));

    expect(screen.queryByRole("button", { name: "Åbn MobilePay" })).not.toBeInTheDocument();
    expect(mocks.createCombinedPaymentMock).not.toHaveBeenCalled();
    expect(window.open).not.toHaveBeenCalled();
  });
});
