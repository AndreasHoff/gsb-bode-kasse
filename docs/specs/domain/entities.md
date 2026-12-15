# Domain Entities

This document defines the core domain entities of the GSB Bødekasse platform.

---

## User

Represents a registered user of the platform.

| Field                  | Type     | Description                                |
|------------------------|----------|--------------------------------------------|
| id                     | string   | Unique identifier                          |
| name                   | string   | Display name                               |
| email                  | string   | Authentication email                       |
| avatarUrl              | string?  | Optional profile image                     |
| createdAt              | datetime | Account creation timestamp                 |
| outstandingFineBalance | number?  | **Deprecated** - migrating to per-season tracking |
| totalPaidAmount        | number?  | **Deprecated** - migrating to per-season tracking |

**Business Rules:**
- Email must be unique across the system
- A user can be a member of multiple teams
- User permissions are determined by their role within each team (member or admin)
- Deleting a user does not delete historical records (soft delete)
- Balance fields are deprecated in favor of UserSeasonBalance entity (F024)

---

## Team

Represents a sports club or group using the bødekasse platform.

| Field        | Type     | Description                                |
|--------------|----------|--------------------------------------------|
| id           | string   | Unique identifier                          |
| name         | string   | Team display name                          |
| slug         | string   | URL-friendly identifier                    |
| logoUrl      | string?  | Optional team logo                         |
| createdAt    | datetime | Creation timestamp                         |

**Business Rules:**
- Slug must be unique
- A team must have at least one Admin

---

## Membership

Join entity between User and Team.

| Field        | Type     | Description                                |
|--------------|----------|--------------------------------------------|
| id           | string   | Unique identifier (same as userId)         |
| userId       | string   | Reference to User                          |
| teamId       | string   | Reference to Team (derived from path)      |
| role         | Role     | User's role within the team                |
| joinedAt     | datetime | When the user joined the team              |
| isActive     | boolean  | Whether membership is active               |
| inactiveAt   | datetime?| When a reversible inactivity pause began   |
| removedAt    | datetime?| When membership was destructively removed  |

**Business Rules:**
- A user can only have one active membership per team
- Temporarily inactive memberships preserve fines, interest, payments, and balances
- Memberships with `removedAt` cannot be reactivated through member management
- Member name is **NOT stored** — always fetch from User.name
- TeamId is derived from the collection path `teams/{teamId}/members/{userId}` for normalization
- Role must be one of: Member, Admin
- Only Admins can deactivate memberships
- Use `getMemberSnapshot()` to conveniently fetch a member with all their financial data for a season

---

## Season

Represents a time-bounded competitive/social period for a team.

| Field                | Type     | Description                                     |
|----------------------|----------|-------------------------------------------------|
| id                   | string   | Unique identifier                               |
| teamId               | string   | Reference to Team                               |
| name                 | string   | Season label (e.g. "Efterår 2025")              |
| startDate            | date     | Season start                                    |
| endDate              | date?    | Season end (null = active)                      |
| isActive             | boolean  | Whether this is the current season              |
| totalApprovedBalance | number?  | Total DKK from approved payments (denormalized) |
| totalPendingBalance  | number?  | Total DKK from pending payments (denormalized)  |
| totalOutstanding     | number?  | Total DKK from unpaid fines (denormalized)      |

**Business Rules:**
- Only one season per team can be active at a time
- Fines are always scoped to a season
- Closing a season does not delete its data
- Balance fields are updated atomically when payments change status (F024)

---

## FineRule

A reusable template defining a fine type.

| Field        | Type     | Description                                        |
|--------------|----------|----------------------------------------------------|
| id           | string   | Unique identifier                                  |
| teamId       | string   | Reference to Team                                  |
| title        | string   | Short name (e.g. "Kom for sent")                   |
| description  | string?  | Optional explanation                               |
| amount       | number   | Default fine amount in DKK                         |
| emoji        | string?  | Optional emoji for social flair                    |
| isActive     | boolean  | Whether rule is still in use                       |
| createdBy    | string   | Reference to User (creator)                        |
| createdAt    | datetime | Creation timestamp                                 |

