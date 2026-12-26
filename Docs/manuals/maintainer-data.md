# PostgreSQL, Redis and storage

## When both portals slow down or fail

1. Confirm the active Compose project and use `docker compose ps --all`. Look for an unhealthy dependency, crash loop or unexpected recreation. Review available disk, memory and recent changes before restarting anything.
2. Check the PostgreSQL readiness signal. From a POSIX host shell use `docker compose exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`. Accepting connections establishes basic readiness. It does not validate application permissions or schema compatibility.
3. For connection exhaustion, ask the database owner to inspect active connections, waits and blocked transactions. Compare the timing with exports, scheduled jobs or a release. Preserve evidence before terminating work.
4. Redis health uses an authenticated ping. If unhealthy, check service logs, storage pressure and whether the application and Redis credentials were updated together. Check memory limits and persistence failures. Do not clear keys to restore availability.

## Missing column, missing table or empty lists

Check the deployed revision, connected database and mounted volumes against the approved inventory. An empty list can also reflect a filter or denied access. A newly created project may point at empty storage. Stop writes if the data source is uncertain.

For a schema mismatch, compare the failed operation against the migration manifest. Rehearse the missing change on a disposable copy before any authorized live upgrade. Restarting the API cannot create a missing column.

## Confirm recovery

Use a synthetic account for a permitted read and a controlled reversible change in the test environment. Verify the other portal sees it. Check connection errors, login refresh, queue movement and worker reports after the fix. Ask the database owner to confirm that production data and volume identity are correct.

See [data and migration ownership](../architecture/data-and-migrations.md) and [runtime configuration](../../compose.yaml).

## Screen guide · Check PostgreSQL and Redis

![POSIX host shell](../assets/screenshots/maintainer/annotated/storage-readiness.png)

1 Review both health signals, including the authenticated Redis check. 2 Verify PostgreSQL accepts connections. 3 Read dependency logs. Escalate schema or storage discrepancies before writes.
