# System Status

Administrators can check audit freshness and MDSoc delivery counters under **Management > System > Integrations**. Record verified backup and restore results under **Management > System > Recovery**. See [staff operations](../development/staff-workflow-roadmap.md) for the distinction between reported and monitored results.

Open **Management > System > System Status** in the staff portal. The dashboard is read-only. Times use Asia/Manila. Errors and Security poll every 3 seconds, Overview every 10 seconds and other tabs every 30 seconds. Hidden tabs pause polling. Metric batches flush every 2 seconds when active. Heartbeats and scheduled snapshots keep their own cadence. Refresh rereads the last report without running jobs or contacting external providers.

## Access

Use **Role Management > Role Templates > System Management > System Status**. Administrators have access. Other staff need the Both branch scope on each required permission.

| Grant | Information |
| --- | --- |
| View system status | Overview, maintenance, transitions, service and module statistics |
| View error encounters | Grouped error codes, recovery signals and seven-day counts |
| View security findings | Runtime alerts, configuration warnings and 24-hour rejection counts |
| View runtime configuration | Approved effective settings and differences between processes |

The last three grants require the first. Removing overview in the editor removes dependent grants. Existing roles receive no new grants during migration. The staff API checks grants on every request under `/system-status`. No patient endpoint is added.

## Interpreting signals

Security groups events by process, module and signal for the current minute plus the preceding four minute buckets. Findings expire when counts fall below the local review thresholds. The [OWASP Top 10 (2025)](https://top10.owasp.org/2025/) supplies categories. These thresholds are starting points for review and may need tuning to local traffic.

| Observed signal | Threshold | Category |
| --- | ---: | --- |
| Access rejections including GraphQL authorization errors | 10 | A01, A07 for authentication |
| HTTP 429 responses | 5 | A06, A07 for authentication |
| Missing nosniff protection or GraphQL stack trace | 1 each | A02 |
| Missing or stale process report | Missing or over 90 seconds old | A09 |
| Unexpected exceptions | 3 | A10 |
| HTTP server or GraphQL failures | 5 per type | A10 |

These checks observe instrumented API routes inside Express. They cannot verify final proxy headers or identify individual actors. Configuration and runtime signals do not establish full OWASP coverage. Review dependency provenance, cryptography, injection defenses and integrity controls separately.

- Staff API, patient API, scheduler and email worker report every 30 seconds. The scheduler's existing loop heartbeat determines its availability. Reports older than 90 seconds are stale. Three successive failed checks indicate unavailability. Two successes clear an outage.
- Required service health and optional integrations are separate. Idle means no qualifying operations were recorded in the 15-minute window. It does not confirm availability. Operational requires recent success for activity-based checks. Unknown indicates missing or inconclusive monitoring data. At least 20 operations with 5% failures trigger degradation. An unresolved recent failure can show a warning earlier.
- Media capacity warns at 80% and degrades at 95%. The application checks volume access without reading patient files. Connection counts describe the staff socket server. Redis memory requires permission to run INFO. Email backlog counts waiting BullMQ jobs.
- Integration signals use observed operations. A successful API response does not guarantee downstream delivery. Recovery means a later success in the same source and module. Group references identify a telemetry bucket, not a request or patient.
- Rejections and throttling are grouped separately. High volume warrants review and does not establish an attack. Runtime checks cover selected application settings only. Host security, browser failures and reverse-proxy configuration need separate monitoring.
- Environment values come from an explicit allowlist. A configured value can originate in process settings or a loaded environment file. The dashboard cannot identify which file supplied it. Settings are captured at process start. Restart the affected service after changing configuration.

## Deployment and retention

For an existing Raspberry Pi Docker Compose database, run this in the updated checkout on the Pi. Use the project name for the intended database from the first command. Production and QA can share a host. The deployment workflows already include this migration.

```sh
docker compose ls
read -r -p "Existing Compose project: " project
node scripts/apply-system-status-migration.js "$project"
```

The command uses the container's configured database and user. It checks scheduler prerequisites and verifies the monitoring columns and four permission definitions in one transaction. It can be run again without resetting volumes or granting access to existing roles.

For manual SQL deployments, apply `schemas/migrations/20261219_system_status.psql` after the scheduler and staff action migrations. Compose schema initialization and the Pi deployment scripts include it. Deploy the two APIs and both workers together. Verify four fresh process reports, scheduler activity and access with a restricted account.

The current design expects one reporting instance of each process type. PostgreSQL stores the latest snapshot per source plus minute aggregates and service changes. The staff process removes history older than 30 days hourly. Aggregation uses bounded in-process counters. Restarts or unavailable storage can lose unflushed data. No request bodies, exception messages, credentials or user identifiers are collected by these tables.

If the staff server, database or authorization layer is down, the dashboard itself may be unreachable. Use independent infrastructure monitoring for full outages. No jobs are restarted, alerts sent or configuration changed by this page.
