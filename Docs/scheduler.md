# Service schedules

Open **Management > Service Management > System Schedules** with a medical administrator account.
Each system job has at most one schedule. Add a job from the built-in list, choose its trigger and save.
To run a paused task, resume it first. Deleting a schedule preserves execution and change history.

- **Timer** accepts five numeric cron fields in Asia/Manila. For example, `0 6 * * 1` runs on Monday at 6 AM.
- **Manual** waits for Run now. Run now also works for timed and dependent jobs.
- **After success** queues work after a successful source execution, including manual runs. Cycles are rejected.
- **After failure** runs an alert check when the selected source fails. The alert condition must also match.
- **Stock change** queues low-stock or expiry evaluation when a medicine entity or batch changes. Changes in a rolled-back transaction do not queue work. For expiry, use a daily timer so time alone can trigger an alert.

Editing or pausing clears pending requests. A running job can finish. Repeated pending triggers coalesce.
Timed, event-triggered, and manual-only schedules have separate views. Enabled system jobs offer **Run now** when no run is queued or active. **Execution history** refreshes every ten seconds and shows up to 100 runs matching the selected task and trigger. The trigger filter describes what started each run, including manual runs of timed and event-triggered tasks.
A missing heartbeat can also mean the worker is busy with a long job. Check scheduler container logs
and execution history before retrying an interrupted job. Configuration changes are stored in schedule_change.

## Patient account schedules

Medical administrators can open **Timed schedules** and choose **Semester Inactivation** or **Account Deletion**. Enter a future Manila date and time, review the impact, and confirm. Each schedule runs once. Additional dates or scopes can be scheduled separately. Use **System Jobs** for recurring timers.

- Semester Inactivation applies to students, employees, or both in the selected branch or department. The preview shows today's counts. The worker checks the scope again on the run date and preserves locked accounts.
- Account Deletion permanently removes explicitly selected patients who are still locked or have been inactive for more than a year. Search for locked patients by name, email, or ID. The worker skips missing or newly ineligible accounts and reports the counts in Execution history.
- Edit, pause, resume, or cancel a schedule before the worker claims it. A paused schedule whose time has passed needs a new future date to resume. An enabled schedule that comes due during downtime runs once after the worker returns. A failed run requires a new schedule after review.
- The worker checks the authorizing administrator's access at execution. The account operations have no **Run now** action.

## In-app automations

Choose **Add schedule** and a **Notify** task. Set a threshold and choose **Preview recipients** to see how many new notices a run would create now, without sending anything. Saving a manual rule leaves it waiting for **Run now**. No alert rules are enabled by the migration.

| Task | Initial threshold | Suggested trigger |
| --- | --- | --- |
| Appointment reminder | 1 Manila calendar day before a scheduled visit without an arrival | Daily at 6 AM |
| Pending appointment requests | 24 hours waiting, today or later | Hourly |
| Low stock | 10 available units or fewer per clinic and item, excluding expired batches | Stock change |
| Medicine expiry | Stock remaining in expired batches or batches expiring within 30 days | Daily at 6 AM |
| Media storage warning | 80% of the media filesystem used | After the storage check succeeds |
| Scheduled task failure | One or more failed runs in the past hour | Every 15 minutes or after a selected task fails |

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

For a manual rollout, use the updated checkout in the intended Compose project directory. Back up the database first. If notification additions were already installed, only the scheduler migration needs to be reapplied. This adds the trigger settings to existing schedules without resetting them.

```sh
docker compose exec -T postgres sh -ec 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < schemas/migrations/20261215_scheduler.psql
```

Deploy the new application image and recreate the patient, staff and scheduler services together. Confirm the worker heartbeat in Schedules, then preview a manual alert before enabling timed runs. The Pi QA deploy workflow applies both SQL files automatically.
