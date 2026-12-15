import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MemberManagement from "./MemberManagement";
import type { Membership, User } from "../../types/domain";

const firestore = vi.hoisted(() => ({
  getMemberships: vi.fn(),
  getUsers: vi.fn(),
  removeMember: vi.fn(),
  setMemberActive: vi.fn(),
}));

const membershipService = vi.hoisted(() => ({
  changeMemberRole: vi.fn(),
}));

vi.mock("../../lib/firestore", () => firestore);
vi.mock("../../services/membershipService", () => membershipService);

const activeMembership: Membership = {
  id: "member-1",
  userId: "member-1",
  teamId: "team-1",
  role: "member",
  joinedAt: "2026-01-01T00:00:00.000Z",
  isActive: true,
};

const pausedMembership: Membership = {
  id: "member-2",
  userId: "member-2",
  teamId: "team-1",
  role: "member",
  joinedAt: "2026-01-02T00:00:00.000Z",
  isActive: false,
  inactiveAt: "2026-12-15T10:00:00.000Z",
};

const removedMembership: Membership = {
  id: "member-3",
  userId: "member-3",
  teamId: "team-1",
  role: "member",
  joinedAt: "2026-01-03T00:00:00.000Z",
  isActive: false,
  removedAt: "2026-12-14T10:00:00.000Z",
};

const users: User[] = [
  { id: "member-1", name: "Anna", email: "anna@example.com", createdAt: "2026-01-01T00:00:00.000Z" },
  { id: "member-2", name: "Bo", email: "bo@example.com", createdAt: "2026-01-02T00:00:00.000Z" },
  { id: "member-3", name: "Carla", email: "carla@example.com", createdAt: "2026-01-03T00:00:00.000Z" },
];

describe("MemberManagement activity toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firestore.getMemberships.mockResolvedValue([
      activeMembership,
      pausedMembership,
      removedMembership,
    ]);
    firestore.getUsers.mockResolvedValue(users);
    firestore.setMemberActive.mockImplementation(async (
      _teamId: string,
      userId: string,
      isActive: boolean,
    ) => ({
      ...(userId === activeMembership.userId ? activeMembership : pausedMembership),
      isActive,
      inactiveAt: isActive ? undefined : "2026-12-15T12:00:00.000Z",
    }));
  });

  it("pauses an active member without removing them", async () => {
    render(<MemberManagement teamId="team-1" actorId="admin-1" />);

    expect(await screen.findByText("Anna")).toBeVisible();
    expect(screen.getByText("Bo")).toBeVisible();
    expect(screen.queryByText("Carla")).not.toBeInTheDocument();
    expect(screen.getByText("Inaktiv")).toBeVisible();

    const annaRow = screen.getByText("Anna").closest("li");
    expect(annaRow).not.toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Gør inaktiv" })[0]);

    await waitFor(() => {
      expect(firestore.setMemberActive).toHaveBeenCalledWith(
        "team-1",
        "member-1",
        false,
        "admin-1",
      );
    });
    expect(await screen.findAllByText("Inaktiv")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Gør aktiv" })).toHaveLength(2);

    fireEvent.click(within(annaRow).getByRole("button", { name: "Gør aktiv" }));
    await waitFor(() => {
      expect(firestore.setMemberActive).toHaveBeenCalledWith(
        "team-1",
        "member-1",
        true,
        "admin-1",
      );
    });
    expect(await screen.findAllByText("Inaktiv")).toHaveLength(1);
    expect(firestore.removeMember).not.toHaveBeenCalled();
  });
});
