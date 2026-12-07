# Implementation tasks

## 1. Baseline and low-risk client changes

- [ ] 1.1 Record query calls and returned documents for normal/admin Hold, Back, member detail, payment initiation and approval, and the scheduled job. Run a read-count fixture with the reference roster and compare against the recorded browser trace.
- [x] 1.2 Refactor the payment listener to deliver data to the payment screen. Verify that an approval updates the UI without a second history query or reads of unchanged related records.
- [x] 1.3 Reuse Hold's snapshot, season, and balance and deduplicate requests. Verify zero new Hold reads on a fresh Back, single refresh after expiry, retry after failure, and isolation on account and season changes.

## 2. Verified member-season summaries

- [x] 2.0 Remove Hold's payment history query using season pending balances. Verify the badge from balance data and verify the admin count can finish after the roster appears.
- [x] 2.1a Inventory financial writers and add a read-only candidate audit. Verify deterministic member-season totals for overlapping payments, shared fines, credits, deleted charges, and legacy duplicates.

- [ ] 2.1 Define the persisted, versioned projection and readiness contract. Verify operator and client permissions and check the candidate audit against existing records.
- [ ] 2.2 Maintain the projection in authoritative mutations with retries and concurrency handling. Run transaction tests for simultaneous state changes, rollback, mixed payments, refunds, interest deletion, and repeated operations.
- [ ] 2.3 Build a resumable dry-run and backfill with readiness checks. Compare each season's totals to the canonical records before enabling the new read path. Verify that rerunning produces the same result and that concurrent changes are reconciled.
- [ ] 2.4 Switch Hold to the scoped roster and verified summaries. Verify the 90-document budget for the reference fixture, no global queries, authorized badges loaded separately, and a working fallback for unverified seasons.

## 3. Current obligations and scheduler

- [ ] 3.1 Add indexed queries for open payment items and paginated history. Verify matching eligibility across seasons, pending and claimed flows, and stale-selection rejection for individual and combined payments.
- [ ] 3.2 Use scoped obligations in the scheduled interest job and verify effective payment state at write time. Test Copenhagen month boundaries, exclusions, payment coverage, and overlapping runs. Verify zero full team payment-history queries in the job fixture.

## 4. Release and verification

- [ ] 4.1 Run applicable tests and build, the read-count comparison, and mobile browser checks at 430px or below. Record observed reads, any additional writes, and remaining differences from the reference baseline.
- [ ] 4.2 Verify rollout and rollback in an isolated dataset and compare a read-only reconciliation against the live ledger before cutover. Update the version and Danish patch notes for release and prepare the branch for review before merging to main.
- [ ] 4.3 After authorized rollout, compare production reads and writes across the next month boundary and archive the OpenSpec change once delivery is verified.
