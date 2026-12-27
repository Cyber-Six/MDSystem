# Scheduled work and monitoring

## Urgent Health Chat review

The **Escalate urgent Health Chats** timer starts disabled. Configure it for staffed hours in Manila time and set how many minutes an urgent ticket can wait before the queue marks it overdue and sends one reminder. Verify campus coverage and check the Health Chat queue when beginning a shift.

The scheduler marks a request overdue before publishing the reminder. A Redis outage can leave the flag visible without a live alert. Check both API connections, the queue and campus handoff after an outage. Do not assume the reminder will retry.

## When a job did not run

1. Ask the authorized administrator to check System Schedules, the worker heartbeat and Run history. Confirm the job, clinic, enabled state, due time in Manila and applicable trigger. Separate a future schedule from a failed run.
2. Check `docker compose ps --all scheduler` and the scheduler logs. Match runId to the expected action. A running container can be waiting for its PostgreSQL lock or unable to reach the database.
3. Compare the scheduler, staff API and staff website revisions. An unsupported schedule can be blocked and disabled when due. Review the recorded reason before an administrator replaces it.
4. If a run started, check its outcome and actual affected records before considering another execution. A partial external delivery can survive a failure. Do not repeat deletions or mass notifications to test the worker.

## Patient access remains paused

A maintenance window is checked against database time. The patient gate can remain active even while the scheduler is down. Read /info/maintenance on the patient origin and ask the authorized owner to check for overlapping windows. Confirm the approved end time before any change.

## Optional security monitoring

Check the deployment inventory first. The ordinary stack can run without the security-exporter overlay. If export is approved and enabled, check worker freshness, backlog age, receiver acknowledgement and rejected deliveries. A quiet feed can mean a failed collector or filter. Use the approved synthetic signal to verify end-to-end receipt.

Keep export disabled on unapproved targets and isolated restores. Escalate unaccounted gaps or exposure to the security owner. Host access, proxy events and backup failures need independent monitoring.

See [schedules](../operations/scheduler.md), [exporter procedures](../security/soc-integration.md) and [monitoring gaps](../security/logging-gaps.md).

## Screen guide · Trace a missed job

![Administrator-assisted check](../assets/screenshots/admin/annotated/jobs.png)

1 Open System Schedules. 2 Inspect recurring timing. 3 Check one-time work. 4 Compare Run history with the expected Manila time. Confirm actual effects before retrying.

![Correlate with the deployment](../assets/screenshots/maintainer/annotated/trace-logs.png)

1 Check the API operation. 2 Match runId in scheduler logs or jobId for mail. 3 Check dependency failures. Preserve only sanitized references in the handoff.
