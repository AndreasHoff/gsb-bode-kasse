# F035 - Shared Team Activity Feed

**Status** Implemented locally, pending production rollout

The [OpenSpec change](../../../openspec/changes/restore-team-activity-feed/proposal.md) is the implementation proposal for the activity log originally specified in [F007](../done/F007-activity-log.md). See the [behavior scenarios](../../../openspec/changes/restore-team-activity-feed/specs/team-activity-feed/spec.md) and [technical assessment](../../../openspec/changes/restore-team-activity-feed/design.md).

## Problem

Members and admins use Historik to understand what happened in their team. Entries can be missing from the timeline or lack the context needed to identify the person, rule, payment status or interest charge.

## Goal

Give both roles a reliable, readable history of team activity across seasons.

## Actors

- Active member or admin of the selected team
- Scheduled interest job

## Preconditions

- The viewer has an active membership in the selected team.
- An activity event reflects a committed action.

## Flow

1. A member, admin or scheduled job completes a team action.
2. The system records the activity alongside the action.
3. A team member opens Historik.
4. The system shows the latest 50 matching events, newest first, with Danish labels and the relevant details.
5. The viewer can filter by event type or member, refresh, load older entries or open accessible context.

## Edge Cases

- A MobilePay return may register a payment that still needs verification.
- Failed mutations publish no feed entries. Retried requests preserve one entry per committed occurrence.
- Events can have equal timestamps or refer to people and records that have since been removed.
- History can be empty, fail to load or contain legacy records with limited detail.
- Inactive members and users outside the team cannot read its history.

## Acceptance Criteria

- Show the same team-visible fine assignments, new rules, payment registration, claims, approvals and declines, and individual interest charges to active members and admins.
- Identify the recipient or payer and amount where relevant and distinguish registered payments from approved payments.
- Show a newly created rule when it comes from an approved proposal.
- Load older matching events once in stable chronological order and preserve recoverable legacy events at their original dates.
- Keep audit-only details and operational records out of the team feed.

## Follow-up refinements

- Explain rule amount and member role changes using recorded previous and new values.
- Show proposal withdrawals and list affected players on fine deletions caused by member removal.
- Show one tournament-credit entry and explain whether the credit was applied immediately or saved.
- Record proposal edits, payment destination changes, bulk resets and balance repairs in the admin audit journal. Keep notification activity and interest exemption details out of Historik.
- Save the payment review and its private recipient notification in the same commit.
