# Audit coverage

MDSystem stores operational audit events in `SystemAuditLog`. Audit details should describe the action and its scope without copying medical or notification content. Database changes that must not exist without their audit event write both through the same PostgreSQL transaction client.

Authenticated patient and staff password changes record `PASSWORD_CHANGE` / `CHANGE_PASSWORD` in the same transaction as the credential update. The event identifies the account and verification method. Failed verification and session revocation failures are reported in application security logs. Passwords, hashes, codes, and tokens are omitted from these records.

## Covered workflows

- **Role management:** staff permission changes, role/template create, update, delete, and template application. Permission changes are recorded with the actor, target, changed permission keys, and template or module context.
- **Patient search and EMR:** patient search records the staff actor, requested branch, and result count without storing the search term. Viewing a patient header records patient access and whether access was restricted. Medical record mutations record changed field names or record identifiers, not field values.
- **Record requests:** initial record creation/revision, patient update tickets and cancellations, staff edits, and approve/reject actions. Ticket changes and their audit events share a transaction.
- **Appointments, inventory, prescriptions, and announcements:** mutation workflows write corresponding audit events in their database transaction, so an audit failure rolls back the mutation. Medicine request approval and prescription fulfillment require their separate `medicine_request_allow_approve` and `inventory_allow_dispense` permissions; analytics exports likewise require `analytics_allow_export` in addition to analytics view access.
- **Health Chat:** staff ticket-list, ticket-detail, and message-history access, plus ticket transitions, assignment/transfer, session extension, and staff messages are audited. Chat message content and patient search terms stay out of `SystemAuditLog`.
- **Notice Center:** successful group and direct patient sends record notification ID, recipient mode/count, branch, and delivery summary. Successful acknowledgements record the recipient and notification ID.
- **Analytics:** queries and exports record dataset keys and date/branch scope. Analytics viewing and exporting are controlled by separate permissions.

## Operational notes

Patient activity follows the OWASP Logging Cheat Sheet's guidance to record who acted, what happened, when it happened, and the affected object when needed. Use server-defined action names and the authenticated or verified account ID. Keep health details, message text, file contents, credentials, session tokens, and preference values out of audit payloads.

The patient timeline includes sign-in attempts, registration, sign-out requests, password recovery, authenticator changes, consent, preferences, health record ticket transitions and edits, sensitive record and document access, appointment changes, medicine requests, Health Chat activity, and explicit automation inbox changes. Include protected reads that return sensitive record contents. Exclude availability lookups, dashboard polling, token refreshes, typing, and automatic notification delivery receipts from patient interaction tracking.

Write PostgreSQL changes and their audit events together. Registration and operations owned by Redis or an external service can have effects before the audit write. Record those after the operation and report audit failures to the application logger without retrying the underlying action.

`SystemAuditLog` is a history of successful actions and sensitive access events. Failed authorization attempts and failed writes remain in application security logs; avoid placing request bodies, patient search terms, message contents, or medical field values in those logs. Notification delivery uses external/Redis-backed delivery channels, so its audit event records the delivery result after the sender reports success; it cannot share a PostgreSQL transaction with the delivery provider.

Viewing a staff member's Activity Log creates an `AUDIT_LOG_ACCESS` event containing the viewer, selected staff account, and paging/filter metadata. These events are excluded from the Activity Log query itself to prevent recursive entries and refresh noise.

Staff Activity Log combines medical portal login attempts with recorded staff actions. It includes account security and preferences, schedule changes, and protected document access. Login attempts and actions are ordered by time and are not linked to a particular session. Consultation audit details are withheld from the activity log, including older entries that may contain clinical content. Historical database entries are not rewritten.

Administrators can open a patient's Activity timeline from Patient Accounts. It combines patient portal login attempts and actions recorded with the patient as actor, ordered by timestamp. Each timeline read records an `AUDIT_LOG_ACCESS` event. Audit entries do not contain a login-session identifier, so the timeline cannot attribute an action to a particular login or device. Only workflows with audit coverage appear.

When adding an audited workflow, add a test for the audit payload and a failure test proving the database mutation rolls back if audit insertion fails. Keep audit retention and access restricted because audit metadata can still reveal patient activity.

## Clinic queue

Direct ticket issue and state changes use APPOINTMENT_MANAGEMENT events with CLINIC_QUEUE_ISSUE and CLINIC_QUEUE_UPDATE actions. Their database writes and audit entries share a transaction. The appointment closure trigger relies on the appointment audit event. See [Clinic queue management](../features/clinic-queue.md) for access and rollout details.

## Patient engagement

Staff detail reads record VIEW_ENGAGEMENT. CREATE_ENGAGEMENT and UPDATE_ENGAGEMENT target the affected patient. RESPOND_ENGAGEMENT and SUBMIT_VISIT_RATING use the authenticated patient. The change and audit entry commit together. Ratings and message content stay out of the audit payload. See [Patient Engagement](../features/patient-engagement.md) for reminder history and retention.

## Milestone 4 monitoring

See [security architecture](security-monitoring.md) and [production acceptance](../operations/production-handover.md). Optional request and session references apply only to new writes using the shared helpers after migration and opt-in. Existing audit records remain unchanged. Backup status and restore drills require independent monitoring. Keep the exporter disabled on recovery copies.
