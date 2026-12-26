# Optional security exporter

Leave collection off until there is an approved HTTPS receiver and an owner for alerts. Use the normal clinic stack without the overlay in the meantime. Test with a disposable QA project first. Never ship production secrets or data to a lab.

## Prepare

1. Apply [the handover migration](../operations/production-handover.md). The control row defaults to disabled. There is no backfill. If the app uses a separate database writer, verify it can read control, use security_feed_number, insert/select/update security_feed and increment overwritten in control. Check PostgreSQL warnings and synthetic counts.
2. Have the DBA create an independent login named mds_feed with no inherited privileges, ownership or administrative rights. Set its password privately. Run [the grant script](../../scripts/raspy/grant-security-feed.psql) as owner in the selected database. Review public grants and verify the role cannot read source tables. A custom role needs matching grants.
3. Copy [the sample](../../scripts/raspy/security.env.example) into .deploy/security.env with directory mode 0700 and file mode 0600. Use raw unquoted values and Compose supporting raw env_file. Set SOC_ENV_FILE in the launcher to override the path. Keep credentials out of the main environment, build arguments, shell history and rendered Compose output. Limit Docker access.
4. Configure SOC_SITE as a stable non-identifying label. SOC_ENDPOINT must use HTTPS without user information, query or fragment. Restrict egress to the approved destination. Provision a random bearer SOC_TOKEN of 24 to 1024 printable non-space ASCII characters. SOC_DB_USER and SOC_DB_PASSWORD are required at runtime. Optional SOC_ACTOR_KEY needs at least 32 characters.

| Setting | Default | Accepted values |
| --- | --- | --- |
| SOC_CATEGORIES | all | Comma-separated [categories](security-event-schema.md) |
| SOC_MIN_SEVERITY | info | info, warning, high |
| SOC_BATCH_SIZE | 100 | 1 to 500 |
| SOC_INTERVAL_SECONDS | 15 | 1 to 3600 |
| SOC_TIMEOUT_SECONDS | 8 | 1 to 60 |
| SOC_MAX_RETRY_SECONDS | larger of 600 and interval | interval to 86400 |
| SOC_RETENTION_HOURS | 24 | 1 to 720 |

## Start and verify

Use the reviewed image tag and the same Compose project as the clinic. With the existing database running, execute from the repository root on Linux.

```sh
feed() {
  docker compose -f compose.yaml -f compose.security.yaml --profile security "$@"
}
feed config --quiet
feed run --rm --no-deps security-exporter --check
feed run --rm --no-deps security-exporter --status
feed up -d --no-deps security-exporter
```

Check mode only validates delivery settings. Status reads database counters. Enable with the following SQL as the owner after checking that pending is zero, the receiver is ready and the worker heartbeat is current.

```sql
UPDATE security_feed_control SET enabled=true WHERE singleton;
```

Run a synthetic workflow and confirm receiver acceptance and an increasing delivered counter using `feed run --rm --no-deps security-exporter --status`. Rehearse downtime and duplicate receipt. Failure retains a batch with exponential retry up to the cap. Network timeouts, redirects and non-2xx responses count as failure. No guarantee of exactly-once delivery exists.

## Capacity and shutdown

Only one worker may hold the database lock. Each cycle sends at most one batch, then sleeps. Compare observed peak event rate against batch size divided by interval plus processing time. Adjust the default 10,000 slots between 100 and 1,000,000 using the control capacity column only while disabled and drained. Sequence gaps and rollbacks can cause earlier slot replacement. The worker expires up to 1,000 old references per cycle even when disabled. Filtering happens at delivery. Changing a filter affects pending records.

Alert independently on stale heartbeat, rising failures, late oldest records, increased expired, overwritten or missing counts, or absent canaries. Review filtered totals against approved policy. The handover check assumes a heartbeat within three minutes. Adjust the check and alerts together for longer polling intervals.

For shutdown, set `UPDATE security_feed_control SET enabled=false WHERE singleton` and run `feed stop security-exporter`. An in-flight send may finish. For suspected disclosure revoke receiver credentials and block egress immediately. Retained entries may send on reactivation. Review pending rows and obtain approval before any disposal. The Pi puller manages the four application containers. Recreate the optional exporter separately with the reviewed image on each upgrade or rollback.
