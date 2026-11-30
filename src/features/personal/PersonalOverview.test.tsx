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

// Suppress MobilePay deep-link navigation in tests
vi.stubGlobal("location", { assign: vi.fn() });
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

  it("calls createCombinedPayment when user confirms payment after opening MobilePay", async () => {
    setupDefaultMocks(true);
    const user = userEvent.setup();

    const pendingPayment: Payment = { 
      ...unpaidPayment, 
      fineIds: ["fine-1"],
      status: "pending", 
      initiatedAt: "2026-06-01T11:00:00.000Z" 
    };
    mocks.createCombinedPaymentMock.mockResolvedValue(pendingPayment);

    // After the payment creation, component reloads and shows pending payment
    mocks.getPaymentsForUserMock
      .mockResolvedValueOnce([unpaidPayment])   // initial load
      .mockResolvedValue([pendingPayment]);       // reload after payment created

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    const payButton = await screen.findByRole("button", { name: "Betal bøde" });
    await user.click(payButton);

    // Should show pre-payment dialog
    expect(await screen.findByText("Du er ved at betale:")).toBeInTheDocument();
    expect(screen.getAllByText("For sent til træning").length).toBeGreaterThan(0);
    expect(screen.getByText("I alt: 50 kr.")).toBeInTheDocument();

    // Click "Åbn MobilePay"
    const openMobilePayButton = screen.getByRole("button", { name: "Åbn MobilePay" });
    await user.click(openMobilePayButton);

    // Should show post-payment confirmation dialog
    expect(await screen.findByText("Har du gennemført betalingen?")).toBeInTheDocument();

    // Click "Ja" to confirm
    const yesButton = screen.getByRole("button", { name: "Ja" });
    await user.click(yesButton);

    await waitFor(() => {
      expect(mocks.createCombinedPaymentMock).toHaveBeenCalledWith(
        "team-1", 
        ["fine-1"], 
        "user-1", 
        50, 
        "user-1",
        []
      );
    });

    // The fine should now be in the "Afventer godkendelse" section
    await waitFor(() => {
      expect(screen.getByText("Afventer godkendelse")).toBeInTheDocument();
    });
  });

  it("renders pending fines in the 'Afventer godkendelse' section", async () => {
    const pendingPayment: Payment = { 
      ...unpaidPayment, 
      fineIds: ["fine-1"],
      status: "pending", 
      initiatedAt: "2026-06-01T11:00:00.000Z" 
    };
    mocks.getPaymentsForUserMock.mockResolvedValue([pendingPayment]);

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    expect(await screen.findByText("Afventer godkendelse")).toBeInTheDocument();
    expect(screen.getByText("For sent til træning")).toBeInTheDocument();

    // There should be no "Betal" button for pending fines
    expect(screen.queryByRole("button", { name: /Betal/ })).not.toBeInTheDocument();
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

  it("recovers post-payment dialog from sessionStorage when user returns from MobilePay", async () => {
    setupDefaultMocks(true);

    // Simulate the case where payment data was stored before opening MobilePay
    const paymentDraft = {
      fineIds: ["fine-1"],
      interestChargeIds: [],
      amount: 50,
      titles: ["For sent til træning"],
    };
    window.sessionStorage.setItem(
      "gsb:pending-payment:team-1:user-1",
      JSON.stringify(paymentDraft),
    );

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    // The post-payment confirmation dialog should be shown automatically
    expect(await screen.findByText("Har du gennemført betalingen?")).toBeInTheDocument();

    // Dialog should have the correct fine title
    expect(screen.getByText("For sent til træning")).toBeInTheDocument();

    // sessionStorage should still have the data at this point
    const stored = window.sessionStorage.getItem("gsb:pending-payment:team-1:user-1");
    expect(stored).toBe(JSON.stringify(paymentDraft));

    // Cleanup
    window.sessionStorage.removeItem("gsb:pending-payment:team-1:user-1");
  });

  it("clears sessionStorage after payment is confirmed", async () => {
    setupDefaultMocks(true);
    const user = userEvent.setup();

    const pendingPayment: Payment = { 
      ...unpaidPayment, 
      fineIds: ["fine-1"],
      status: "pending", 
      initiatedAt: "2026-06-01T11:00:00.000Z" 
    };
    mocks.createCombinedPaymentMock.mockResolvedValue(pendingPayment);
    mocks.getPaymentsForUserMock
      .mockResolvedValueOnce([unpaidPayment])
      .mockResolvedValue([pendingPayment]);

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    const payButton = await screen.findByRole("button", { name: "Betal bøde" });
    await user.click(payButton);

    const openMobilePayButton = screen.getByRole("button", { name: "Åbn MobilePay" });
    await user.click(openMobilePayButton);

    // At this point, sessionStorage should have the payment data
    expect(window.sessionStorage.getItem("gsb:pending-payment:team-1:user-1")).toBeTruthy();

    const yesButton = screen.getByRole("button", { name: "Ja" });
    await user.click(yesButton);

    // After confirming, sessionStorage should be cleared
    await waitFor(() => {
      expect(window.sessionStorage.getItem("gsb:pending-payment:team-1:user-1")).toBeNull();
    });
  });

  it("clears sessionStorage when user cancels post-payment dialog", async () => {
    setupDefaultMocks(true);
    const user = userEvent.setup();

    render(<PersonalOverview teamId="team-1" userId="user-1" />);

    const payButton = await screen.findByRole("button", { name: "Betal bøde" });
    await user.click(payButton);

    const openMobilePayButton = screen.getByRole("button", { name: "Åbn MobilePay" });
    await user.click(openMobilePayButton);

    // At this point, sessionStorage should have the payment data
    expect(window.sessionStorage.getItem("gsb:pending-payment:team-1:user-1")).toBeTruthy();

    const noButton = screen.getByRole("button", { name: "Nej" });
    await user.click(noButton);

    // After canceling, sessionStorage should be cleared
    expect(window.sessionStorage.getItem("gsb:pending-payment:team-1:user-1")).toBeNull();
  });
});

