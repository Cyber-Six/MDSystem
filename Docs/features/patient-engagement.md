# Milestone 3 · Patient Engagement

Staff use **Appointments > Follow-ups & Recalls** to arrange follow-ups, track medical and dental recalls, review missed visits and handle contact requests. Patients use **Appointments** on web and mobile. A task does not reserve an appointment, change attendance, update a clinical outcome or create a prescription.

## Staff guide

1. Select **Arlegui**, **Casal** or **Quezon City**. The board shows the clinics where the staff member can both view bookings and record attendance.
2. Enter an active patient's student or employee identifier. Choose **Verify patient** and confirm the returned identity before continuing. The server rejects ambiguous identifiers. There is no name search on this screen.
3. Choose **Follow-up**, **Medical recall** or **Dental recall**. For a follow-up, staff with consultation access can link one of the ten most recent completed, monitored or referred consultations. This association does not modify the clinical follow-up chain.
4. Pick a due date in Manila time. Choose **Create task**. The task appears under **My tasks** and becomes visible to the patient. Each clinic allows one open task of a given type per patient and due date, except missed visits which are tracked per booking.
5. Open **Contact requests** and choose **Review** to see the patient and the latest 50 task events and posted reminders. Verify the patient's communication preferences and use an approved channel. **Contact attempted** logs an unsuccessful attempt and leaves the request pending. **Contact made** clears the contact request and keeps the task open. Both controls record an outcome only. Neither sends a message.
6. Use **Complete task** when the work is finished. **Cancel task** closes an unnecessary task. Staff can **Release task** so another authorized person can claim it. An authorized admin can take ownership or release someone else's task. If the assigned staff record is deleted the task becomes unassigned. For deactivated staff, have an admin release their open tasks.
7. Refresh after another operator makes changes. Staff can filter by open, assigned to me, contact requests, overdue, missed visits or closed. **Review** is required to see identifying information. A stale update returns a conflict and requires a fresh review.

### Missed visits

The missed list includes past appointments in the configured review window with no arrival and a status of Scheduled or NoShow. A scheduled visit without attendance is labeled **Attendance unconfirmed**. Verify it first. The appointments job marks unattended scheduled visits as NoShow after the Manila day ends. Select **Review**, confirm identity and date, then create the follow-up. One task is allowed per source booking, even after closure. The original booking keeps its status. Each clinic reviews its own visits.

### Patient responses and feedback

A patient can **Acknowledge**, **Request contact** or **Decline**. Acknowledging or requesting contact leaves the task open, and the patient can change the response. After staff record contact the patient can request it again. Declining closes the task after confirmation. Any response suppresses further scheduled reminders for that task. Patients must book separately through the normal appointment workflow. Contact requests require staff review and do not guarantee an immediate reply.

Patient web refreshes on entry, window focus or manual refresh. Mobile refreshes on screen focus or manual refresh. Both clients share the [engagement service](../../packages/core/src/services/engagement.js). A conflict clears stale data and asks the patient to refresh. A successfully saved response followed by a failed readback retains the save confirmation.

Up to five recent, unrated completed visits appear at once. A completed appointment is rated through the booking. An unlinked walk-in is rated through its completed queue ticket. The patient selects one topic and one rating from 1 to 5. One submission per visit is enforced in PostgreSQL. There is no free text. Staff see counts and mean ratings by topic within the review window. Ratings are associated with the patient in storage and should be treated as confidential.

### Reading the summary

- **Open** includes all outstanding tasks for the clinic. **Overdue** uses due dates before today in Manila.
- **Contact requests** counts open requests without recorded successful contact.
- **Completed / resolved** compares completed tasks with completed plus declined tasks. Cancelled tasks are excluded. These task counts cover all dates and are independent of the current page.
- Rating averages cover the configured number of preceding 24-hour periods. Visit eligibility uses Manila calendar dates. A small group can reveal individual ratings, so restrict distribution of summaries.

## Configuration and reminders

See [.env.example](../../.env.example). Set matching values on the APIs and scheduler and restart those processes after changes.

| Variable | Default | Meaning |
| --- | --- | --- |
| ENGAGEMENT_ENABLED | true | Set false to disable the engagement endpoints and make the follow-up scheduler skip notices. Existing data is preserved. |
| ENGAGEMENT_MAX_DAYS | 365 | Maximum days ahead for new tasks, 1–1825. Today is allowed. |
| ENGAGEMENT_REVIEW_DAYS | 30 | Missed-visit lookback, visit feedback eligibility and rating summary window, 1–365 days. |
| ENGAGEMENT_PAGE_SIZE | 20 | Rows per staff list page, 1–100. |

Invalid numeric settings fall back to the defaults. The [service scheduler](../operations/scheduler.md) has a separate **Send follow-up reminders** rule. It starts **paused**. Under **Management → Service Management → System Schedules**, set a recurring interval and a lead window of 1–30 days. Preview recipients before enabling. The default window includes today and tomorrow. Preview counts eligible notices without writing them.

