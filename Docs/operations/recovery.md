# Logging and recovery on the Pi

## Application logs

Both Express servers assign a new X-Request-Id on each HTTP request. Winston adds requestId and service within that request. A scheduler run has a requestId and runId. Email producers log email.queued with a jobId and pass the requestId to BullMQ. The worker carries that ID on its processing events. Older jobs still run without a request ID. Use jobId for stalled events. HTTP status alone cannot indicate whether a GraphQL operation succeeded.

Set application variables in the existing runtime environment and recreate the affected processes.

| Variable | Default | Behavior |
| --- | --- | --- |
| LOG_FORMAT | json | Set text for human-readable console logs |
| LOG_LEVEL | info | Winston severity threshold |
| LOG_HTTP | false | Set true for completion status and duration, including aborted requests |
| LOG_FILE_ENABLED | true outside tests | Set false for console-only containers |
| LOGGER_DIR | logs | Private writable directory per process. The patient Compose service overrides this path |
| LOG_FILE_MB | 10 | Per-file rotation threshold, 1 to 1024 MiB |
| LOG_FILE_COUNT | 5 | File count limit, 1 to 100 |
| LOG_CORRELATION_KEY | unset | Independent random secret of at least 32 characters, shared across API replicas |

An authenticated request with a signed session anchor and configured key receives a pseudonymous loginRef. Key rotation breaks continuity by design. Do not reuse JWT secrets. This does not change database audit rows, cover all Socket.IO messages or export logs externally. Use distinct file directories for co-located processes. Configure Docker or journald retention separately. Existing dated files require a separate retention review.

Use constant event names and allowlisted fields. The logger filters sensitive field names, email-like strings, bearer strings and query values. Free text, library output, console calls and failed BullMQ jobs need independent review. Restrict prior logs and verify their retention before connecting a collector. Verify correlation using synthetic mail, including a delivery failure. Check that no message contents or verification codes appear.

## Host prerequisites

Use Linux with Python 3.11+, Docker Compose, restic with JSON support, the local postgres:17-bookworm image and a systemd user manager. Run as the trusted Pi deployment user. Keep Docker access and storage credentials outside the web applications. The tool shares .deploy/pull.lock with the release puller. Leave the existing pre-release backup in place and manage its local retention separately.

1. Choose a dedicated off-device [restic repository](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) per deployment. Configure a separate recovery credential and escrow the repository password independently. Verify storage availability and the actual destination before initializing an empty repository. The script never initializes repositories.
2. Use a private encrypted staging filesystem outside the checkout. Temporary dumps and recovered sets are plaintext. Allow space for a database dump, media archive, restic cache and the extra restored database during drills. Keep a mode 0700 staging directory and a mode 0600 password file.
3. Copy scripts/raspy/recovery.env.example to ~/.config/mdsystem/recovery.env with mode 0600. Replace all paths and labels. Use shell-compatible assignments without substitutions for the commands below. Keep these credentials out of the application's .env. BACKUP_HOST and BACKUP_PROJECT must be stable lowercase labels. The latter selects the Compose project. Keep the original labels for recovery on a replacement machine.
4. Run from the repository root. Test first on a disposable deployment with synthetic media and data. Use the same account and environment for each command.

```sh
set -a
. "$HOME/.config/mdsystem/recovery.env"
set +a
python3 -B scripts/raspy/recovery.py backup
python3 -B scripts/raspy/recovery.py list
python3 -B scripts/raspy/recovery.py status
python3 -B scripts/raspy/recovery.py check
python3 -B scripts/raspy/recovery.py drill --snapshot FULL_64_HEX_ID
```

The backup estimates required disk space plus BACKUP_FREE_MB, validates the PostgreSQL archive index, reads the media tar and uploads both with SHA-256 checksums in one encrypted snapshot. Restic receives the staging directory as its working directory. The script rejects links and special files inside media. Only the shared /app/media volume and application database are included. Redis, deploy state, database roles, configuration, secrets and image artifacts require separate recovery planning. Invalidate sessions and reconcile pending email jobs after a disaster.

**Consistency**. Database and media are captured sequentially. For a coordinated recovery point, block new writes upstream, drain in-flight requests and background work, pause external writers and scheduler maintenance, and keep PostgreSQL and the patient container available to Compose exec until capture completes. Resume writers after checking the outcome. Automatic online copies can have mismatched attachments. Use storage snapshots or a coordinated maintenance window if that risk is unacceptable.