**Business Rules:**
- Amount must be > 0
- Rules belong to a team and cannot be shared across teams
- Deactivating a rule does not affect existing assigned fines

---

## FineRuleProposal

A member-submitted proposal for a new fine rule to be added to the catalogue.

| Field        | Type     | Description                                        |
|--------------|----------|----------------------------------------------------|
| id           | string   | Unique identifier                                  |
| teamId       | string   | Reference to Team                                  |
| seasonId     | string   | Reference to Season (when proposed)                |
| title        | string   | Proposed fine rule title                           |
| description  | string?  | Optional explanation of rule                       |
| amount       | number   | Proposed fine amount in DKK                        |
| emoji        | string?  | Optional emoji for social flair                    |
| status       | enum     | Lifecycle status (pending, approved, denied)       |
| proposedBy   | string   | Reference to User (proposer)                       |
| proposedByName | string | Snapshot of proposer display name                  |
| createdAt    | datetime | When proposal was submitted                        |
| approvedAt   | datetime?| When admin approved (if applicable)                |
| deniedAt     | datetime?| When admin denied (if applicable)                  |

**Status values:**
- `pending` — awaiting admin review
- `approved` — approved and converted to FineRule
- `denied` — rejected by admin

**Business Rules:**
- Proposals belong to a team and cannot be shared across teams
- Proposals are hard-deleted after approval or denial (not kept for audit trail)
- `proposedByName` is a snapshot of the user's name at proposal time
- Proposals are scoped to the active season at the time of submission
- All members can submit proposals; only admins can review/approve/deny
- When a proposal is approved, a new FineRule is created with `createdBy` set to the approving admin (not the proposer)
- ActivityLog entries track proposal creation, approval, and denial (see ActivityLog actions below)

---

## Fine

A fine assigned to one or more users.

| Field        | Type          | Description                                 |
|--------------|---------------|---------------------------------------------|
| id           | string        | Unique identifier                           |
| teamId       | string        | Reference to Team                           |
| seasonId     | string        | Reference to Season                         |
| fineRuleId   | string?       | Optional reference to FineRule template     |
| title        | string        | Fine label (copied from rule or custom)     |
| amount       | number        | Fine amount in DKK                          |
| assignedTo   | string[]      | List of User IDs fined                      |
| assignedBy   | string        | Reference to User (admin who assigned)      |
| note         | string?       | Optional note/comment                       |
| isShared     | boolean       | Whether it's a shared team-wide fine        |
| createdAt    | datetime      | When fine was created                       |
| deletedAt    | datetime?     | Soft delete timestamp                       |

**Business Rules:**
- A fine must belong to an active season
- assignedTo must contain at least one user
- Only Admins can assign fines
- Deleted fines are soft-deleted, not removed from DB
- Shared fines are shown collectively but tracked individually

---

## Payment

Represents one or more fines assigned to a specific user.

| Field        | Type           | Description                                  |
|--------------|----------------|----------------------------------------------|
| id           | string         | Unique identifier                            |
| fineId       | string?        | **Deprecated** - Legacy reference to single Fine |
| fineIds      | string[]?      | References to Fines (supports combined payments) |
| userId       | string         | Reference to User (the person paying)        |
| amount       | number         | Amount to pay (sum of all fines)             |
| status       | PaymentStatus  | Current payment state                        |
| initiatedAt  | datetime?      | When user tapped "Pay"                       |
| approvedAt   | datetime?      | When admin approved                          |
| approvedBy   | string?        | Reference to User (approving admin)          |

**PaymentStatus values:**
- `unpaid` — default state
- `pending` — user has initiated MobilePay transfer
- `approved` — admin has confirmed receipt
- `disputed` — payment flagged for review

**Business Rules:**
- New payments use `fineIds[]` to support combined payments (F023)
- Legacy payments may have only `fineId` - code must handle both
- Each (`fineId`, `userId`) pair has exactly one Payment record
- Only Admins can approve payments
- Approved payments can be refunded via F015 (creates audit log entry)
- Approved payments cannot be reversed without creating an audit log entry

