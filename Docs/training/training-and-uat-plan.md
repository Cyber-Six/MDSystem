# Live training and acceptance
School clinic · Four-hour workshop · Manila time · Facilitator copy

## Prepare before the workshop
Use a disposable release with isolated delivery, a test mailbox, approved devices and two branches. Verify the host, project, database and storage with IT/MIS. Use synthetic student and faculty accounts, a restricted nurse, an authorized physician, an administrator and a separate operator.

Prepare one scheduled visit, one walk-in, one update with allergy notes and an appliance date, a pending employee assignment, two eligible stock batches, an issued training file and a known report sample. Pre-stage an isolated drill host and recovery point. Record expected totals and recovery targets privately.

## Live agenda
| Time | Lead and activity | Expected output |
| --- | --- | --- |
| 09:00–09:15 | Clinical lead · Attendance, responsibilities, target check, privacy and downtime rules | Named testers and a confirmed sandbox |
| 09:15–09:45 | Facilitator · System demo from patient booking through check-in, consultation, certificate and release | Patient and staff compare saved states |
| 09:45–10:20 | Nurse and physician · Guided practice with record review, walk-in, queue, stock and document verification | Readback and a safe retry decision |
| 10:20–10:45 | Administrator · Guided practice with staff roles, service availability and Analytics | One denial and verified report scope |
| 10:45–11:15 | IT/MIS · Technical handover of deployment identity, custody, logs, recovery and rollback | Receiving operator locates assets independently |
| 11:15–12:30 | All roles · Independent sandbox testing on separate fixtures, without coaching | Signed result sheets and evidence references |
| 12:30–12:50 | Facilitator · Q&A, discrepancies and retest assignments | Issue owner, deadline and retest plan |
| 12:50–13:00 | Clinical lead and IT/MIS · Reconcile fixtures and close training access | Cleanup evidence and handover decision pending |

## How to record a result
Print one role page per trainee. Use the handbook test record for each ID, including release, build, branch, expected and observed state, time, evidence reference and cleanup. Use Pass only after independent readback. For blocked or skipped work leave both boxes empty and record the reason and retest date. Continue a long restore in a separate supervised window.

## Patient participation
Have a synthetic patient register, verify, resume intake and respond to a revision. Compare the approved record on web and mobile. Book a slot, request contact on a recall and verify no extra appointment. Check the certificate and medicine status. Confirm another patient cannot see these records. Attach the test records to the exercise log.

[Handbook exercises](../turnover/acceptance.md) · [Test record](../turnover/test-record.md) · [Decision record](../turnover/sign-off.md)

---

# Clinic staff acceptance
School nurses and physicians · Independent sandbox practice · S01–S05

Trainee ____________________   Role ____________________   Branch ____________________   Date __________

Build / environment ____________________________   Evidence register ____________________________

## Clinical workflow verification
Use assigned permissions only. Record a restriction as blocked if another authorized tester must perform the action. Each person independently repeats their assigned duties on fresh cases.

| ID | Action and acceptance criterion | Pass | Fail | Tester notes / ref |
| --- | --- | --- | --- | --- |
| S01 | Check in the scheduled student under Bookings. Add one clinic ticket, call it and complete the visit after service. Verify booking closure. Repeat with a faculty walk-in and cancel a mistaken ticket. | [ ] | [ ] | ______ |
| S02 | Find the student by unique ID. Compare the submitted allergy notes and appliance date in Record Requests. Request revision and verify the corrected record after approval. Confirm cross-branch denial. | [ ] | [ ] | ______ |
| S03 | Find the faculty employee. Review Consultation history, save findings and outcome, reopen and finalize as the authorized clinician. Check patient, author and date. Verify an unauthorized edit is blocked. | [ ] | [ ] | ______ |
| S04 | Issue an authorized training Medical Certificate for the school excuse or clearance scenario. Verify the original and patient readback. Revoke before expiry. Confirm invalid verification and denied restoration by another issuer. | [ ] | [ ] | ______ |
| S05 | Check both batch balances. Approve a request and confirm unchanged stock. Dispense across two batches. Verify Completed, actual units, one transaction and matching branch balances. Confirm a second issue is blocked. | [ ] | [ ] | ______ |

## Exception and retest record
For the full handbook exercise also verify dental grading and notification preferences, replacement uploads, chat closure and branch announcement expiry. Record each result separately. Stop on inconsistent clinical details or uncertain stock.

