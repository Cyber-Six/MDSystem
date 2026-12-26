# Record updates, inventory, announcements and notifications

> Historical snapshot. Use the [documentation index](../../README.md) for current guidance.

This review records the original findings. The implementation follow-up added positive receipt quantities, explicit ticket selection in mobile saves and submissions, announcement expiry in staff filters, and a guarded staff decision write. The targeted tests cover those edge cases with synthetic or mocked data.

## 1. Health record updates

1. The patient creates or resumes a ticket for medical, dental or both records. Save edits against the selected ticket. A new draft is `InProgress`.
2. Submission validates required sections for the scope. Missing sections block submission. A valid draft becomes `Pending`. The server checks the previous status on write so a concurrent decision requires a refresh.
3. Staff with patient-specific approval permission review the submission. Approval revalidates the record and triggers credential re-evaluation. Rejection ends this ticket. A request for changes moves it to `Revision`. The decision write requires the same ticket status the server read during review. If a competing write changes it, the losing transaction rolls back and staff are prompted to reopen the request.
4. The patient corrects and resubmits it as `RevisionSubmitted` for another review. Patients can cancel drafts and pending submissions. Revision cancellation also requires a matching explicit ticket ID.
5. After a decision the server signals the patient client to refresh and separately attempts a status notice. If delivery fails, read the saved status before retrying any decision.

**High priority · Mobile can lose the selected ticket.** [Mobile submission](../../../mds-mobile/src/services/emr-service.ts#L945) has a ticket ID but calls submit without it. The combined mutations around lines 725 and 1004 also omit it. [Patient web](../../../mds-patient/src/services/emr-service.js#L45) passes the ID. The [server](../../../Backend/routes/emr/resolvers/patient/query.js#L43) rejects an ambiguous submission with 409. This matters for accounts with multiple active tickets, including older records.

**Regression check** — Seed one medical and one dental ticket for a synthetic patient. Select dental on mobile, save and submit. Verify only dental changes, including after a revision. Pass the selected ID through every write. Preserve the single-ticket fallback for older clients.

## 2. Inventory and medicine requests

1. Staff define a catalog item, then receive a medicine or supply batch at an authorized location. The batch stores receipt details and the server creates individual stock units in the same transaction.
2. Staff check available units by batch. Splitting a batch moves available units. Verify the sum across both batches stays constant.
3. A patient medicine request starts as `Pending`. Staff check location and patient permissions before approving, rejecting or cancelling. Approval leaves fulfillment outstanding. An approved request can still be rejected or cancelled.
4. At dispensing, reconcile issued quantities with the transaction and remaining units. Check completion against [medicine request transitions](../../../Backend/routes/medical-inventory/medicine-request/resolvers/wrapper/wrapper.js#L322). Stock alerts in the staff bell reflect current conditions.

**High priority · Incorrect stock on receipt.** The [medicine](../../../Backend/routes/medical-inventory/inventory/resolvers/wrapper/wrapper.js#L261) and [supply](../../../Backend/routes/medical-inventory/inventory/resolvers/wrapper/wrapper.js#L321) paths replace zero with one. Negative quantities skip unit creation after the batch insert. GraphQL requires integers but permits zero and negatives. The [receive resolvers](../../../Backend/routes/medical-inventory/inventory/resolvers/medical/medical-resolver.js#L100) check permissions without checking the range.

**Regression check** — Reject quantities below one before inserting either batch type. Check that zero and −1 leave no batch, unit or success audit entry. Receiving three should add exactly three available units. Review existing empty batches against receipt and dispensing history before correcting counts.

## 3. Announcements

1. Authorized staff enter a title, body, optional image, audience location, visibility switch and optional end time. Staff can edit, hide or delete a post.
2. Both servers mount [the same routes](../../../Backend/routes/info/announcement/announcement.js). Management includes inactive posts. Patient web and mobile fetch posts through the announcement service.
3. List and detail reads require an enabled post, a matching branch or shared audience, and an end time later than the server clock or no end time. Publishing makes a post available in the feed. The route has no explicit notification broadcast.

**Medium priority · Expired posts still appear Active to staff.** The [staff filter and badge](../../../mds-staff/src/modules/anouncement/components/announcement-management.jsx#L601) use only `isActive`. The [patient feed](../../../Backend/routes/info/announcement/announcement.js#L20) also checks expiry.

**Regression check** — Use one shared visibility rule for the staff badge and filter. Show Hidden when disabled, Expired when enabled and past or at the deadline, otherwise Published. Check both branches immediately before, at and after expiry, including a page left open and a post with no deadline.

## 4. Notifications

1. A business event selects a recipient and event type. The [delivery service](../../../Backend/config/sockets/socket-emitter.js#L365) resolves module and channel preferences. Record refresh signals travel separately.
2. With web delivery enabled, an online user receives a socket event. Offline delivery can queue in Redis and attempt Expo push when content and a token exist. Email follows direct, fallback or forced delivery rules.
3. The service returns suppressed, queued, delivered or unconfirmed. A socket send counts as delivered here. Receipt acknowledgement and a person opening the notice are separate events. Browser history and the offline queue have separate lifetimes. Deleting a browser entry does not undo the underlying action.

**Policy decision · Record decisions force email.** [Staff decisions](../../../Backend/routes/emr/resolvers/medical/mutation.js#L96) set `forceEmail` even when email and fallback are disabled. Confirm whether these messages are mandatory. If mandatory, explain the exception in settings. Otherwise honor preferences. Test all channels off, online and offline, while verifying record refresh still works.

**Operational issue · Misleading success log.** The same resolver logs “Notification sent” even for an unconfirmed outcome. Log the returned outcome without patient identifiers or clinical content. Simulate no accepted delivery channel and verify the decision remains saved and the log reports unconfirmed.

## Suggested wording

| Current term | Suggested wording | Reason |
|---|---|---|
| InProgress / Pending / Revision / RevisionSubmitted | Draft / Awaiting review / Changes requested / Resubmitted | Shows who acts next |
| Approved in medicine requests | Approved — awaiting dispensing | Distinguishes approval from collection |
| addMedicalSupply / addSupplyBatch | Receive medicine batch / Receive supply batch | Identifies the stock type |
| label / description / pubmat / viewableUntil | Title / Body / Announcement image / Visible until | Matches the content staff enter |
| Delivered / Acknowledged / Read | Sent to device / Receipt confirmed / Opened | Separates transport from user action |

Start with display text and client mappings. Keep stored enums, GraphQL names, REST fields and socket events compatible. Both web apps spell the module directory `anouncement`. Rename it to `announcements` with imports and tests in a separate cleanup.

## Verification

Compared [patient](../../../Backend/server.js) and [staff](../../../Backend/staff.js) mounts. Both register announcement routes and notification events. Patient EMR and patient medicine requests run on the patient process. Staff inventory runs on the staff process. Medical and staff EMR also mount on the patient process. Check permissions independently of the port. See [inventory](../../features/medical-inventory.md) and [notifications](../../features/notifications.md).

From Backend, 24 suites and 396 tests passed with this command.

```powershell
node ../node_modules/jest/bin/jest.js --config jest.config.js --runInBand --silent "routes/emr/resolvers/|routes/medical-inventory/(inventory|medicine-request)/|routes/info/announcement/|config/sockets/notification-|routes/staff/notifications"
```

Open checks include the proposed regressions, browser and mobile interaction, PostgreSQL fulfillment and concurrent stock changes, Redis reconnect, push and email delivery. Use disposable data and test recipients.
