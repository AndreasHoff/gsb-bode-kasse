import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import UserProfile from "./UserProfile";
import type { Fine, Payment } from "../../types/domain";

const mocks = vi.hoisted(() => ({
  subscribeToFinesForUserMock: vi.fn(),
  getPaymentsForUserMock: vi.fn(),
  getTeamMock: vi.fn(),
  updateUserProfileMock: vi.fn(),
  createCombinedPaymentMock: vi.fn(),
  subscribeToInterestChargesForUserMock: vi.fn(),
  subscribeToPaymentsForUserMock: vi.fn(),
}));

vi.mock("../../lib/firestore", () => ({
  subscribeToFinesForUser: mocks.subscribeToFinesForUserMock,
  getPaymentsForUser: mocks.getPaymentsForUserMock,
  getTeam: mocks.getTeamMock,
  updateUserProfile: mocks.updateUserProfileMock,
  createCombinedPayment: mocks.createCombinedPaymentMock,
  subscribeToInterestChargesForUser: mocks.subscribeToInterestChargesForUserMock,
  subscribeToPaymentsForUser: mocks.subscribeToPaymentsForUserMock,
}));

vi.mock("../../lib/firestore/payments", () => ({ claimPayment: vi.fn() }));

const draftKey = "gsb:payment-draft:team-1:user-1";
const paymentDraft = { fineIds: ["fine-1", "fine-2"], interestChargeIds: [], amount: 75 };

const fineOne: Fine = {
  id: "fine-1",
  teamId: "team-1",
  seasonId: "season-1",
  title: "For sent",
  amount: 50,
  assignedTo: ["user-1"],
  assignedBy: "admin-1",
  isShared: false,
  createdAt: "2026-08-01T10:00:00.000Z",
};

const fineTwo: Fine = {
  id: "fine-2",
  teamId: "team-1",
  seasonId: "season-1",
  title: "Glemte fjerbolde",
  amount: 25,
  assignedTo: ["user-1"],
  assignedBy: "admin-1",
  isShared: false,
  createdAt: "2026-08-02T10:00:00.000Z",
};

const unpaidPayment: Payment = {
  id: "payment-unpaid",
  fineIds: ["fine-1", "fine-2"],
  userId: "user-1",
  amount: 75,
  status: "unpaid",
};

const pendingPayment: Payment = {
  id: "payment-pending",
  fineIds: ["fine-1", "fine-2"],
  userId: "user-1",
  amount: 75,
  status: "pending",
  initiatedAt: "2026-08-01T11:00:00.000Z",
};

function renderProfile() {
  return render(
    <UserProfile
      userId="user-1"
      teamId="team-1"
      email="user@example.com"
      displayName="Morten"
      onNameChange={vi.fn()}
    />,
  );
}

