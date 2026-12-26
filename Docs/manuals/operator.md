# Operator runbook

## Bring up a replacement environment

1. Record the exact release and approved target. Start with a separate host or project, database, Redis instance and media volume. Disable outbound email, push, schedules and exports until the isolation checks pass.
2. Follow the Docker guide for the supplied baseline and supplemental SQL. Review the release migrations against existing schema state. For a restore, follow the isolated recovery procedure instead of initializing over existing data.
3. Run `npm run check:env` from the root against the intended configuration. Confirm host paths, writable storage, public origins, proxy settings, service dependencies and application keys. Keep configuration values out of the handoff record.
4. Start the release services in the documented order. Verify both portal builds, authenticated API calls, socket connections, email worker and enabled job runners. Confirm the mobile build points to the intended patient API.

## Daily checks

Review System Status and monitor freshness. Check service restarts, disk and media space, database connections, Redis health, job backlog, last backup and alert delivery. Compare with the site's agreed thresholds. Record deviations and ownership.

For a failed request, correlate the request ID across application logs. Check GraphQL errors and worker job IDs separately. Verify a job's last outcome before retrying. Treat missing monitoring data as an investigation item.

## Release and recovery

Before upgrading, capture a matched backup, current image digest, migration inventory and rollback decision point. Verify the previous release can read the resulting schema or plan an isolated restore. Never use a QA database reset as a production upgrade.

During a failure, pause affected writes through the approved downtime process. Preserve diagnostic evidence. Reconcile queued work and new records before switching back. Resume delivery only after checking for duplicate jobs and obtaining clinic approval.

Use the [Docker guide](../operations/docker.md), [production handover](../operations/production-handover.md) and [recovery procedure](../operations/recovery.md) for exact environment commands.
