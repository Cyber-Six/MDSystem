# Milestone 2 · Clinic queue management

The clinic queue starts when a patient is physically present. [Bookings](appointments.md) handles booking requests and attendance. Both views live under **Staff > Appointments**. The new queue supports Arlegui, Casal and Quezon City with separate Medical and Dental lines. A ticket describes progress through a visit. It does not create clinical records, dispense stock, issue documents or send email.

## Staff workflow

1. **Booked arrival.** Check in the patient in **Bookings > Scheduled**. In the same dialog, choose **Add to clinic queue**. Check the clinic and select the intended service. The booking determines the patient. The displayed ID must match the booked account, even when other accounts share that ID. The account must be active. Attendance is recorded only once. Existing in-progress visits can also be linked after rollout.
2. **Walk-in.** Open **Clinic Queue**, choose the clinic and service, verify the patient's student or employee ID and enter it. This requires a unique matching active patient. An unregistered visitor needs an account before a ticket can be issued. Use the appointment path for booked visits so closure stays linked.
3. **Issue ticket.** Staff can select priority according to local clinic policy before issuing. Confirm the ticket number with the patient. Numbers start at M-001 or D-001 per clinic, service and Manila calendar day. One patient may have one active ticket across all lines per day. Cancel a mistaken ticket and reissue it. Ticket numbers are never recycled during that day.
4. **Call and serve.** Rows are ordered by priority then number. Staff choose whom to call. A skipped patient keeps their number and can be recalled. Triage and dispensing are optional. Record clinical actions through the existing consultation and inventory modules.
5. **Finish.** Use **Complete Visit** to close the ticket and its linked appointment in one transaction. A walk-in has only a ticket to close. Completing or cancelling a booking in Bookings also closes its active ticket. Use **Cancel ticket** to remove a mistaken ticket while keeping its booking open. For older check-ins, open **Bookings > Checked In** and enter a reason to complete the visit.
6. **Review.** Include closed tickets to inspect today's outcomes or select a Manila date for read-only history. Average wait is the mean of rounded minutes from issuance to first call among called tickets, including closed visits. Recalls preserve the first call time. Unfinished tickets stop appearing on live boards at Manila midnight. They remain in the previous day's history with their last state.

| Current state | Available next steps |
| --- | --- |
| Waiting | Call, skip, cancel |
| Called | Recall, triage, consultation, skip, cancel |
| Skipped | Recall, cancel |
| Triage | Consultation, cancel |
| Consultation | Dispensing, complete, cancel |
| Dispensing | Complete, cancel |
| Completed or cancelled | Read only |

### Waiting room

Choose **Waiting room display**, allow the browser popup and move only that window to the public screen. Keep the operator window private. The separate display renders the clinic, service, called numbers and a desk instruction. It never embeds the staff shell, notifications or patient list. Keep it supervised. Exit the display before switching clinic, service or date. There is no unauthenticated kiosk URL. When the board loses access it clears stale numbers. Follow the local manual calling procedure during an outage.

### Patient experience

Open **Appointments** on patient web or mobile. The active ticket shows the clinic, service and state. Waiting count includes priority tickets ahead and earlier waiting tickets of the same priority. The estimate multiplies that count by configured minutes per ticket. It excludes visits already in service and is only indicative. Called and skipped tickets direct the patient to the desk. Closed tickets disappear. No other patient's identity or ticket is returned. Mobile refreshes while the screen is focused. Patients should stay within hearing of staff.

## Access and contracts

[Route implementation](../../Backend/routes/clinic-queue.js) uses separate mounts in [patient](../../Backend/server.js) and [staff](../../Backend/staff.js). Responses are private and non-cacheable. The optional appointment GraphQL field patientSlot.location supplies the clinic to both staff search queries. Existing callers can omit it.

| Endpoint | Scope and payload |
| --- | --- |
| GET /clinic-queue/mine | Patient API, patient JWT plus active credential. Returns enabled, refreshMs and visit or null. Owner comes from the authenticated token. |
| GET /clinic-queue/config | Staff API, medical JWT. Returns authorized clinics, lanes, enabled and refreshMs. |
| GET /clinic-queue | Staff, clinic and lane required. Optional day in YYYY-MM-DD. Ticket numbers, state, timing, version and allowed actions only. No patient names, patient IDs or appointment IDs. |
| POST /clinic-queue/issue | Staff, clinic, lane, numeric identifier (nullable only for a booking without one), optional boolean priority and optional numeric slot. A linked slot must match today's patient, physical location and recorded arrival. |
| POST /clinic-queue/transition | Staff, clinic, lane, numeric ticket id and version, destination state. Concurrent changes return 409. Reload before retrying. |

Staff need **View bookings** and **Record attendance** for the same clinic. Location scope intersects active staff designation and role assignments. Manila covers Arlegui and Casal. Admin roles retain their designation boundary. Patient-level permissions including superior restrictions are checked for writes. The patient and staff clients never choose a patient account ID for a self-service read.

