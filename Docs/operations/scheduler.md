# Service schedules

## Data quality

**Check data quality** runs the [three reconciliation checks](../development/staff-workflow-roadmap.md) for both campuses. The recurring job starts disabled with a daily 06:00 Manila schedule. Review the interval before enabling. Inspect findings and scan history in **Management > Data Quality**.

## Expired staff documents

After applying `20261223_document_lifecycle.psql`, an administrator can configure **Remove expired staff PDFs** in recurring schedules under **Administrative**. The job starts disabled. Set the clinic's approved retention period in whole years (1–100), review the schedule, then enable it. The initial schedule runs at 03:00 Manila time on the first of each month.

Retention starts at the earlier of QR expiry and document expiry. Revocation does not start the clock. Each run permanently clears up to 1,000 eligible encrypted PDFs, oldest expiry first. The issuance record, digest, verification status, clinical data and audit events remain. Patient uploads and backups are outside the job's scope.

Open **Management > System > System Schedules** with a medical administrator account.
**Recurring schedules** lists actions that can repeat. Filter by category or search by name or description. Select an action to see how it works and its latest result. Edit the interval in Manila time and use the switch to pause or enable it. Pausing allows a running task to finish. Existing custom intervals are preserved until changed.

**One-time jobs** lets you choose an action and select **New job**. Set a future date and time or select **Immediately**. A one-time job can run while the recurring schedule is paused. Changes to its alert threshold apply only to that job. Pause, edit or delete pending jobs here. If a paused job missed its start, set a future time before resuming it. For an active maintenance window, edit the end time or pause the window to restore access early.

**Run history** includes both recurring and one-time runs. Filter by action, trigger, outcome and inclusive Manila dates. Choose Recurring schedules or One-time jobs to separate the two. Manual runs only shows immediate requests. The event filter retains historical results. Legacy event and manual-only entries migrate to paused timers. Review their repeat settings before enabling them again.

**Record module activity** saves the preceding 15 minutes of recorded operations for Management → System → System Status → Module Activity. It runs every five minutes by default. Editing or pausing the schedule changes when the displayed summary is captured. The report shows the capture time.

## Categories and timing

Recurring schedules and One-time jobs default to **Group by category**. Each heading counts the matching entries. Choose a category to narrow the list and the one-time action picker. For a flat list choose **By action name** or **By start time**. Run history stays newest first.

| Category | Recurring only | One-time only | Either |
| --- | --- | --- | --- |
| Patient care | Expire old appointment requests, close inactive chats, send reminders, alert on pending requests | None | None |
| Inventory | None | None | Check medicine expiry, low stock alert, medicine expiry alert |
| Administrative | Delete inactive accounts by rule | Deactivate accounts for semester, delete selected accounts | None |
| Technical | Check document files, clear temporary uploads, clear expired notices, record module activity, low storage alert, failed job alert | Pause patient access | Check storage space, check email delivery |

The staff server and scheduler worker use the same timing rules in Backend/services/scheduler/policy.js. Deploy both with the staff UI. No schema change is required for these categories. Review existing schedules before rollout. Incompatible jobs appear as blocked. Pause outdated timers or cancel pending jobs and create a supported replacement. If a blocked job becomes due, the worker disables it and records the reason as a failed run without performing the action.

## Downtime Maintenance

Medical administrators can set a start and end in Manila time or run a copy immediately with an end time. Patient HTTP access is blocked from the start through the instant before the end, including login. Existing patient sockets disconnect within the polling interval. Patient web and mobile check the status every five seconds. The staff portal remains available. Overlapping windows keep patient access paused until the last active window ends. Disable an active window to end it early. The database determines access even when the scheduler worker is offline.

## Patient account schedules

Review the eligible accounts or current match count, then select **Schedule permanent deletion** for a deletion schedule. The count can change before execution. The worker checks eligibility again at run time.

