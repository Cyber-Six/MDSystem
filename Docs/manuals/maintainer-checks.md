# Daily checks and shift handoff

## At the start of a shift

1. Confirm the target and check the prior shift's incidents, maintenance windows and pending changes. Compare the deployed revision with the approved release record.
2. Run `docker compose ps --all`. Expect patient, staff, scheduler and email-worker to be running on a standard enabled installation. PostgreSQL and Redis should report healthy. A completed one-shot schema-init may be absent or exited successfully.
3. Run `docker compose images` and compare application images to the release record. Confirm the deployed digest or revision through the release tooling when tags are reused.
4. Check both portal origins from the approved network. Use an authorized test account for an authenticated read. A home page alone checks only part of the service.
5. Review worker progress, oldest unresolved failures, host disk and memory, database capacity, certificate expiry and backup freshness. On Linux, `df -h` and `docker stats --no-stream` give quick local snapshots. Compare them with the site's normal range.

## Read System Status

If granted access, open Management, System, System Status. Otherwise ask the application administrator for the relevant signals. Check the last reports from both APIs and both workers. A report older than 90 seconds can appear as stale. Verify a stale report against the actual process and its database connection.

A hidden browser tab pauses polling. Refresh rereads recorded information. The page cannot restart a service. If the staff API or database is down, use independent host monitoring.

## Maintenance rhythm

After a release, verify the first scheduled run and next backup. At each agreed review, check restore evidence, storage growth, pending dependency fixes and renewal ownership. Escalate missed backups before the approved data-loss interval is exceeded.

At handoff record the site, time zone, release, exceptions, last good backup, action owner and next check. See [System Status](../operations/system-status.md).

## Screen guide · Open the shift

![Confirmed Linux deployment](../assets/screenshots/maintainer/annotated/shift-health.png)

1 Inspect all service states. 2 Compare images with the approved release. 3 Check disk capacity. 4 Compare resource use to baseline. Check the backup separately.

![Staff portal with permission](../assets/screenshots/admin/annotated/health.png)

1 Open Management / System / System Status. 2 Refresh. 3 Inspect Services & Integrations. Confirm signals older than 90 seconds on the host.
