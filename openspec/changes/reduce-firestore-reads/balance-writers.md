# Member-season balance writer inventory

The proposed summary key is `teams/{teamId}/seasons/{seasonId}/memberBalancesV1/{userId}`. Each version-1 candidate has separate fine and interest buckets for outstanding, pending or claimed, and approved amounts. The source of a carried tournament credit is tracked separately. The audit reports ambiguous or missing legacy rows and never derives current credit from summed duplicate balances.

| Writer | Records affected | Before enabling the summary |
| --- | --- | --- |
| `fines.ts` assignment, cancellation, restore, member removal, and bulk operations | Fines, original payments, balance and activity records | Capture every affected member, support old shared fines by member and item, and include signed or credit-adjusted fine amounts. Verify partial progress and retries in bulk batches. |
| `payments.ts` create, initiate, combine, claim, approve, deny, dispute, reconcile, and refund | Original and combined payments, fine and interest coverage, balance deltas | Resolve effective coverage for each member and item before updating summary buckets. Check the existing payment state and references within the authoritative transaction. Resolve stale or duplicated claims without double counting. |
| `credits.ts`, `fines.ts`, and `seasons.ts` | Carried, applied, immediately awarded, and expired credit | Verify the existing credit lifecycle including the separate expiry write on season close. Preserve already adjusted fine amounts and record expiry once. |
| `interest-runs.ts`, `interest-charges.ts`, and the scheduled Firebase function | Run approvals, interest creation and removal, balance deltas | Fold creation and removal into the same transaction as the summary effect. Verify retries, old charges without month, deleted charges, and the separately maintained legacy interest balance. Review deployed function revisions before enabling the summary. |
| Profile, team membership, and season updates | Roster names and membership, role, active season | Maintain roster display names on profile changes and exclude accounts outside the team's intended roster. Keep summary availability scoped to each season. |
| `users.ts` reset and wipe helpers, `members.ts` member removal and backfill, season reconciliation commands, and root interest repair scripts | Bulk changes that can bypass the normal UI | Route financial writes through the same transition or invalidate the verified state and reconcile before re-enabling it. Match scripts to the deployed operational workflow before rerunning any of them. |

## Read-only audit

The audit command reads a consistent Firestore snapshot using Application Default Credentials with read access to the named project. It prints row candidates, legacy document IDs, and differences. It performs no updates and reports no readiness flag. Scope a run to one team and season. The report includes the number of source documents read. Legacy payments lack a season field, so this operator command reads the team's payments once and assigns coverage by member and item. It does not belong in the app loading path.

```sh
npx tsx src/scripts/audit-member-season-balances.ts <project-id> <team-id> <season-id>
```

Compare the audit with approval and refund history before accepting differences. Stored balances can have unpaid interest omitted, pending interest included in mixed payments, or multiple balance documents for the same member. The raw comparison intentionally does not adjust legacy numbers to force parity. Missing, duplicate, or invalid legacy rows return `null` for the credit and balance comparison and requires review. Run fixtures cover original and combined payments, shared fines, disputed items, signed credits, deleted interest, and duplicate legacy rows.

## Hold read check

On 8 December 2026, the 390px browser trace returned 210 documents for the Hold roster and balances, excluding startup and the separate admin count. That included 117 interest charges. The earlier capture returned 589 documents in the same scope, of which 384 were payments. Back returned zero new Hold query results. These are counts of documents returned by the browser's queries. The Firebase usage dashboard is the source for billed reads.

## Cutover checks

- Restrict projection and readiness writes to the trusted financial writer and backfill operator. Firestore rules combine overlapping allows, so the existing recursive authenticated write rule must not cover the new documents. Verify authorized reads and denied direct client writes before enabling any summary.
- Check current clients and operational writers, including old browser tabs. Keep the existing read path active until every writer either maintains the summary or invalidates it.
- Preserve the payment rules while making them consistent. The existing member UI can list older items, but combined payment initiation requires fines from the active season. Loading and paying are separate eligibility checks and need separate fixtures.