Medical administrators can schedule **Deactivate accounts for semester** and **Delete selected accounts** as one-time jobs. Use **Delete inactive accounts** for recurring deletion. Review the impact and confirm before saving. Account Deletion checks both periods at execution. Only inactive patients who have exceeded the inactivity period and have no successful patient login in the second period qualify. Both periods default to 12 months. Never-signed-in accounts must be at least as old as the second period. Existing inactive accounts start their inactivity clock at migration. Reactivation resets it. An older recurring selection must be replaced with inactivity rules or scheduled as a new one-time job.

- Semester Inactivation applies to students, employees, or both in the selected branch or department. The preview shows today's counts. The worker checks the scope again on the run date and preserves locked accounts.
- Delete selected accounts permanently removes explicitly selected patients who are still locked or have been inactive for more than a year. Search for locked patients by name, email, or ID. The worker skips missing or newly ineligible accounts and reports the counts in Run history.
- The worker verifies the authorizing administrator at execution. One-time deletion selections are reduced to a count when claimed.

## In-app automations

Edit an alert or reminder and choose **Preview recipients** to see how many notices would be created now. No alert rules are enabled by default.

| Task | Initial threshold | Suggested trigger |
| --- | --- | --- |
| Clinic follow-up | Unanswered tasks due today or tomorrow | Daily at 6 AM |
| Appointment reminder | 1 Manila calendar day before a scheduled visit without an arrival | Daily at 6 AM |
| Pending appointment requests | 24 hours waiting, today or later | Hourly |
| Low stock | 10 available units or fewer per clinic and item, excluding expired batches | Hourly |
| Medicine expiry | Stock remaining in expired batches or batches expiring within 30 days | Daily at 6 AM |
| Media storage warning | 80% of the media filesystem used | Every 15 minutes |
| Scheduled task failure | One or more failed runs in the past hour | Every 15 minutes |

Appointment reminders go to the patient once per appointment and date. [Patient Engagement](../features/patient-engagement.md) reminders use a separate task and due date key. The follow-up schedule starts paused and needs the engagement migration. Other rules send one notice per administrator per rule per Manila day. Clinical checks use the administrator's assigned branch. System checks apply to all active administrators. The worker respects module and global web preferences. Matching notifications stay in PostgreSQL even when the browser is closed. The web bells retrieve the latest 50 automated notices every minute while visible and on tab return. Read, unread and delete actions apply across devices. Other web notifications retain their existing browser storage. No email or push is sent by these rules.

## Deployment

For an existing database apply [notification additions](../../schemas/MDSystem_additionals.sql) and reapply [the migration](../../schemas/migrations/20261215_scheduler.psql)
before starting the new application containers. Fresh Compose initialization and Pi QA deployment include it.
Use the same image revision for both servers and the scheduler. Pi pull deployments require manual adoption
for Compose and migration changes. No database reset is needed. Outside Docker, run
`npm --prefix Backend run scheduler` alongside the servers with the same database, Redis and media settings.
Allow at least two PostgreSQL pool connections in the worker.

The migration seeds seven jobs due immediately. Review older appointments before first startup.
Past Manila dates with Pending status and no arrival become Expired with a system audit entry.
Past Scheduled appointments without attendance become NoShow with a system audit entry. The default job runs every 15 minutes. Its first run also closes older unattended bookings.
Inventory, disk and email checks report counts in execution history. They do not send alerts.
Notification history purge is opt-in and requires the function in MDSystem_additionals.sql.

One worker holds a PostgreSQL session lock and checks for work every five seconds when idle.
Missed timer intervals result in one catch-up run. An interrupted execution is marked failed on restart.
The worker shares media with the portals. It requires no Docker socket, host ports or host backup access.
Host backups and restore verification are separate operational tasks.

### Raspberry Pi 5 with Docker Compose

For a manual rollout, use the updated checkout in the intended Compose project directory. Back up the database first. If notification additions were already installed, only the scheduler migration needs to be reapplied. This installs permanent job entries and retires legacy event triggers. Apply it before starting the updated patient server.

```sh
docker compose exec -T postgres sh -ec 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < schemas/migrations/20261215_scheduler.psql
```

Deploy the new application image and recreate the patient, staff and scheduler services together. Confirm the worker heartbeat in Schedules, then preview a manual alert before enabling timed runs. The Pi QA deploy workflow applies both SQL files automatically.