---

## ActivityLog

Immutable audit trail of all significant actions.

| Field        | Type     | Description                                |
|--------------|----------|--------------------------------------------|
| id           | string   | Unique identifier                          |
| teamId       | string   | Reference to Team                          |
| actorId      | string   | Reference to User who performed the action |
| action       | string   | Action type (see below)                    |
| entityType   | string   | Entity type affected                       |
| entityId     | string   | ID of the affected entity                  |
| metadata     | object?  | Optional additional context                |
| createdAt    | datetime | When the action occurred                   |

**Action types:**
- `fine.assigned`, `fine.deleted`, `payment.initiated`, `payment.approved`, `payment.disputed`, `payment.refunded`, `payment.reconciled`
- `member.added`, `member.deactivated`, `member.reactivated`, `member.removed`, `member.roleChanged`
- `season.created`, `season.closed`
- `rule.created`, `rule.deactivated`
- `rule.proposal_created` (F026 — member submits proposal)
- `rule.proposal_approved` (F026 — admin approves proposal, creates FineRule)
- `rule.proposal_denied` (F026 — admin denies proposal)
- `balance.updated` (F024)
- `interest.charged` — InterestCharge created (F029/F033)
- `interest.deleted` — InterestCharge soft-deleted
- `interest.run.created` — Monthly InterestRun created by system (F033)
- `interest.run.approved` — Admin approved an InterestRun (F033)
- `interest.run.skipped` — Admin skipped an InterestRun (F033)
- `interest.exempted` — Admin exempted a member from an InterestRun (F033)

**Business Rules:**
- ActivityLog entries are never deleted
- All mutations to Fine, Payment, Membership must create a log entry

---

## UserSeasonBalance

Tracks a user's financial state within a specific team and season.

| Field             | Type     | Description                                      |
|-------------------|----------|--------------------------------------------------|
| id                | string   | Unique identifier                                |
| userId            | string   | Reference to User                                |
| teamId            | string   | Reference to Team                                |
| seasonId          | string   | Reference to Season                              |
| outstandingBalance| number   | Total unpaid fines (DKK)                         |
| pendingBalance    | number   | Total pending payments awaiting approval (DKK)   |
| approvedBalance   | number   | Total approved payments (DKK)                    |
| interestBalance   | number?  | Sum of unpaid InterestCharge amounts (DKK) — F033 |
| updatedAt         | datetime | Last balance update timestamp                    |

**Business Rules:**
- Each (userId, teamId, seasonId) tuple has exactly one UserSeasonBalance record
- Balances are updated atomically when fines are assigned/deleted or payments change status
- Balance updates write a `balance.updated` ActivityLog entry
- Only balances for the active season are actively maintained
- When a season is closed, its balances are frozen
- `interestBalance` is incremented by 5 atomically when an InterestCharge is created (F033)
- ActivityLog entries are never deleted
- All mutations to Fine, Payment, Membership must create a log entry

---

## InterestCharge

A daily 5 DKK charge applied to members with unpaid fines from the previous month.

| Field             | Type      | Description                                            |
|-------------------|-----------|--------------------------------------------------------|
| id                | string    | Deterministic: "${teamId}_${userId}_${month}_${chargedOn}" |
| userId            | string    | Reference to User                                      |
| teamId            | string    | Reference to Team                                      |
| seasonId          | string    | Reference to Season                                    |
| amount            | number    | Always 5 DKK                                           |
| chargedOn         | string    | YYYY-MM-DD (Copenhagen timezone)                       |
| month             | string    | YYYY-MM — the calendar month whose fines this covers   |
| triggeringFineIds | string[]? | Fine IDs that triggered this charge (F033)             |
| reason            | string    | "monthly_outstanding_fine_interest"                    |
| createdAt         | datetime  | Creation timestamp                                     |
| deletedAt         | datetime? | Soft delete timestamp                                  |

**Business Rules:**
- Idempotency enforced by deterministic document ID
- Only created when an approved InterestRun exists for the month (F033)
- Soft-deleted charges decrement UserSeasonBalance.interestBalance

---

## InterestRun

