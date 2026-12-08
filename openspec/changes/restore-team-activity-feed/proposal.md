# Restore the team activity feed

## Why

Members and admins can open Historik, but they cannot reliably tell who received a fine or interest, which rule was added, or where a payment stands. Existing activity writes cover much of that history, so restoring the feed starts with correcting how those records are produced and read.

## What Changes

- Give active admins and members of the same team a shared, read-only timeline across seasons.
- Show fine assignments, newly created fine rules, payment registration, claims, approvals and declines, and individual interest charges with Danish labels and the relevant person, title, amount or date.
- Show other meaningful team actions already captured by the app. Keep bookkeeping entries, private notes and operational details in the existing audit history.
- Make the distinction between a registered MobilePay payment, a member claim and an admin approval visible in the timeline.
- Add reliable paging, refresh, event-type and member filtering, and contextual links where the viewer has access.
- Recover usable older events from the existing log and retain their original dates.
- **BREAKING** for clients that read or write raw Firestore activity records directly. Historik will read a team-visible collection, and the participating mutations will publish through authorized write paths.

## Capabilities

### New Capabilities

- `team-activity-feed` covers the shared timeline and its event, access and history guarantees. This is the first OpenSpec capability for the feature described in [F007](../../../docs/specs/done/F007-activity-log.md).

### Modified Capabilities

None.

## Impact

Historik UI and data loading, shared activity types, fine and fine-rule writers, payment transitions, interest jobs, related team-event writers, Firestore access and indexes, and a one-time history migration. See [F035](../../../docs/specs/features/F035-team-activity-feed.md) for the repository feature entry and [design.md](design.md) for the code-level assessment.