Each successful direct ticket change writes a CLINIC_QUEUE_ISSUE or CLINIC_QUEUE_UPDATE audit action under APPOINTMENT_MANAGEMENT within the transaction. An audit failure rolls back the change. Appointment-driven closure is covered by the booking operation. A successful direct commit sends an empty clinic-queue:changed invalidation to the patient's user room and the relevant branch appointments room. Web clients reread through the API. Periodic reads cover disconnected sockets, other patients moving in line and appointment-driven changes. There are no push or SMS guarantees.

- 400 indicates invalid input or a disabled staff operation. Check the lane, date and numeric fields.
- 401 or 403 indicates authentication, credential, clinic or patient permission failure. Stop and verify access.
- 404 indicates no unique active walk-in patient for the supplied identifier.
- 409 can indicate a stale version, invalid transition, duplicate ticket, attendance mismatch, inactive booked account or exhausted daily limit. Refresh before deciding whether to retry.
- 503 indicates a backend failure. Check the migration and application logs. Do not assume an interrupted response means a write failed.

## Configuration and scale

Set the same environment values on both API processes, then recreate those processes. The defaults in [.env.example](../../.env.example) are starting values for a pilot.

| Variable | Default | Scope |
| --- | --- | --- |
| CLINIC_QUEUE_ENABLED | true | Set false to disable the endpoints' queue operations and stop patient polling after the next read |
| CLINIC_QUEUE_DAILY_LIMIT | 500 | Tickets issued per clinic, lane and day including cancelled tickets. Range 1–5000 |
| CLINIC_QUEUE_REFRESH_SECONDS | 20 | Poll fallback in seconds. Effective minimum 5, maximum 300 |
| CLINIC_QUEUE_MINUTES_PER_TICKET | 10 | Estimated minutes per waiting ticket. Range 1–120 |

Invalid numeric settings use the defaults. PostgreSQL serializes counter increments per clinic, lane and day. Partial unique indexes protect the active patient and linked visit. Updates use a version check. The day board currently reads the entire day's line. Measure query latency, Redis traffic, concurrent screens and Pi utilization before raising the cap or reducing the interval. New clinics and service types require coordinated schema and client changes. No automatic queue history purge is enabled. Patient and appointment deletion cascade to their linked records.

## Rollout and rollback

1. Follow the [recovery guide](../operations/recovery.md) and verify a recoverable backup. Test the release on disposable data first.
2. Apply [20261222_clinic_queue.psql](../../schemas/migrations/20261222_clinic_queue.psql) to an initialized database with the schema owner and ON_ERROR_STOP enabled, before deploying the APIs. The migration is repeatable. It adds two tables, indexes and an appointment closure trigger. Existing appointments are not automatically enrolled.
3. Fresh Compose, disposable E2E, Pi QA and deployment scripts include the migration. Existing Pi pull installations need manual adoption of changed installation inputs as described in [Raspy pull](../operations/raspy-pull.md). Never use a QA reset to upgrade a live database.
4. Deploy both APIs before the web bundles and mobile release. Confirm both staff permissions, authenticated patient readback, skipped ticket recall, branch isolation, display isolation and socket reconnects. Old clients can continue booking without queue controls.
5. To disable, set CLINIC_QUEUE_ENABLED=false on both APIs, recreate them and reload clients. Retain queue data. The closure trigger still follows existing linked bookings. For a full version rollback, restore compatible clients before reverting APIs because the staff booking query requests location. Assess schema removal separately.

## Verification record

- `npm.cmd test -- --silent` covers server mounts, access denials, stale edits, audit rollback, shared refresh handling and the mobile patient flow. The mobile smoke fixture includes ticket readback. The Expo cancellation fixture uses the current enum.
- `npm.cmd run build:assets` builds both web applications. `mds-mobile/node_modules/.bin/tsc.cmd -p mds-mobile --noEmit` checks mobile TypeScript.
- `node --test scripts/deploy-pi-qa.test.js` checks migration inclusion and deployment safety without running a deployment.
- `node scripts/check-clinic-queue.cjs` uses optional @electric-sql/pglite 0.6.4 on NODE_PATH. Install it under a temporary prefix outside this repository. The script applies the migration twice to synthetic tables, uses real permission queries and exercises both routers. Authentication, socket delivery and the audit sink are stubbed. It verifies numbering, priority, duplicate prevention, protected patients, wrong clinics, booking closure, full service progression and stale edits.
- `node scripts/check-clinic-queue-ui.cjs` after the web build uses local Playwright Chromium and a synthetic transport. It verifies issuing, calling, separate display content and patient instructions at 390 and 1280 pixels.
- Still required before a production pilot are a real PostgreSQL concurrent-writer test, authenticated multi-device socket and Redis delivery, an Expo device run, permission review and a Pi capacity test. No production migrations or live messages were run during development.