Tracks the state of the monthly admin-driven interest approval flow for one team and one month.

| Field             | Type              | Description                                      |
|-------------------|-------------------|--------------------------------------------------|
| id                | string            | Deterministic: "${teamId}_${month}"              |
| teamId            | string            | Reference to Team                                |
| seasonId          | string            | Reference to active Season at run time           |
| month             | string            | YYYY-MM — the calendar month whose fines this run covers |
| status            | InterestRunStatus | "pending_review", "approved", or "skipped"       |
| candidateUserIds  | string[]          | Members identified as eligible for interest      |
| excludedUserIds   | string[]          | Members exempted by admin                        |
| chargesCreated    | number            | How many InterestCharge records were created     |
| approvedBy        | string?           | userId of approving admin                        |
| approvedAt        | datetime?         | When run was approved                            |
| createdAt         | datetime          | When run was created                             |

**Business Rules:**
- One InterestRun per team per month (enforced by deterministic ID)
- candidateUserIds is computed by the Cloud Function on the 1st of each month
- excludedUserIds is managed by admin during review
- An InterestRun with no candidates is skipped automatically (not created)
- Approved runs trigger the daily scheduler to charge remaining qualifying candidates
- ActivityLog: interest.run.created, interest.run.approved, interest.run.skipped, interest.exempted

**Firestore path:** `teams/{teamId}/interestRuns/{interestRunId}`

---

## FeatureProposal

Feature proposal from super-admin users for product improvements.

| Field              | Type     | Description                                 |
|--------------------|----------|---------------------------------------------|
| id                 | string   | Unique identifier                           |
| title              | string   | Proposal title                              |
| problem            | string   | Current pain/problem statement              |
| desiredOutcome     | string   | Desired behavior/outcome                    |
| creatorId          | string   | Reference to User (proposal creator)        |
| creatorName        | string   | Snapshot of creator display name            |
| whereInApp         | string?  | Optional area/screen reference              |
| priority           | 1-4?     | Optional urgency (low to critical)          |
| status             | enum     | Lifecycle status (new -> done/abandoned)   |
| statusUpdatedAt    | datetime?| Timestamp for latest status change          |
| approvedAt         | datetime?| Timestamp when marked done                  |
| githubIssueId      | string?  | Exported GitHub issue id                    |
| githubIssueNumber  | number?  | Exported GitHub issue number                |
| githubIssueUrl     | string?  | Exported GitHub issue URL                   |
| githubIssueRepo    | string?  | GitHub repository used for export           |
| exportedToGithubAt | datetime?| Timestamp for GitHub export                 |
| createdAt          | datetime | Creation timestamp                          |
| updatedAt          | datetime | Last write timestamp                        |

**Business Rules:**
- Only super-admins can create/edit proposal content.
- Only `mchoffn@hotmail.com` can change proposal status, approve proposal completion, and export proposals to GitHub.
- `creatorName` is a snapshot for UI context and may differ from the current User name later.

---

## Role (Enum)

```ts
enum Role {
  Member = "member",
  Admin  = "admin",
}
```

The role field determines all permissions within a team. A user's role is specific to each team they join.

**Permission matrix:**

| Action                    | Member | Admin |
|---------------------------|--------|-------|
| View team overview        | ✓      | ✓     |
| View personal debt        | ✓      | ✓     |
| Initiate payment          | ✓      | ✓     |
| Assign fine               |        | ✓     |
| Bulk assign fine          |        | ✓     |
| Delete/restore fine       |        | ✓     |
| Approve payment           |        | ✓     |
| Manage fine rules         |        | ✓     |
| Manage members            |        | ✓     |
| Manage seasons            |        | ✓     |
| View activity log         |        | ✓     |


## ActivityFeedEntry

Team-visible activity lives under `teams/{teamId}/activityFeed`. Each entry has a typed action, creation timestamp, actor display name, and the affected members needed for filtering. Event-specific values include a title, an amount or a charge date. Clients can read the feed only with active membership. A trusted function creates these entries from the immutable activity journal. See [F035](../features/F035-team-activity-feed.md).
