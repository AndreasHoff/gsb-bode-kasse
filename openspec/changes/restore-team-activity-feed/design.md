# Design and current-state assessment

## Context

[F007](../../../docs/specs/done/F007-activity-log.md) calls for a chronological, paginated history with actor and target names, member and event filters, contextual links, and protection for sensitive records. The assessment below records the behavior before the F035 refactor. The deployed rules and the volume and quality of historical data still need verification before rollout.

| Desired outcome | Current logic | Gap |
| --- | --- | --- |
| Both roles see activity across the team | Historik appears in both roles' menus and loads by team ID, without a season filter. The unused permission helper still returns admin-only access. Firestore allows any signed-in user to read and write the raw log through both the specific rule and the team wildcard. | Align UI and Firestore with active membership. Enforce the same member-visible activity for both roles. [App menus](../../../src/App.tsx#L399), [permission helper](../../../src/lib/permissions.ts#L42), [Firestore rules](../../../firestore.rules#L73) |
| Fine assignments show who was fined | The normal assignment path writes `fine.assigned` for each recipient along with the fine. It also writes `payment.created` for the generated unpaid line, and the feed displays both. | Keep recipient, fine title and amount visible. Keep the unpaid line in the audit history. [Assignment writer](../../../src/lib/firestore/fines.ts#L148), [current renderer](../../../src/features/activity/ActivityLog.tsx#L238) |
| New rules appear | Direct creation and bulk import emit `rule.created`. Proposal approval creates a rule but only logs `rule.proposed_approved`. The renderer expects `rule.proposal_approved`. Proposal submission writes `proposalTitle`, while the renderer reads `title`. Proposal writers store ISO strings directly. | Make the resulting rule creation explicit, with its title and amount, and normalize legacy proposal shapes and timestamps. [Rule writers](../../../src/lib/firestore/fineRules.ts#L22), [proposal approval](../../../src/features/fine-rules/useProposalApproval.ts#L50), [proposal submission](../../../src/features/fine-rules/useProposalSubmit.ts#L70), [renderer](../../../src/features/activity/ActivityLog.tsx#L304) |
| Payments made, approved and declined appear | The app records a pending payment on returning from MobilePay and logs `payment.initiated`. Claim, approval and denial already emit events and have renderer branches. Denial returns the payment to unpaid. The renderer says the actor sent the payment when the app has only registered it. | Give registration, claim, approval and decline distinct labels. Preserve each attempt and avoid presenting registration as proof of transfer. [MobilePay draft settlement](../../../src/features/profile/UserProfile.tsx#L285), [pending payment writer](../../../src/lib/firestore/payments.ts#L243), [payment transitions](../../../src/lib/firestore/payments.ts#L595), [renderer](../../../src/features/activity/ActivityLog.tsx#L260) |
| Interest shows the specific member | Manual approval and the scheduled job write `interest.charged` with the member ID, amount and charge date. The UI has no interest renderer and treats the automatic actor as an unresolved user. Manual and scheduled paths check for the charge before their writes and append with random log IDs. | Render who was charged and identify automatic charges as system activity. Make the existence check and write atomic and share a stable event identity. [Manual writer](../../../src/lib/firestore/interest-runs.ts#L178), [scheduled writer](../../../functions/src/index.ts#L817), [generic fallback](../../../src/features/activity/ActivityLog.tsx#L361) |
| Older and recent activity remains usable | Most writers persist Firestore timestamps. The query reconstructs its page boundary from a converted ISO string, which changes the bound's Firestore value type and can skip timestamp rows. Direct proposal writes also mix strings into the same sort column. The UI loads 20 rows, blocks on a separate global users read, and replaces the list on focus and visibility events. | Fix chronological ordering in storage, preserve cursor type and precision, remove the directory dependency, and handle refresh and pagination without overlap or lost rows. [converter](../../../src/lib/firestore/converters.ts#L545), [loading](../../../src/features/activity/ActivityLog.tsx#L30) |

The action contract has also drifted. The domain type accepts any string and arbitrary metadata, the exported helper has a shorter action union, and writers construct payloads independently. Additional written actions such as `fine.memberRemoved`, `payment.refunded` and `member.removed` fall through to a raw action code. The standalone `createPayment` writes without an audit entry and has no current app caller in the paths inspected. Membership backfill also writes without an entry. Inventory supported writers, migration scripts and maintenance paths before changing the contract. [Domain type](../../../src/types/domain.ts#L135), [payment creation](../../../src/lib/firestore/payments.ts#L95), [membership backfill](../../../src/lib/firestore/members.ts#L102)

## Decisions

1. **Keep the mutation journal and publish a team-visible feed.** Use the existing `activityLog` for detailed audit records and a separate `teams/{teamId}/activityFeed` collection for team-visible events. Firestore returns whole documents, so a client-side redaction layer cannot protect fields in the current raw records. A renderer-only repair would still improve labels and paging, but would leave the permissions and inconsistent writers in place. A feed reconstructed from live state would lose transitions such as a declined payment that later returns to unpaid or is retried.
2. **Use one typed event contract.** Define a discriminated event union and a versioned storage contract shared by web readers and Firebase writers. Store the action, category, entity and affected-member IDs for filtering, safe actor and target display snapshots, a bounded event-specific payload, and a server-assigned Firestore timestamp. Keep business dates such as the interest charge date distinct from the recording time. Use an exhaustive Danish formatter. Snapshot approved display names and rule titles so old rows stay readable after a rename or removal. Use `Systemet` for automatic actions and neutral labels for unresolved legacy names.
3. **Record activity at the mutation boundary.** Keep the audit write in the same commit as the underlying operation. A retryable Firestore trigger projects the committed audit entry into the safe feed under a deterministic ID. Team-visible activity can take a short time to appear after the domain commit. The payment registration, membership bootstrap and manual interest approval commands use authenticated Firebase callables with server-derived actor IDs. Existing admin batches remain authorized by Firestore rules. For browser payment transitions, rules require a new journal entry linked to the exact before and after status, payer and amount. This approach reuses working accounting writers and keeps projection failure from blocking a committed operation.
4. **Give each occurrence a stable identity.** Pending MobilePay drafts retain an attempt ID across reload and transient failure. The server serializes registrations per payer and checks already-covered fine and interest records within the write transaction. Fine assignment saves an operation ID and keys committed fines and audit records by their position so resuming a partial bulk assignment also supports intentional repetitions. Manual and scheduled interest writers share a deterministic charge ID. Repeated publication creates no duplicate event.
5. **Authorize membership and scope publication.** Allow active team members to read the feed and active admins to read the raw journal. The client cannot write feed rows, change journal entries, or grant itself a role. Preserve collection-group discovery, restricted to the signed-in member's own records. A callable handles the default team join while respecting inactive memberships and the team's self-join setting. Existing team administrators can still manage members through the authorized paths.
6. **Reuse the existing Historik screen.** Use `canViewActivityLog` for both roles and read the feed without `getUsers()`. Query by server timestamp and document ID using a raw snapshot cursor or exact Firestore values. Fetch one extra row to establish whether older results exist. Reset cursors on filter or team changes and ignore stale results. Use manual refresh and an on-return freshness check that avoids replacing paginated rows mid-browse. Plan server-side indexes for event-type and affected-member filters, including their combination. Respect existing access checks for contextual links.

## Event coverage

| Events | Publication rule |
| --- | --- |
| `fine.assigned` | One row per assigned recipient, including bulk and credit-adjusted assignments. |
| `rule.created` | One row per new rule from direct creation, import or proposal approval. A proposal decision can be linked to the rule creation or shown as a distinct proposal event. |
| `payment.initiated`, `payment.claimed`, `payment.approved`, `payment.denied` | Show the committed lifecycle step and payer. Include pending recovery and supported legacy review paths. Use «Betaling registreret» for initiation. Label disputes separately. |
| `interest.charged`, `interest.deleted` | Show the affected member, charge amount and date. A run summary is operational activity. |
| Other team events | Render changes to fines, fine rules, proposals, membership, seasons and tournament credits. Include payment disputes, refunds and reconciliation. Use the safe event fields for each action. |
| Operational records | Leave generated unpaid payment lines, balance deltas, interest exemptions and run administration, private reasons, and raw record lists in the audit journal. Surface the resulting team-visible activity where it exists. |

## Risks and rollout

1. Verify deployed rules and canonical active membership documents before changing production permissions. Check the default team signup policy for the target project.
2. Deploy the application callables and prepare the feed indexes. Coordinate the Rules and app cutover because old clients cannot use the new payment writes. Existing MobilePay drafts can be retried after refreshing the app.
3. Dry-run an idempotent backfill that reports eligible, skipped, unmapped and malformed rows per team and event type. Validate legacy dates, normalize action aliases and metadata, and use an explicit allowlist to build the safe payload. Key by the historical event identity or by the matching live audit identity where they overlap. For old approved proposals, recover the rule event only when its referenced rule and recorded creation can be established. Retain recorded historical declines and approvals. Avoid inferring earlier transitions from current payment status. Treat historical actor IDs as recorded legacy attribution because the previous rules allowed client writes.
4. Harden journal and membership rules before enabling the live projector. Enable it before the backfill to cover new writes during migration. Reconcile dry-run and applied counts and verify sample memberships before publishing the web build. Keep the audit journal and committed domain data through rollback.
5. Verify the deployed trigger and indexes with a small operational check before announcing the release. The checked-in emulator scenarios exercise projection, role boundaries, tied timestamps, payment review and interest concurrency.

## Backfill command

Build Firebase Functions and use an authorized Firebase Admin credential with the intended project and team. The command displays counts and defaults to dry run.

```sh
npm run build:functions
node functions/lib/backfill-activity.js PROJECT_ID TEAM_ID
node functions/lib/backfill-activity.js PROJECT_ID TEAM_ID --apply
```

Compare migration counts after re-running the dry run and verify a historical rule approval, payment decline and interest charge before switching the web app. Rows with unsupported actions are skipped. Invalid timestamps and missing entity identities are counted as malformed.

## Review decisions

This proposal treats the current team as the audience and includes previous seasons. It assumes that teammates can see names and amounts for the requested events. It keeps exemption details and technical balance updates in the admin audit journal. These are reviewable product choices before implementation.


## Follow-up event policy

Store the previous and new fine-rule amounts or membership roles on the committed event. Retain the affected members on fine deletions caused by removing a member. For older removals, recover member attribution only when the fine still has the matching deletion timestamp.

Publish proposal withdrawals as team events. Retain proposal edits, MobilePay destination changes, per-batch reset summaries and repaired season totals in the admin audit journal. A reset operation ID links all committed batches. Record only whether the MobilePay destination was configured before and after the change. Keep interest exemptions and notification state private.

Publish a tournament-credit award once with its immediate or saved status. The original accounting records remain in the journal. Applying the backfill removes any previously projected synthetic credit fines identified by the original journal entry.

Create claimed-payment approval and decline notifications in the same commit as the review. Firestore rules bind each notification to that review and restrict reading and dismissal to the active recipient.
