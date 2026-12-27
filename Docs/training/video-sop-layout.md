# Video SOP layout and production blueprint

Edition **26 December 2026** · Ten screen recordings planned. Only the storyboards and [still images](../assets/screenshots/README.md) are included.

## Recording setup

Use the [workshop fixtures](training-and-uat-plan.md) on a disposable deployment with external delivery isolated. Map patient routes to the patient origin and both staff and administrator routes to the staff origin. The two patient IDs are synthetic examples. Substitute the verified fixture IDs. Start each scene from the named tab or prior scene state. A route change alone may reset the selected tab.

Record 1920 × 1080 at 30 fps. Use the raw twin for the opening frame and the linked annotated crop as the focus cue. Hold each target for two seconds, move the pointer clear of the text and show the readback before cutting. Use high-contrast captions outside the control area. Each row includes its transition and narration. For terminal scenes reproduce the commands on the linked frame without the prompt character. Keep outputs, account challenges, QR codes, signatures, addresses and secret material out of frame.

For automation, wait for visible labels and the expected saved state between actions. Stop on missing permissions, failed loads or an unexpected target. Do not replay a write after a timeout. For manual recording, pause on the same boundaries. Have the role owner check controls, captions and privacy before exporting H.264 MP4 with captions and approved narration. Store only synthetic footage.

## 01 · Patient sign-in and first record

**Students and faculty** · 02:40 · `Docs/training/videos/01-patient-first-record.mp4`

| Time | Patient route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/auth/login` | Show Forgot password? and Create Account. Choose Create Account for the new fixture. | 1–2 [`Docs/assets/screenshots/patient/annotated/account-help.png`](../assets/screenshots/patient/annotated/account-help.png) | Use recovery if you already have an account. |
| 00:32–01:04 | `/auth/register` | Point to email, password and confirmation. Pause capture before entry, Create Account, verification and consent. | 1–4 [`Docs/assets/screenshots/patient/annotated/register.png`](../assets/screenshots/patient/annotated/register.png) | Use your own institutional mailbox. Review the policy before accepting. |
| 01:04–01:36 | `/auth/login` | Indicate email, password and Sign in on the empty form. Resume after authentication. | 1–3 [`Docs/assets/screenshots/patient/annotated/portal-sign-in.png`](../assets/screenshots/patient/annotated/portal-sign-in.png) | Complete verification privately. Check the displayed identity. |
| 01:36–02:08 | `/` | Check surname and first name. Demonstrate the remaining intake sections on a blank example. | 1–2 [`Docs/assets/screenshots/patient/annotated/first-record.png`](../assets/screenshots/patient/annotated/first-record.png) | Confirm the ID and campus. Submit once and check the review state. |
| 02:08–02:40 | `/record-update` | Cut to an approved account. Point to Medical, Dental and Both Update. | 1–3 [`Docs/assets/screenshots/patient/annotated/record-scope.png`](../assets/screenshots/patient/annotated/record-scope.png) | Choose one scope. Resume the correct draft before editing. |

## 02 · Book and confirm a visit

**Students and faculty** · 02:08 · `Docs/training/videos/02-patient-booking.mp4`

| Time | Patient route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/appointments` | Choose the Medical Consultation card under Select Type. | 1 [`Docs/assets/screenshots/patient/annotated/select-service.png`](../assets/screenshots/patient/annotated/select-service.png) | Check eligibility and location before picking a date. |
| 00:32–01:04 | `/appointments` | Click an open date, Morning or Afternoon and Next. Complete any displayed requirements. | 2–4 [`Docs/assets/screenshots/patient/annotated/date-session.png`](../assets/screenshots/patient/annotated/date-session.png) | Full sessions cannot be selected. Attach each required file in its own slot. |
| 01:04–01:36 | `/appointments` | Fill in the purpose and choose Submit Appointment on the sandbox. | 5–6 [`Docs/assets/screenshots/patient/annotated/review-booking.png`](../assets/screenshots/patient/annotated/review-booking.png) | Review campus and session. Submit only once. |
| 01:36–02:08 | `/appointments` | Reopen the active booking after the trainer schedules it. Point out Cancel Appointment without invoking it. | 7–8 [`Docs/assets/screenshots/patient/annotated/scheduled-visit.png`](../assets/screenshots/patient/annotated/scheduled-visit.png) | Pending awaits a decision. Scheduled confirms the visit. Bring school ID. |

## 03 · Reach the clinic and collect a certificate