The worker selects open, unanswered tasks due from today through the configured lead window. It checks active credentials and the existing Appointments web preference, with the global web setting as fallback. It posts a generic reminder in the patient web inbox and links to Appointments. The deduplication key includes task and due date. A posted notice is evidence of an inbox entry only. It does not prove that the patient read it. Existing notices follow inbox retention and may remain after a task closes. The rule does not send email, SMS or mobile push. The separate appointment reminder rule continues to handle scheduled bookings.

## API and authorization

The [router](../../Backend/routes/engagement.js) is mounted separately in [staff.js](../../Backend/staff.js) and [server.js](../../Backend/server.js). All responses are private and non-cacheable. Patient requests require the patient JWT and active credentials. The owner comes from the verified session. Staff require a medical JWT. Clinic scope intersects active designation and both appointment grants. Patient-specific staff actions recheck both grants against the individual, including superior-access restrictions. Consultation selection additionally requires consultation view permission.

| Endpoint | Purpose |
| --- | --- |
| Staff GET /engagement/config | Authorized clinics, admin status, task kinds, Manila date bounds and review window |
| Staff GET /engagement | Clinic, filter and zero-based page. Returns a page of tasks or missed visits, a more flag, clinic statistics and topic averages |
| Staff POST /engagement/inspect | Clinic and exactly one numeric identifier, slot or task id. Returns verified patient data, authorized consultation references and task history as applicable |
| Staff POST /engagement/tasks | Verified patient, source identifier or slot, clinic, kind, ISO due date and optional consultation ID |
| Staff POST /engagement/update | Clinic, task id, current version and action. Supports Claim, Release, Contact attempted, Contact made, Complete and Cancel |
| Patient GET /engagement/mine | Open tasks, eligible visits and choices for the signed-in patient |
| Patient POST /engagement/respond | Task id, current version and allowed response |
| Patient POST /engagement/feedback | Completed visit source (slot or ticket), id, rating and topic |

400 denotes invalid input. Check dates and required fields. 401/403 indicates a portal, credential or access issue. 404 can indicate the feature is disabled or no unique patient or visit is available. 409 indicates stale version, unavailable source, duplicate submission or ownership conflict. Refresh before retrying. On 503 check the migration, database, audit sink and service logs.

Task changes and timeline inserts share the audit transaction. Staff actions target the verified patient. The patient feedback audit contains the feedback ID only. Staff detail access creates a PATIENT_RECORD_ACCESS event. Read-only counts do not include names. The activity timeline contains structured actions and dates. No messages, diagnoses or contact details are copied into it.

## Deployment and rollback

1. Verify backups and test on disposable data. Existing databases need the scheduler, notification history, consultation tables and [clinic queue](clinic-queue.md) first. Apply [20261222_patient_engagement.psql](../../schemas/migrations/20261222_patient_engagement.psql) as schema owner with ON_ERROR_STOP. It creates engagement_task, engagement_event and engagement_feedback and seeds the paused scheduler entry. Reapplying preserves existing schedules and tasks.
2. Fresh Compose, disposable E2E, Pi QA and deployment scripts include the migration. Existing Pi pull installations require [manual adoption of installation inputs](../operations/raspy-pull.md). Do not reset a live database. No historical follow-up tasks are generated. Existing eligible visits can appear immediately.
3. Deploy both APIs and scheduler together before web and mobile clients. Verify permissions, notification preference suppression, reminder preview and a synthetic round trip before activating the schedule. Ensure a staff member owns review of contact requests.
4. To pause, disable the follow-up schedule, set ENGAGEMENT_ENABLED=false on both APIs and the scheduler, and restart them. Keep tables intact. For a full rollback, revert the clients and services together and retain a verified backup. Check older scheduler support before leaving an unknown job in its management list.
5. No automatic task or rating purge is configured. Source patient deletion cascades to engagement rows. Removing a linked booking or consultation removes linked tasks and their events. Removing a rated source visit removes that rating. Review retention obligations with the institution before enabling deletion workflows.

## Verification

From the repository root, run `npm.cmd test -- --silent`, `npm.cmd run build:assets`, `mds-mobile/node_modules/.bin/tsc.cmd -p mds-mobile --noEmit` and `node --test scripts/deploy-pi-qa.test.js`. The Jest tests exercise access controls, invalid inputs, audit rollback, owner isolation, repeated clicks, stale reads and mobile task rendering.

For isolated acceptance testing, install @electric-sql/pglite 0.6.4 under a temporary prefix outside the checkout and point NODE_PATH at its node_modules. After both web builds and Playwright Chromium installation run `node scripts/check-clinic-queue.cjs --engagement --browser`. Omit --browser for SQL-only verification. The synthetic setup applies the migration twice and exercises the actual Express routers and permission queries. It checks consultation linkage, reminder preview, opt-out, duplicate suppression, patient ownership, rating eligibility, missed visits, stale edits, contact outcomes and task handoff. Chromium exercises both panels at 390 and 1280 pixels against the same disposable database.

The fixture replaces authentication, audit persistence and the client transport. It does not run a production worker. Before rollout, verify real account role changes, simultaneous operators on PostgreSQL, the scheduler and notification bell, an Expo device, backup restoration and Pi response times under expected load.
