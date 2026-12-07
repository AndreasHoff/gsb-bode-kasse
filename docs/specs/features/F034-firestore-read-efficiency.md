# F034 - Firestore read efficiency

## Problem

Members wait while Hold reloads and payment activity causes repeat Firestore reads, especially around the month boundary. History grows each season and increases the work needed for routine visits.

## Goal

Make Hold, payment, and interest checks retrieve the current data they need while preserving balances, approval rules, and financial history.

## Actors

- Member viewing Hold or paying fines and interest.
- Admin reviewing balances and approving payments.
- Scheduled Firebase function processing an approved interest run.

## Preconditions

- The user is signed in and has an active membership.
- Hold has an active season. Summary reads require a verified summary for that season.
- Scheduled charging requires an approved interest run.

## Flow

1. The member opens Hold. The app loads the roster and verified balances for the active season.
2. The member opens a profile. The app reuses the loaded balance and fetches missing details.
3. The member returns to Hold. The app restores the roster and refreshes it when stale or invalidated.
4. The member opens the payment screen. The app retrieves open items and updates payment status from the listener.
5. The scheduler evaluates open obligations for the approved run and charges eligible members once for the day.

## Edge Cases

- A missing or unverified summary uses the legacy read path.
- A failed refresh keeps previous data visible and provides a retry action.
- A scope change discards stale results and prevents another account's data from being displayed.
- Concurrent payments, removals, and repeated scheduler runs preserve balances and avoid duplicate charges.

## Acceptance Criteria

- Return to a fresh Hold snapshot without new Hold reads.
- Keep a cold Hold load at or below 90 returned documents for the reference roster of about 30 members after the summary cutover.
- Reflect payment approval without refetching unchanged records.
- Preserve eligibility, totals, and audit history for legacy and current financial records.
- Run verified interest checks without loading the team's complete payment history.

The [OpenSpec requirements](../../../openspec/changes/reduce-firestore-reads/specs/financial-read-efficiency/spec.md), [design](../../../openspec/changes/reduce-firestore-reads/design.md), and [tasks](../../../openspec/changes/reduce-firestore-reads/tasks.md) define the implementation and verification details.
