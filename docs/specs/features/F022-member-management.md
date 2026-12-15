# F022 - Member Management

## Problem
Admins have no way to manage the member roster in the app — they cannot change a member's role or remove members who have left the club. Members accumulate without a way to clean up, and there is no way to promote a member to admin from within the app.

## Goal
Give admins a member roster UI where they can promote/demote members and remove leavers, cascading their fine debt.

## Actors
- Admin (and Super-admin)

## Preconditions
- User is authenticated with admin role in the team.

## Flow

**Viewing roster:**
1. Admin navigates to Indstillinger → Medlemmer.
2. System loads all active and temporarily inactive memberships for the team and their corresponding user profiles.
3. System renders a list showing each member's name, role and status badges, and action buttons.
4. System omits destructively removed memberships from the roster.

**Changing a role:**
1. Admin taps "Gør til admin" or "Gør til medlem" next to a member.
2. System updates the membership role in Firestore and writes a `member.roleChanged` ActivityLog entry.
3. List refreshes to show the updated role.

**Pausing a member:**
1. Admin taps "Gør inaktiv" next to an active member.
2. System sets `isActive` to `false`, records when the pause started, and writes a `member.deactivated` ActivityLog entry.
3. Member remains in the member-management list with an inactive badge, but cannot receive new fines or interest while inactive.
4. Existing fines, interest charges, payments, and history remain unchanged.
5. Admin taps "Gør aktiv" to reactivate the member and write a `member.reactivated` ActivityLog entry.

**Removing a member:**
1. Admin taps "Fjern" next to a member.
2. System shows an inline confirmation: "Er du sikker? Alle [name]s bøder slettes også."
3. Admin confirms.
4. System deactivates the membership (`isActive: false`) and soft-deletes all fines assigned to that user, writing a `member.removed` ActivityLog entry and individual `fine.deleted` entries.
5. Member disappears from the roster.

## Edge Cases
- Admin attempting to deactivate themselves → blocked with message "Du kan ikke gøre dig selv inaktiv."
- Admin attempting to remove themselves → blocked with message "Du kan ikke fjerne dig selv."
- Admin attempting to demote the last admin → blocked with message "Holdet skal have mindst én admin."
- Network failure during role change, activation, deactivation, or removal → error message shown, state unchanged.
- Removed members are not shown as reactivatable; only temporarily inactive members can be made active again.
- Member has no fines → removal still deactivates membership successfully.
- Non-admin accessing the section → tab not visible in nav.

## Acceptance Criteria
- All active members shown with name and role badge.
- Admin can promote a member to admin role.
- Admin can demote an admin to member role (unless they are the last admin).
- Demotion of the last admin is blocked with an error message.
- Admin cannot remove themselves (blocked with error message).
- Admin can mark an active member inactive without deleting fines, interest, payments, or balances.
- Inactive members remain visible in member management with a "Gør aktiv" action.
- Inactive members do not appear as fine recipients and cannot accrue new interest.
- Reactivating a paused member restores eligibility without duplicating membership history.
- `member.deactivated` and `member.reactivated` ActivityLog entries are written for reversible status changes.
- Admin cannot deactivate themselves.
- Removing a member deactivates their membership (`isActive: false`) and marks it as removed in Firestore.
- Removed members are not offered the reversible "Gør aktiv" action.
- All fines assigned to the removed member are soft-deleted (`deletedAt` set).
- `member.removed` ActivityLog entry is written when a member is removed.
- Action buttons are disabled while a request is in flight.
- Removed member no longer appears in the roster after removal.
