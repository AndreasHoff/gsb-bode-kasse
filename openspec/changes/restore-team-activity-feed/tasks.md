# Implementation tasks

## 1. Confirm boundaries

- [x] 1.1 Inventory repository mutation entry points, scripts, existing data shapes and membership bootstrap. Confirm the shared event policy in the design.
- [ ] 1.4 Verify deployed rules, membership documents and current production client versions before cutover.
- [x] 1.2 Define the typed event contract, safe field allowlist, legacy mapping, feed collection, cursor and query indexes.
- [x] 1.3 Add and test Firestore rules for team access, membership integrity and server-only feed writes. Account for all overlapping rules and authorized membership creation.

## 2. Refactor and cover the writers

- [x] 2.1 Stage typed audit and feed events inside the authorized mutation commit. Add operation identities and document how to resume partial bulk writes.
- [x] 2.2 Route single and bulk fine assignment, rule import and direct creation, and proposal decisions through the writer. Verify that proposal approval emits one event for the actual new rule.
- [x] 2.3 Refactor payment registration, claim, review, recovery, refund and reconciliation. Test regular, combined and interest-only payments, a decline followed by another attempt, and competing review actions.
- [x] 2.4 Route manual and scheduled interest writers and interest deletion through the same contract. Test competing writers and existing balance behavior.
- [x] 2.5 Cover remaining in-scope fine, membership, season and credit paths. Preserve their audit records and check the remaining writer paths before disabling direct writes.

## 3. Read and migrate history

- [x] 3.1 Refactor Historik navigation access, page queries, filters and refresh behavior. Add Danish formatters, loading and retry states, and authorized contextual links.
- [x] 3.2 Implement and test the idempotent backfill against seeded records, including mixed timestamp formats, duplicate publication and private metadata.
- [ ] 3.3 Dry-run and reconcile the production backfill through the cutover checkpoint.

## 4. Verify and release

- [x] 4.1 Exercise the OpenSpec scenarios in the emulator using both roles and unrelated audiences. Test failure and retry behavior, tied timestamps, final-page detection and team or filter switching during a request.
- [x] 4.2 Run the affected domain tests and mobile Playwright checks. Capture both roles' Historik at 430px or below.
- [ ] 4.3 Verify the staged rules, indexes, writer coverage and migration counts before enabling the feed. Confirm the prepared version and Danish patch notes accompany the release.
