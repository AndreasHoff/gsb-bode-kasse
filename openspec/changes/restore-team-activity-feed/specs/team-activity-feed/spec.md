## Purpose

Give team members and admins a shared timeline that explains what happened in the team's fine system and when it happened.

## ADDED Requirements

### Requirement: Shared team history

Historik SHALL be available to active members and admins of the selected team and SHALL show the same team-visible events for both roles across seasons.

#### Scenario: An admin and a member open Historik

- **WHEN** an active admin and a regular member open the same team
- **THEN** both can open Historik and see the same events, including actions performed by or affecting other members
- **AND** events from closed seasons remain reachable

#### Scenario: Access is denied

- **WHEN** a signed-out user, inactive member or user from another team requests the feed
- **THEN** the request is denied
- **AND** a regular member cannot read private audit records or directly write feed events

### Requirement: Fine and rule events

Historik SHALL show each committed fine assignment with the recipient, fine title and assigned amount. It SHALL show each committed fine rule creation with the rule title and amount.

#### Scenario: A bulk assignment commits

- **WHEN** an admin assigns a fine to multiple recipients
- **THEN** every committed assignment is visible with its recipient and recorded amount, including zero when applicable
- **AND** the automatic creation of an unpaid payment record does not appear as a payment by a member

#### Scenario: A proposal becomes a rule

- **WHEN** an admin creates a rule directly, imports it or creates it by approving a proposal
- **THEN** the resulting rule has one rule-created event with the actual rule title and amount

### Requirement: Payment history

Historik SHALL distinguish registration, member claim, administrator approval and administrator decline, and identify the payer and recorded amount. Approval and decline SHALL also identify the acting admin.

#### Scenario: A member returns from MobilePay

- **WHEN** the app successfully records a payment as pending after the member returns
- **THEN** the event says the payment was registered and is awaiting verification

#### Scenario: MobilePay opens without app registration

- **WHEN** a member opens MobilePay and the app records no payment
- **THEN** no payment registration event appears

#### Scenario: A payment is reviewed

- **WHEN** a regular, combined or interest-only payment is claimed, approved or declined through a supported flow
- **THEN** the committed transition appears with its own status, payer and amount
- **AND** a decline remains visible if the member later starts another attempt

### Requirement: Individual interest history

Historik SHALL show the affected member, charge amount and date for each posted interest charge. It SHALL identify the system as the actor for automatic charges.

#### Scenario: Interest is posted

- **WHEN** an approved run or scheduled job commits an interest charge
- **THEN** both roles see one interest event for the affected member with the charge date and amount
- **AND** a candidate, exemption or skipped run does not appear as an applied charge

### Requirement: Meaningful activity and appropriate details

Historik SHALL also show meaningful existing team actions, including fine removals and restorations, fine-rule updates and deactivations, proposal decisions, payment disputes and refunds, interest removals, member changes, seasons and tournament credits. It SHALL expose only the fields needed to explain each event to the team.

#### Scenario: A business action also changes bookkeeping records

- **WHEN** a visible event is recorded alongside a balance update or private operational metadata
- **THEN** the visible event appears with readable Danish text
- **AND** bookkeeping rows, private free-text notes and contact information are absent from the team response

### Requirement: Activity follows committed writes

Each committed in-scope action SHALL produce one feed event for each affected entity or recipient as appropriate. Failed operations SHALL produce no feed events for uncommitted changes.

#### Scenario: A request is retried or two writers race

- **WHEN** an already committed action is retried, or scheduled and manual paths contend for the same charge
- **THEN** only one event appears for that occurrence
- **AND** a later valid repetition is independently visible

### Requirement: Browse and refresh history

Historik SHALL load the latest 50 matching events, ordered newest first with a stable tie-break, and let either role load older pages, filter by event type or member, and refresh. Context links SHALL use destinations available to the viewer.

#### Scenario: The team has multiple pages of events

- **WHEN** the user pages through a result set that contains tied timestamps
- **THEN** each matching event appears once in deterministic order
- **AND** the final page has no load-more control

#### Scenario: The filter or team changes while a request is pending

- **WHEN** the user changes team or filters during a page request
- **THEN** the previous request cannot add rows to the new result set
- **AND** a failed load-more request keeps the existing rows and can be retried

#### Scenario: A linked record is unavailable

- **WHEN** an event refers to a removed or inaccessible record
- **THEN** its history remains readable without an unusable link

### Requirement: Preserve readable legacy history

Historik SHALL include recoverable legacy events alongside new events using their original event dates. Missing details SHALL have a readable fallback. Historical statuses SHALL be derived only from recorded evidence.

#### Scenario: Old records have different shapes

- **WHEN** history includes legacy action names, string timestamps or a member who has since left
- **THEN** recoverable rows appear in chronological order with Danish text and the available details
- **AND** running the migration again leaves each occurrence visible once

### Requirement: Explain corrections and decisions

Historik SHALL display old and new fine-rule amounts and membership roles when recorded. It SHALL show who withdrew a fine-rule proposal and identify affected members on fine deletions caused by member removal. A tournament credit SHALL appear once and indicate whether it was applied immediately or saved for later.

#### Scenario: An admin applies a tournament credit immediately

- **WHEN** an award creates an internal negative fine
- **THEN** Historik shows the award and its immediate-application status in one entry
- **AND** the audit journal retains the corresponding accounting records

#### Scenario: Older events have incomplete details

- **WHEN** a legacy event lacks a recorded previous value
- **THEN** Historik displays supported details without inventing a previous value

### Requirement: Record sensitive operational actions privately

The admin audit journal SHALL record proposal edits, MobilePay destination changes, committed bulk reset batches and balance repairs. The MobilePay destination itself SHALL be omitted from activity records.

#### Scenario: An admin changes payment settings or completes a repair

- **WHEN** a change to the MobilePay destination or a balance repair commits
- **THEN** an admin can see the corresponding audit record
- **AND** the operation does not appear in the shared timeline

### Requirement: Preserve payment review notifications

Approving or declining a claimed payment SHALL commit the review and the recipient notification together. Active recipients SHALL be able to read and dismiss their notifications.

#### Scenario: An admin reviews a payment

- **WHEN** approval or decline commits
- **THEN** the payer can see the notification and mark it as read
- **AND** other team members cannot read or alter it
