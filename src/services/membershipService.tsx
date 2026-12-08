import type { Membership, Role } from "../types/domain";
import { upsertMembership } from "../lib/firestore";

export async function changeMemberRole(
  membership: Membership,
  newRole: Role,
  actorId: string,
  teamId: string,
): Promise<Membership> {
  const updatedMembership: Membership = {
    ...membership,
    role: newRole,
  };

  return upsertMembership(
    updatedMembership,
    actorId,
    "member.roleChanged",
    teamId,
  );
}