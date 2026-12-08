# Firestore read-efficiency design

## Context

The instrumented browser trace returned roughly 590 documents for one Hold load, excluding startup and notifications. The same Hold queries ran again on Back. Counts describe documents returned by query snapshots. SDK calls may share server work, and these counts alone do not reconcile the Firebase bill. On a throttled Vite run, most of the startup time preceded the first Firestore read. Measure the deployed build separately before making startup latency claims.

## Goals / Non-Goals

- Bound steady-state Hold reads by roster size. For the captured roster of about 30 members, target at most 90 returned documents for a cold Hold load, including the admin variant. Count startup separately.
- Remove repeat history reads caused by navigation and payment updates. Keep authorization, payment selection, balances, receipts, and audit history correct.
- Preserve MobilePay, season policy, approval roles, existing scheduled interest rules, and historical records. A broad storage migration or a guarantee of zero billing is outside this change.

## Decisions

### Phase 1. Remove duplicate client reads

- Deliver the payment query snapshot to `UserProfile` and derive the visible status from that snapshot. Independently subscribe to the member's fines and interest charges while the payment screen is open so their creation, removal, and restoration can update the screen without a full reload. Fetch team settings once per visit or explicit retry. The initial snapshots still cover historical records until Phase 3 narrows their scope. A payment approval must update pending and paid totals without a full history reload.
- Cache the last successful Hold result in memory by signed-in account and team, with the active season identity attached. Deduplicate in-flight reads. Keep content visible on Back and foreground refresh. Invalidate on relevant mutations and season changes, and clear the cache at sign-out or account/team change. Protect against requests completing after a scope change. Use a short freshness window and manual refresh for outside writes. Display stale data and retry state when a refresh fails.
- Reuse the loaded season and balance when opening a member profile. Fetch missing detail concurrently. The payment screen can display records from multiple seasons, while combined payment initiation requires fines from the active season. Keep display and initiation eligibility separate. The member detail screen reached from Hold uses its existing current-season scope.

### Phase 2. Serve common reads from verified summaries

- Keep fines, payments, interest charges, and activity logs as canonical records. Build on `UserSeasonBalance` with one canonical identity per team, season, and member. Use a versioned projection during rollout so legacy clients and duplicate balance records cannot silently overwrite the new result. Record schema version and verification readiness. Route reads by readiness per team and season. See the [writer inventory and audit](balance-writers.md).
- The projection contains outstanding, pending or claimed, and approved amounts, with interest accounted for exactly once. Payment flags represent current effective status after overlapping original and combined payment records are resolved. Preserve current display semantics for disputed and claimed amounts. Store the display name on the team roster and keep it current on profile edits, so rows need no per-user lookup. Keep admin-only counts and pending-run queries off the member list's critical path. The current Hold reader already uses the season pending balance for badges, eliminating its payment history query while the interest summary is still being built.
- Use canonical source events and authoritative transitions to maintain the projection. Assign, cancel, restore, initiate, claim, approve, dispute, refund, credit changes, and both scheduled and manual interest mutations are inventoried before cutover. Use a transaction for each transition and the corresponding projection change. Verify scope, expected state, and idempotency before applying a delta. Rollback or retry must not charge twice. An existing `interestBalance` field cannot be used as evidence that a row is ready because older paths omitted or updated it separately.
- Backfill by replaying or reconciling source records at a known cutoff, with dry-run output by season and member. Resolve duplicate summaries, missing legacy interest months, combined payments, and soft-deleted items. Protect against writes during backfill with a version or checkpoint and reconcile post-cutoff changes. Keep legacy readers until parity and writer coverage have been verified. Inventory direct writes, deployed scheduler revisions, and older clients when proving coverage.

### Phase 3. Bound payment and scheduler reads by open obligations

- Serve payment selection from queryable open items per member, including payable and actionable disputed items as required by the existing behavior. Keep the status of items in pending or claimed payments available for display. Load settled history via paginated queries when requested. Validate the selected items and amounts against fresh authoritative state on the write path before initiating a payment.
- Query the scheduler's previous Copenhagen calendar month and eligible members for the approved run. Use open obligations and their current effective payment state, or an equivalently scoped indexed query. Pending, claimed, and approved payments must continue to block qualifying fines. Recheck eligibility inside the charging transaction and preserve a unique daily charge key, including for deleted charges. Verify Copenhagen date boundaries and compatibility with legacy records before rollout.
- The scheduler implementation queries `fines` by member, season, and `createdAt` in the previous Copenhagen month. Build the new `fines` composite index before deploying the function. The current and legacy payment link queries use the selected fine IDs. Charge, activity, and any existing legacy balance increment are in one transaction.
- The combined payment writer now checks only selected items and linked payments, including older payment links. Its reads and write batch remain separate. Fully atomic stale-selection validation still needs an authoritative writer before the final cutover.

## Risks / Trade-offs

- Summary writes add write work and can drift if any writer is missing. Measure reads and writes per scenario, validate concurrency and rollback, and leave the legacy read path available until verification passes.
- A query that drops paid records too early can resurrect a previously covered item. Test overlapping payment records, partial selections, disputed or refunded payments, historical obligations, and mixed fine and interest payments against existing rules.
- Production parity and billing are separate checks. Record billable reads from Firebase usage, including scheduled or admin work and the Pacific-time quota boundary. Use document counts and read operations for repeatable pre-merge tests.

## Rollout and rollback

Deliver client read reductions first. Backfill and compare the new summaries with the canonical records while the existing read path is still available. Enable the summary path only for verified team-seasons and roll the scheduled function out separately. Restore the legacy reader if parity fails, retain the canonical records and audit trail, then resolve the discrepancy before enabling again. Incorporate the separate legacy interest deletion fix when implementing the balance writer for charge removal. Verify results at 430px or below, and sync version and Danish patch notes when shipping implementation.
