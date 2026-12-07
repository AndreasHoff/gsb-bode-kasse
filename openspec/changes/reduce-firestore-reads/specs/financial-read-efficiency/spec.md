# Financial read efficiency

## ADDED Requirements

### Requirement: Reuse financial reads during navigation
The app SHALL reuse the last successful Hold snapshot within the same signed-in account, team, and season, and SHALL keep it visible during background refresh.

#### Scenario: Return from a member profile
- **WHEN** a signed-in member returns to Hold within the freshness window and no relevant data has changed
- **THEN** the roster and balances appear immediately with no new Hold reads

#### Scenario: Refresh fails
- **WHEN** Firestore fails during refresh of a previously loaded Hold view
- **THEN** the last successful data remains visible with a stale indication and retry action

#### Scenario: Account, team, or season changes
- **WHEN** the current account, team, or active season changes
- **THEN** the previous snapshot and any in-flight results from that scope are excluded from the new view

### Requirement: Bound Hold reads by team and season
For a verified team-season, Hold SHALL use roster and current summary data. Admin-only queries SHALL run only for authorized users and independently of the member list.

#### Scenario: Load the reference team
- **WHEN** a member or admin opens Hold cold for the captured roster of about 30 members
- **THEN** the Hold queries return at most 90 documents and do not fetch global users, payment history, or interest history

#### Scenario: Summary has not passed verification
- **WHEN** a team-season has missing or unverified summary data
- **THEN** Hold uses the legacy read path and does not display partial summary totals

### Requirement: Update payment displays from current data
The payment screen SHALL use the payment snapshot to update status without repeating full-history reads. It SHALL preserve the existing payment eligibility and coverage of outstanding items.

#### Scenario: Admin approves a payment while the view is open
- **WHEN** a member's payment listener receives an approval
- **THEN** visible amounts and statuses update without refetching unchanged fines, interest charges, team settings, or payment history

#### Scenario: Member opens Pay or History
- **WHEN** the member opens Pay or History with records from more than one season
- **THEN** the app preserves the existing display scope and active-season fine rule for payment initiation, and loads settled detail only when requested

#### Scenario: Selected obligations change concurrently
- **WHEN** an item is paid, removed, or becomes ineligible before initiation commits
- **THEN** the authoritative write path rejects the stale selection without creating a duplicate or partial payment

### Requirement: Preserve verified balances under mutation
Summary values SHALL reconcile with canonical financial records. Mutations SHALL update verified summary values atomically, and retries SHALL not double-apply their effects.

#### Scenario: Combined payment covers a fine and interest
- **WHEN** a combined payment changes state while an original unpaid record still exists
- **THEN** both covered items contribute once to their effective balance and status

#### Scenario: Interest removal is retried
- **WHEN** an admin removes an unpaid legacy interest charge and retries the same action
- **THEN** the charge is removed from the balance once and one removal entry is recorded

### Requirement: Scope scheduled interest reads to eligible obligations
The scheduler SHALL evaluate the approved run using the previous calendar month in Copenhagen and current payment state, with no full team payment history read on the verified path.

#### Scenario: Run across a Copenhagen month boundary
- **WHEN** the daily scheduler processes an approved run near the first day of a month
- **THEN** only eligible previous-month obligations are evaluated and pending, claimed, or approved coverage prevents new interest

#### Scenario: The run is retried or another worker runs concurrently
- **WHEN** the same obligation is evaluated again for the same member, run month, and charge day
- **THEN** at most one charge exists for that member, month, and day
