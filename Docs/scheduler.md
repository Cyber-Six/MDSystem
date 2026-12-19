# Service schedules

Open **Management > Service Management > System Schedules** with a medical administrator account.
**Time-based schedules** lists permanent jobs. Edit the repeat interval in Manila time and use the switch to pause or enable a timer. A running task can finish. Click a timer to read how it works. Permanent timers cannot be deleted. Existing custom schedules keep their timing until edited.

**Capture module activity** saves the preceding 15 minutes of recorded operations for Management → Service Management → System Status → Module Activity. It runs every five minutes by default. Editing or pausing the schedule changes when the displayed summary is captured. The report shows the capture time.

**Run now** creates an independent copy of a job. Choose **Immediately** or **At a set time**. A manual request works even when the base timer is paused. Scheduled Jobs shows pending copies and active maintenance windows. Disable a copy to prevent execution. Resume it before its start time. Edit a pending copy to change its time or settings. Delete cancels just that copy. For an active maintenance window, edit the end time or delete the window to end it early.

**Execution history** includes copies. Filter by task, trigger, outcome and inclusive Manila dates. Browse older runs with Next or Previous and choose 10, 25, 50 or 100 rows per page. The event filter retains historical results. Legacy event and manual-only entries migrate to paused timers. Review and configure their repeat settings before enabling them again.

## Downtime Maintenance

Medical administrators can set a start and end in Manila time or run a copy immediately with an end time. Patient HTTP access is blocked from the start through the instant before the end, including login. Existing patient sockets disconnect within the polling interval. Patient web and mobile check the status every five seconds. The staff portal remains available. Overlapping windows keep patient access paused until the last active window ends. Disable an active window to end it early. The database determines access even when the scheduler worker is offline.

## Patient account schedules

Medical administrators can edit recurring timers for **Semester Inactivation** and **Account Deletion** or create one-time copies. Review the impact and confirm before saving. Account Deletion checks both periods at execution. Only inactive patients who have exceeded the inactivity period and have no successful patient login in the second period qualify. Both periods default to 12 months. Never-signed-in accounts must be at least as old as the second period. Existing inactive accounts start their inactivity clock at migration. Reactivation resets it. Older explicit selections retain their original behavior until replaced.

- Semester Inactivation applies to students, employees, or both in the selected branch or department. The preview shows today's counts. The worker checks the scope again on the run date and preserves locked accounts.
- Account Deletion permanently removes explicitly selected patients who are still locked or have been inactive for more than a year. Search for locked patients by name, email, or ID. The worker skips missing or newly ineligible accounts and reports the counts in Execution history.
- The worker verifies the authorizing administrator at execution. One-time deletion selections are reduced to a count when claimed.

## In-app automations

Edit a **Notify** job and choose **Preview recipients** to see how many notices would be created now. No alert rules are enabled by default.

| Task | Initial threshold | Suggested trigger |
| --- | --- | --- |
| Appointment reminder | 1 Manila calendar day before a scheduled visit without an arrival | Daily at 6 AM |
| Pending appointment requests | 24 hours waiting, today or later | Hourly |
| Low stock | 10 available units or fewer per clinic and item, excluding expired batches | Hourly |
| Medicine expiry | Stock remaining in expired batches or batches expiring within 30 days | Daily at 6 AM |
| Media storage warning | 80% of the media filesystem used | Every 15 minutes |
| Scheduled task failure | One or more failed runs in the past hour | Every 15 minutes |

Reminders go to the patient once per appointment and date. Other rules send one notice per administrator per rule per Manila day. Clinical checks use the administrator's assigned branch. System checks apply to all active administrators. The worker respects module and global web preferences. Matching notifications stay in PostgreSQL even when the browser is closed. The web bells retrieve the latest 50 automated notices every minute while visible and on tab return. Read, unread and delete actions apply across devices. Other web notifications retain their existing browser storage. No email or push is sent by these rules.

## Deployment

For an existing database apply [notification additions](../schemas/MDSystem_additionals.sql) and reapply [the migration](../schemas/migrations/20261215_scheduler.psql)
before starting the new application containers. Fresh Compose initialization and Pi QA deployment include it.
Use the same image revision for both servers and the scheduler. Pi pull deployments require manual adoption
for Compose and migration changes. No database reset is needed. Outside Docker, run
`npm --prefix Backend run scheduler` alongside the servers with the same database, Redis and media settings.
Allow at least two PostgreSQL pool connections in the worker.

The migration seeds seven jobs due immediately. Review older appointments before first startup.
Past Manila dates with Pending status and no arrival become Expired with a system audit entry.
Past Scheduled appointments without attendance remain Scheduled and show a potential no-show flag.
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
