# Reduce Firestore reads for fines and payments

## Why

Payment activity peaks around the last and first days of the month. Opening Hold in a browser trace returned about 590 documents, including 384 payments and 112 interest charges. Returning from a member profile repeated the queries. The payment screen and the interest job also read history during routine operations. Read volume should grow with the number of members and open obligations.

## What Changes

- Use the existing payment listener's results in the payment screen. Reuse team settings and refresh only the records affected by a payment change.
- Serve Hold from a team roster and verified member-season balances. Keep the last successful snapshot visible during refresh and reuse it when opening or leaving a profile.
- Read open obligations for routine payment and eligibility checks. Load detailed history when requested. Preserve the existing coverage of amounts due across seasons.
- Measure document results and requests along the same paths before and after each phase. Compare daily usage across a month boundary when available.

## Capabilities

### New Capabilities

- `financial-read-efficiency` defines how financial screens and interest jobs retrieve current state, preserve correctness, and meet read-count targets.

### Modified Capabilities

- None in the OpenSpec registry. Existing product behavior is documented in F024, F029, F032, and F033.

## Impact

React startup, Hold, member profile, member payment screen, Firestore queries and balance write paths, and the scheduled Firebase interest function. Later implementation may need indexes, rules for summary writes, and a one-time backfill. The MobilePay flow, charging and approval policies, activity history, and retained financial records remain in scope as compatibility requirements. This proposal is planning only.
