# Service health and recovery
School IT / MIS · Trusted deployment account · Confirm host, project and release root first

## Open the shift
![Service checks](../assets/screenshots/maintainer/annotated/shift-health.png)

1. Run `docker compose ps --all`. Check patient, staff, scheduler and email-worker plus healthy postgres and redis. A successful schema-init can exit.
2. Match `docker compose images` to the release record.
3. On Linux use `df -h` to check disk capacity.
4. Run `docker stats --no-stream`. Check both origins, authenticated reads, worker progress, certificate expiry and last good backup.

## Find the right logs
Use the restricted Compose project. Trace X-Request-Id to requestId, then jobId or runId. Keep raw logs local.

- `docker compose logs --since 15m --tail 100 patient staff`
- `docker compose logs --since 15m --tail 100 scheduler email-worker`
- `docker compose logs --since 15m --tail 60 postgres redis`

## Check dependencies
From a POSIX shell, verify PostgreSQL readiness with the container’s environment.

`docker compose exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`

Redis uses authenticated ping for health. Check memory, persistence and paired credentials when unhealthy. Never clear keys as a quick fix. Stop writes if the data source is uncertain.

## Protect the recovery point
On a configured Pi, run `python3 -B scripts/raspy/recovery.py status`. Escalate a missed backup before exceeding the loss target. Verify matched PostgreSQL and media in an isolated drill. Preserve keys and configuration separately.

## Decide whether to roll back
Pause adoption and affected writes. Record release and last good time. The release owner authorizes a compatible prior image and configuration for a bad release with intact data. For loss, schema conflict or mismatched files, involve the database owner. Recheck access, queues and downtime reconciliation before reopening.

## Escalation contacts
| Concern | Responsible contact · complete locally |
| --- | --- |
| Outage or release | Operator ____________   Release owner ____________ |
| Storage or downtime | Database owner ____________   Clinical lead ____________ |
| Disclosure or access | Privacy / security ____________   Administrator ____________ |

[Technical maintainer manual](../manuals/maintainer-manual.pdf)
