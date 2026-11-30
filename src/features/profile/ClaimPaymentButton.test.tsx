import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Payment } from "../../types/domain";
import ClaimPaymentButton from "./ClaimPaymentButton";

const claimPaymentMock = vi.hoisted(() => vi.fn());
vi.mock("../../lib/firestore/payments", () => ({ claimPayment: claimPaymentMock }));

const pending: Payment = {
  id: "payment-1", userId: "member-1", fineIds: ["fine-1"], amount: 30, status: "pending",
};

describe("ClaimPaymentButton", () => {
  it("removes the claim action immediately after a successful claim", async () => {
    claimPaymentMock.mockResolvedValue({ ...pending, status: "claimed" });
    const onClaimed = vi.fn();
    const user = userEvent.setup();
    render(<ClaimPaymentButton teamId="team-1" payment={pending} userId="member-1" onClaimed={onClaimed} />);
    await user.click(screen.getByRole("button", { name: "Bekræft at betaling er foretaget" }));
    await waitFor(() => expect(onClaimed).toHaveBeenCalledOnce());
    expect(screen.queryByRole("button", { name: "Bekræft at betaling er foretaget" })).not.toBeInTheDocument();
    expect(screen.getByText(/venter på godkendelse/i)).toBeInTheDocument();
  });
});