Observed differences / issue ID ____________________________________________________________

Retest owner / deadline ________________________   Cleanup reference ________________________

Trainee signature / date ________________________   Clinical witness / date ________________________

---

# Administrator acceptance
Clinic head / administrator · Independent sandbox practice · A01–A03

Trainee ____________________   Campus ____________________   Date ____________________

Build / environment ____________________________   Evidence register ____________________________

## Administrative workflow verification
Use the agreed roster, sample schedule and reference totals. Log the exact scope and output. Keep any exported report inside the restricted sandbox.

| ID | Action and acceptance criterion | Pass | Fail | Tester notes / ref |
| --- | --- | --- | --- | --- |
| A01 | Search Staff Accounts before adding a nurse or physician. Check Add Staff with a new test employee. Activate a separate Pending account with approved role and branch. Verify Active, one permitted action, a denied write and denied access at the other campus. | [ ] | [ ] | ______ |
| A02 | In Appointments, Schedule Management, inspect bookings and edit a future service day and session capacity. Save and reopen. Verify the intended availability in the patient portal, unchanged other campus and no unexpected cancellations. | [ ] | [ ] | ______ |
| A03 | In Analytics choose the agreed monthly or semester range, branch and population. Compare a metric with fixture totals. Export a PDF and verify title, period, population and totals. Check that a view-only role cannot export. | [ ] | [ ] | ______ |

## Handle exceptions
For A01, verify the new employee appears once in Staff Accounts with the approved role and branch. Confirm that a student and an existing staff member cannot be added.

Check Sessions and Audit Trail for the selected account. Revoke a synthetic session under authorized scope. Verify web, mobile and socket behavior with IT/MIS. Record the confirmation separately. Review succession readiness without transferring live authority.

## Restore the fixture
Reinstate approved sample capacity and assignments. Recheck branch isolation and remove training downloads through the controlled cleanup process.

Observed differences / issue ID ____________________________________________________________

Retest owner / deadline ________________________   Cleanup reference ________________________

Trainee signature / date ________________________   Witness / date ________________________

---

# Technical acceptance
School IT / MIS · Independent operator verification · T01–T03

Trainee ____________________   Host / project ____________________   Date ____________________

Release / schema ____________________________   Evidence register ____________________________

## Operations and recovery verification
Use the approved isolated deployment. Keep running systems and their storage separate from the recovery host. Record only restricted evidence references. The receiving operator must demonstrate access without the outgoing maintainer’s session.

| ID | Action and acceptance criterion | Pass | Fail | Tester notes / ref |
| --- | --- | --- | --- | --- |
| T01 | Confirm Docker context, project and images. Inspect both APIs, scheduler, email-worker and PostgreSQL and Redis health. Check authenticated reads on both portals and current worker reports. Match the release record. | [ ] | [ ] | ______ |
| T02 | Trace a synthetic missed email over a narrow time window. Match the API requestId to email.queued and the worker jobId. Confirm the saved decision before retry. Keep headers, bodies, secrets and raw logs out of shared evidence. | [ ] | [ ] | ______ |
| T03 | Check the latest successful encrypted backup and selected snapshot. Run the isolated drill and application restore. Verify hashes, database, matching attachment, historical signed file, login, branch denial and worker readiness. Confirm cleanup and compare recovery time and loss interval to targets. | [ ] | [ ] | ______ |

## Recovery evidence
Target recovery time __________   Measured __________   Allowed loss __________   Observed __________

Rehearse an interrupted save and worker restart in isolation. Verify queues for duplicate work. State when to choose compatible rollback and when to involve the database owner. Keep outbound delivery disabled during recovery.

## Close the workshop
Reconcile synthetic records and media against the fixture list. Purge through the approved disposable-environment procedure. Verify removal, revoke training access and record any retained evidence under school policy. Escalate unresolved data, permissions or recovery defects. Repeat failed checks before sign-off.

Issue / owner / retest date _______________________________________________________________

Cleanup evidence ________________________   Next recovery drill ________________________

Trainee signature / date ________________________   Witness / date ________________________

[Technical manual](../manuals/maintainer-manual.pdf) · [Issue register](../turnover/issues.md) · [Handover decision](../turnover/sign-off.md)