## Scheduling and failure notification

The supplied timer runs every four hours in host local time. The unit expects the checkout at ~/srv/source/MDSystem. Adjust WorkingDirectory for other hosts. Install after a successful isolated drill.

```sh
mkdir -p "$HOME/.config/systemd/user"
install -m 0644 scripts/raspy/mdsystem-recovery@.service.in "$HOME/.config/systemd/user/mdsystem-recovery@.service"
install -m 0644 scripts/raspy/mdsystem-recovery@backup.timer "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now mdsystem-recovery@backup.timer
systemctl --user list-timers mdsystem-recovery@backup.timer
journalctl --user -u mdsystem-recovery@backup.service
```

Ensure the user manager runs after logout and reboot. Change OnCalendar in the installed timer and reload and restart it to tune frequency. Leave headroom for capture duration and retries. The service retries failures after five minutes with a three-start hourly limit. Run status independently and alert on a nonzero exit, missing heartbeat or service failure through the site's monitor. BACKUP_MAX_AGE_MIN defaults to 300. The host emits JSON outcomes and stages. No external notifications are sent automatically. Schedule repository checks separately because check reads all data and holds the deployment lock. Avoid overlap with releases.

Use retention to preview the IDs that would be forgotten. Defaults keep 14 daily, 8 weekly and 6 monthly points by host and tag. Tune BACKUP_KEEP_DAILY, BACKUP_KEEP_WEEKLY and BACKUP_KEEP_MONTHLY independently. Review [restic retention semantics](https://restic.readthedocs.io/en/stable/060_forget.html). Only set BACKUP_APPLY_RETENTION=true for an authorized retention run after verifying the destination, scope and recovery evidence. No automatic prune is performed. Budget separate storage maintenance.

## Recovery drill and cutover

1. Select the full ID from list. Use check and drill on an isolated host. The drill verifies the file set, manifest, hashes and media archive, restores SQL into a new network-isolated container and checks for public tables. It removes that container and its anonymous volume on normal exit or handled failure. Check for abandoned mds-drill containers and private staging folders after hard interruptions.
2. For a real recovery, run the following on an isolated replacement host with the original source labels. The command returns a new directory name under BACKUP_WORK_DIR. It cannot overwrite live data.

```sh
python3 -B scripts/raspy/recovery.py recover --snapshot FULL_64_HEX_ID
```

3. Provision an empty matching PostgreSQL 17 database and empty media volume on the replacement deployment. Keep the apps, outbound notifications and scheduler disabled. Restore postgres.dump with pg_restore --exit-on-error --no-owner --no-privileges as the intended owner. Extract media.tar.gz into the empty volume with tar --no-same-owner and verify ownership. Reapply any required grants. Use the matching application release and review schema initialization and migration state before startup.
4. Verify record counts, sample attachment readback under the intended permissions, branch isolation, login, queues and worker health. Record backup age, actual restore time, operator, snapshot ID and outcome. Obtain operational sign-off before switching traffic. Preserve the original system for rollback and prevent concurrent writes to both deployments. Remove temporary plaintext copies under the site's retention procedure.

No live restore, automatic failover, staff portal controls or recovery-time guarantee is provided. The four-hour schedule is a starting setting. Measure data loss and recovery time in drills before committing to a service target.

## Milestone 1 verification

- `npm.cmd run test:backend -- --silent` passed 1,987 tests, with 21 skipped. A synthetic Winston check linked an HTTP completion and email job by request ID and verified payload filtering.
- `python -B -m unittest discover -s scripts/raspy -p 'test_*.py'` passed 32 tests. Recovery tests simulate external tools, including unavailable space, invalid snapshots, stale backups and failed restores.
- Release evidence still needed includes real restic and PostgreSQL recovery on Linux, systemd scheduling after reboot, off-device failure alerts and an attachment reconciliation drill. No live deployment changes were made.

## Milestone 4 monitoring

See [security architecture](../security/security-monitoring.md) and [production acceptance](production-handover.md). Optional request and session references apply only to new writes using the shared helpers after migration and opt-in. Existing audit records remain unchanged. Backup status and restore drills require independent monitoring. Keep the exporter disabled on recovery copies.