**Students and faculty** · 02:08 · `Docs/training/videos/03-patient-chat-documents.mp4`

| Time | Patient route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/health-chat` | Check active threads and choose Start Health Chat. | 1 [`Docs/assets/screenshots/patient/annotated/start-chat.png`](../assets/screenshots/patient/annotated/start-chat.png) | Use the school’s urgent assistance procedure for urgent concerns. |
| 00:32–01:04 | `/health-chat` | Describe a worsening concern, select Mark as urgent, choose Send Urgent Request and confirm. | 2–4 [`Docs/assets/screenshots/patient/annotated/contact-clinic.png`](../assets/screenshots/patient/annotated/contact-clinic.png) | Wait for acceptance. Check the responder before sharing anything. |
| 01:04–01:36 | `/my-documents` | Open a Requested title. Choose a synthetic PDF or image and complete the submission. | 1–2 [`Docs/assets/screenshots/patient/annotated/requested-file.png`](../assets/screenshots/patient/annotated/requested-file.png) | Pending awaits review. A rejection needs a new request before replacement. |
| 01:36–02:08 | `/my-documents` | Locate the dated Medical Certificate. Select View and Download in the sandbox. | 1–3 [`Docs/assets/screenshots/patient/annotated/issued-certificate.png`](../assets/screenshots/patient/annotated/issued-certificate.png) | Check the name and QR status. Store the original privately. |

## 04 · Check in a booked student or walk-in

**School nurse and front desk** · 02:40 · `Docs/training/videos/04-staff-student-checkin.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/appointments` | Select Bookings, Scheduled and the matched student row. | 1–3 [`Docs/assets/screenshots/staff/annotated/booked-student.png`](../assets/screenshots/staff/annotated/booked-student.png) | Check the clinic, session and ID against the arrival. |
| 00:32–01:04 | `/appointments` | Choose Check In after confirming physical arrival. | 4 [`Docs/assets/screenshots/staff/annotated/check-in.png`](../assets/screenshots/staff/annotated/check-in.png) | Confirm the visit moves to Checked In. |
| 01:04–01:36 | `/appointments` | Reopen the attended row and choose Add to clinic queue. Verify the line before issuing. | 5 [`Docs/assets/screenshots/staff/annotated/queue-arrival.png`](../assets/screenshots/staff/annotated/queue-arrival.png) | Give the patient one ticket number. Look for an existing ticket first. |
| 01:36–02:08 | `/appointments` | Switch to a different walk-in fixture. Open Clinic Queue, set clinic and service, enter ID and select Issue ticket. | 1–4 [`Docs/assets/screenshots/staff/annotated/walk-in.png`](../assets/screenshots/staff/annotated/walk-in.png) | Use a unique active student or employee identifier. |
| 02:08–02:40 | `/appointments` | Call the waiting ticket. Cut to the end of care and choose Complete Visit on that same ticket. | 1–2 [`Docs/assets/screenshots/staff/annotated/ticket-actions.png`](../assets/screenshots/staff/annotated/ticket-actions.png) | The image illustrates two states. Verify closure on the linked booking. |

## 05 · Find and record an encounter

**School nurse and physician** · 02:40 · `Docs/training/videos/05-staff-consultation.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/search` | Type the student ID, press Enter and select the verified result. | 1–2 [`Docs/assets/screenshots/staff/annotated/find-record.png`](../assets/screenshots/staff/annotated/find-record.png) | Check the name and campus before opening a record. |
| 00:32–01:04 | `/patient/101` | Choose Consultation, inspect History and return to New Consultation for a distinct visit. | 1–3 [`Docs/assets/screenshots/staff/annotated/consultation.png`](../assets/screenshots/staff/annotated/consultation.png) | Continue an open case when appropriate. |
| 01:04–01:36 | `/patient/101` | Enter the approved training complaint, findings, notes, diagnosis and plan. Choose Save Consultation. | 4–7 [`Docs/assets/screenshots/staff/annotated/consultation-notes.png`](../assets/screenshots/staff/annotated/consultation-notes.png) | Save once. Check for the entry before repeating an interrupted save. |
| 01:36–02:08 | `/patient/101` | Open History, then View on the saved consultation. | 8–9 [`Docs/assets/screenshots/staff/annotated/reopen-visit.png`](../assets/screenshots/staff/annotated/reopen-visit.png) | Confirm author, date, patient and outcome before finalizing under the approved process. |
| 02:08–02:40 | `/patient/102` | Switch to the employee fixture. Confirm department, open Consultation and check type and mode. | 1–4 [`Docs/assets/screenshots/staff/annotated/faculty-visit.png`](../assets/screenshots/staff/annotated/faculty-visit.png) | Apply the same identity checks for faculty. Escalate a locked or disputed entry. |

## 06 · Issue and verify a school medical certificate

**Authorized physician** · 02:08 · `Docs/training/videos/06-staff-certificate.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/health-chat` | Open the assigned training thread. Verify patient and encounter. Click the plus button. | 1 [`Docs/assets/screenshots/staff/annotated/chat-tools.png`](../assets/screenshots/staff/annotated/chat-tools.png) | Check the recipient and your authority to issue the requested document. |
| 00:32–01:04 | `/health-chat` | Choose Medical Certificate. | 2 [`Docs/assets/screenshots/staff/annotated/certificate-menu.png`](../assets/screenshots/staff/annotated/certificate-menu.png) | Stop if issuer credentials are incomplete. Keep signatures and identifiers off camera. |
| 01:04–01:36 | `/health-chat` | Set purpose, findings and recommendations. Review dates and restrictions. Generate only on the disposable target. | 3–6 [`Docs/assets/screenshots/staff/annotated/issue-certificate.png`](../assets/screenshots/staff/annotated/issue-certificate.png) | Review defaults carefully. Check whether the document was already attached before sharing. |
| 01:36–02:08 | `/patient/101` | Open Documents, Staff Documents and View. Mask the document area. | 1–3 [`Docs/assets/screenshots/staff/annotated/issued-original.png`](../assets/screenshots/staff/annotated/issued-original.png) | Verify the issuer and intended recipient. Revocation and restoration require eligible issuer access. |

## 07 · Receive stock and dispense once

**School nurse or authorized dispenser** · 02:40 · `Docs/training/videos/07-staff-inventory.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/inventory` | Open Medical Items. Search and match the item and current stock. | 1–3 [`Docs/assets/screenshots/staff/annotated/stock-lookup.png`](../assets/screenshots/staff/annotated/stock-lookup.png) | Compare the clinic and existing batches against the delivery. |
| 00:32–01:04 | `/inventory` | Choose Supply on the matched row. | 1 [`Docs/assets/screenshots/staff/annotated/receive-stock.png`](../assets/screenshots/staff/annotated/receive-stock.png) | Confirm the item on the receiving form. |
| 01:04–01:36 | `/inventory` | Enter lot and units, check dosage, expiry and location. Choose Receive Supply and reopen the batch. | 2–6 [`Docs/assets/screenshots/staff/annotated/receive-batch.png`](../assets/screenshots/staff/annotated/receive-batch.png) | Reconcile the received count before entering another delivery. |
| 01:36–02:08 | `/inventory` | Open Dispense Queue. Check clinic, approved request and patient. Choose Dispense. | 1–3 [`Docs/assets/screenshots/staff/annotated/approved-request.png`](../assets/screenshots/staff/annotated/approved-request.png) | Approval alone leaves stock unchanged. |
| 02:08–02:40 | `/inventory` | Check actual units, inspect eligible batches and choose Complete once. | 4–6 [`Docs/assets/screenshots/staff/annotated/dispense-batch.png`](../assets/screenshots/staff/annotated/dispense-batch.png) | Verify Completed, one transaction and matching balances. Reconcile before any retry. |

## 08 · Prepare a clinic staff account

**Clinic head or administrator** · 02:40 · `Docs/training/videos/08-admin-access.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/settings/roles` | Open Staff & Roles, Role Templates. Review a template and identify Add Role. | 1–2 [`Docs/assets/screenshots/admin/annotated/new-role.png`](../assets/screenshots/admin/annotated/new-role.png) | Check all affected assignments before modifying shared permissions. |
| 00:32–01:04 | `/settings/roles` | Expand Patient Records and Personal Records. Open the view and edit permission names. | 3–4 [`Docs/assets/screenshots/admin/annotated/permissions.png`](../assets/screenshots/admin/annotated/permissions.png) | Read prerequisites, enable only approved actions, then save and reopen the template. |
| 01:04–01:36 | `/settings/roles` | Open Staff Accounts. Search by ID and identify Add Staff for a new employee. | 1–3 [`Docs/assets/screenshots/admin/annotated/staff-directory.png`](../assets/screenshots/admin/annotated/staff-directory.png) | Check for duplicates before creating an account. |
| 01:36–02:08 | `/settings/roles` | Find and select the synthetic employee. Choose the role and branch, then Add Staff. | 4 [`Docs/assets/screenshots/admin/annotated/employee-search.png`](../assets/screenshots/admin/annotated/employee-search.png) and 5–7 [confirmation](../assets/screenshots/admin/annotated/confirm-staff.png) | Verify Active in Staff Accounts. |
| 02:08–02:40 | `/settings/roles` | Switch to a prepared Pending employee. Check branch, select a reviewed role and Activate Staff Account. | 1–3 [`Docs/assets/screenshots/admin/annotated/activate.png`](../assets/screenshots/admin/annotated/activate.png) | Choose Update Account. Verify Active and test allowed and denied work. |

## 09 · Plan sessions and export a semester report

**Clinic head with schedule and analytics grants** · 02:40 · `Docs/training/videos/09-admin-semester.mp4`

| Time | Staff route | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `/appointments` | Open Schedule Management and select the service. | 1–2 [`Docs/assets/screenshots/admin/annotated/service-schedule.png`](../assets/screenshots/admin/annotated/service-schedule.png) | Review current bookings before changing availability. |
| 00:32–01:04 | `/appointments` | Confirm clinic, morning and afternoon capacities and available days. | 3–6 [`Docs/assets/screenshots/admin/annotated/clinic-capacity.png`](../assets/screenshots/admin/annotated/clinic-capacity.png) | Check Custom dates and resolve affected bookings first. |
| 01:04–01:36 | `/appointments` | Choose Save changes and reopen the schedule. | 7 [`Docs/assets/screenshots/admin/annotated/save-schedule.png`](../assets/screenshots/admin/annotated/save-schedule.png) | Verify the intended session on the patient side. |
| 01:36–02:08 | `/analytics` | Set the school term dates, adjust Filters and choose Export. | 1–3 [`Docs/assets/screenshots/admin/annotated/semester-filters.png`](../assets/screenshots/admin/annotated/semester-filters.png) | Check campus, population, metric units and a sample total. |
| 02:08–02:40 | `/analytics` | Select PDF, confirm report scope and choose Export PDF. | 4–5 [`Docs/assets/screenshots/admin/annotated/export-report.png`](../assets/screenshots/admin/annotated/export-report.png) | Compare the downloaded dates and totals. Store the export securely. |

## 10 · Open the shift and prove recovery

**School IT / MIS** · 03:12 · `Docs/training/videos/10-it-health-recovery.mp4`

| Time | Terminal view | Action | Frame and callouts | Narration / caption |
| --- | --- | --- | --- | --- |
| 00:00–00:32 | `POSIX · release root` | Compare revision, working tree, Docker context, project and service list. | 1–5 [`Docs/assets/screenshots/maintainer/annotated/confirm-target.png`](../assets/screenshots/maintainer/annotated/confirm-target.png) | Stop if the project or host differs from the custody record. |
| 00:32–01:04 | `POSIX · release root` | Inspect service state, images, disk and resource use. | 1–4 [`Docs/assets/screenshots/maintainer/annotated/shift-health.png`](../assets/screenshots/maintainer/annotated/shift-health.png) | Compare both APIs and both workers to the approved baseline. |
| 01:04–01:36 | `POSIX · deployment host` | Check dependency health, PostgreSQL readiness and narrow logs. | 1–3 [`Docs/assets/screenshots/maintainer/annotated/storage-readiness.png`](../assets/screenshots/maintainer/annotated/storage-readiness.png) | Redis uses authenticated ping. Verify application reads independently. |
| 01:36–02:08 | `POSIX · release root` | Trace an API reference, then a worker job and dependency signal using the shown log windows. | 1–3 [`Docs/assets/screenshots/maintainer/annotated/trace-logs.png`](../assets/screenshots/maintainer/annotated/trace-logs.png) | Show only simulated commands. Keep all raw logs private. |
| 02:08–02:40 | `Pi · release root` | Check the timer, last success and snapshot selection with the recovery environment loaded. | 1–3 [`Docs/assets/screenshots/maintainer/annotated/snapshot-status.png`](../assets/screenshots/maintainer/annotated/snapshot-status.png) | Compare backup age with the approved loss target. |
| 02:40–03:12 | `Isolated drill host · release root` | Show check and drill with the placeholder ID. Cut to a sanitized summary from the supervised exercise. | 1–2 [`Docs/assets/screenshots/maintainer/annotated/restore-drill.png`](../assets/screenshots/maintainer/annotated/restore-drill.png) | Verify database and media, old files, permissions, timing and cleanup before acceptance. |