describe("UserProfile payment flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mocks.subscribeToFinesForUserMock.mockImplementation((_teamId, _userId, onFines) => {
      onFines([fineOne, fineTwo]);
      return vi.fn();
    });
    mocks.subscribeToPaymentsForUserMock.mockImplementation((_teamId, _userId, onPayments) => {
      onPayments([unpaidPayment]);
      return vi.fn();
    });
    mocks.getTeamMock.mockResolvedValue({
      id: "team-1",
      name: "GSB",
      slug: "gsb",
      createdAt: "2026-01-01T00:00:00.000Z",
      mobilePayBoxUrl: "https://qr.mobilepay.dk/box/test",
    });
    mocks.updateUserProfileMock.mockResolvedValue(undefined);
    mocks.createCombinedPaymentMock.mockResolvedValue(pendingPayment);
    mocks.subscribeToInterestChargesForUserMock.mockImplementation((_teamId, _userId, onInterest) => {
      onInterest([]);
      return vi.fn();
    });
    // Spy on location.href setter instead of window.open (navigation changed to same-tab)
    vi.spyOn(window, "open").mockReturnValue(null);
    Object.defineProperty(window, "location", {
      writable: true,
      value: { ...window.location, href: "" },
    });
  });

  it("registers selected fines payment when user returns to app", async () => {
    const user = userEvent.setup();
    const selectedPendingPayment: Payment = {
      ...pendingPayment,
      fineIds: ["fine-1"],
      amount: 50,
    };
    mocks.createCombinedPaymentMock.mockResolvedValue(selectedPendingPayment);

    renderProfile();

    const fineTwoCheckbox = await screen.findByRole("checkbox", {
      name: /Glemte fjerbolde/i,
    });
    await user.click(fineTwoCheckbox);

    const payButton = screen.getByRole("button", {
      name: /Betal valgte bøder via MobilePay/i,
    });
    await user.click(payButton);

    expect(window.location.href).toBe(
      "https://qr.mobilepay.dk/box/test",
    );
    expect(mocks.createCombinedPaymentMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("focus"));

    await waitFor(() => {
      expect(mocks.createCombinedPaymentMock).toHaveBeenCalledWith(
        "team-1",
        ["fine-1"],
        "user-1",
        50,
        "user-1",
        [],
        expect.stringMatching(/^[a-f0-9]{32}$/),
      );
    });

    expect(
      await screen.findByText(
        "Betaling registreret og afventer godkendelse.",
      ),
    ).toBeInTheDocument();
  });

  it("registers all outstanding fines when user taps pay all", async () => {
    const user = userEvent.setup();

    renderProfile();

    const payAllButton = await screen.findByRole("button", {
      name: /Betal alle udestående bøder via MobilePay/i,
    });
    await user.click(payAllButton);
    window.dispatchEvent(new Event("focus"));

    await waitFor(() => {
      expect(mocks.createCombinedPaymentMock).toHaveBeenCalledWith(
        "team-1",
        ["fine-1", "fine-2"],
        "user-1",
        75,
        "user-1",
        [],
        expect.stringMatching(/^[a-f0-9]{32}$/),
      );
    });
  });

  it("recovers a saved MobilePay draft on mount and clears it after registration", async () => {
    window.sessionStorage.setItem(draftKey, JSON.stringify(paymentDraft));
    renderProfile();

    expect(await screen.findByText("Betaling registreret og afventer godkendelse.")).toBeInTheDocument();
    expect(mocks.createCombinedPaymentMock).toHaveBeenCalledTimes(1);
    expect(mocks.createCombinedPaymentMock).toHaveBeenCalledWith(
      "team-1", paymentDraft.fineIds, "user-1", 75, "user-1", [], expect.stringMatching(/^[a-f0-9]{32}$/),
    );
    expect(window.sessionStorage.getItem(draftKey)).toBeNull();
  });

  it("retains a failed draft and reuses the same payment attempt when retried", async () => {
    mocks.createCombinedPaymentMock.mockRejectedValueOnce(new Error("Netværksfejl"));
    window.sessionStorage.setItem(draftKey, JSON.stringify(paymentDraft));
    renderProfile();

    expect(await screen.findByText("Kunne ikke registrere betaling (Netværksfejl).")).toBeInTheDocument();
    const savedDraft = JSON.parse(window.sessionStorage.getItem(draftKey) ?? "null");
    expect(savedDraft).toMatchObject({ ...paymentDraft, attemptId: expect.stringMatching(/^[a-f0-9]{32}$/) });

    window.dispatchEvent(new Event("focus"));
    expect(await screen.findByText("Betaling registreret og afventer godkendelse.")).toBeInTheDocument();
    expect(mocks.createCombinedPaymentMock).toHaveBeenCalledTimes(2);
    expect(mocks.createCombinedPaymentMock.mock.calls[1]).toEqual(mocks.createCombinedPaymentMock.mock.calls[0]);
    expect(window.sessionStorage.getItem(draftKey)).toBeNull();
  });

  function startWithPayments(payments: Payment[]) {
    mocks.subscribeToPaymentsForUserMock.mockImplementation((_teamId, _userId, onPayments) => {
      onPayments(payments);
      return vi.fn();
    });
  }

  function publishPayments(payments: Payment[]) {
    const onPayments = mocks.subscribeToPaymentsForUserMock.mock.calls[0][2] as (items: Payment[]) => void;
    act(() => onPayments(payments));
  }

  it("shows pending amount as temporary paid", async () => {
    startWithPayments([pendingPayment]);

    renderProfile();

    expect(
      await screen.findByText(/Midlertidigt betalt: 75 kr\./i),
    ).toBeInTheDocument();
  });

  it("hides the claim button when an admin approves the payment while the profile is open", async () => {
    startWithPayments([pendingPayment]);
    renderProfile();
    expect(await screen.findByRole("button", { name: "Bekræft at betaling er foretaget" })).toBeInTheDocument();

    publishPayments([{ ...pendingPayment, status: "approved" }]);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
    });
    expect(mocks.getPaymentsForUserMock).not.toHaveBeenCalled();
    expect(mocks.subscribeToPaymentsForUserMock).toHaveBeenCalledTimes(1);
    expect(mocks.subscribeToFinesForUserMock).toHaveBeenCalledTimes(1);
    expect(mocks.subscribeToInterestChargesForUserMock).toHaveBeenCalledTimes(1);
    expect(mocks.getTeamMock).toHaveBeenCalledTimes(1);
  });

  it("hides the claim button for a payment whose fine was deleted", async () => {
    mocks.subscribeToFinesForUserMock.mockImplementation((_teamId, _userId, onFines) => {
      onFines([fineTwo]);
      return vi.fn();
    });
    startWithPayments([{ ...pendingPayment, fineIds: [fineOne.id], amount: 50 }]);

    renderProfile();

    await waitFor(() => {
      expect(mocks.subscribeToPaymentsForUserMock).toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
    });
  });

  it("returns to the payment flow after denial and shows a claim only for a new payment", async () => {
    startWithPayments([pendingPayment]);
    renderProfile();
    expect(await screen.findByRole("button", { name: "Bekræft at betaling er foretaget" })).toBeInTheDocument();

    publishPayments([unpaidPayment]);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Betal alle udestående bøder via MobilePay/i })).toBeEnabled();
    });

    publishPayments([{ ...pendingPayment, id: "new-payment" }]);
    expect(await screen.findByRole("button", { name: "Bekræft at betaling er foretaget" })).toBeInTheDocument();
  });

  it("logs whether a payment is awaiting admin approval when the profile loads and updates", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      startWithPayments([{ ...pendingPayment, status: "claimed" }]);
      renderProfile();
      await waitFor(() => {
        expect(log).toHaveBeenCalledWith("[user-profile] awaiting admin approval:", true);
      });

      publishPayments([{ ...pendingPayment, status: "approved" }]);
      await waitFor(() => {
        expect(log).toHaveBeenCalledWith("[user-profile] awaiting admin approval:", false);
      });
    } finally {
      log.mockRestore();
    }
  });
});
