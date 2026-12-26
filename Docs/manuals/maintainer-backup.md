# Backups and restore drills

## Know what the backup protects

The Pi recovery tool captures a PostgreSQL dump and shared media into one encrypted off-device snapshot. Redis, database roles, runtime configuration, deployment state, image artifacts and secret material require separate recovery arrangements. Confirm their owners and retrieval procedures.

Database and media capture is sequential. For a coordinated point, block new writes, drain in-flight work and pause scheduled and external writers. Keep PostgreSQL and the patient container available for capture. Check the result before resuming work.

## Check the recovery chain

Use the trusted Linux deployment account with its approved recovery environment loaded. Verify the intended project, host labels and repository before running commands from the release root. Keep private staging on encrypted storage.

- `systemctl --user list-timers mdsystem-recovery@backup.timer` shows the planned timer. Check the last actual outcome separately.
- `python3 -B scripts/raspy/recovery.py status` inspects backup status. Compare the latest successful point with the site's maximum acceptable data loss.
- `python3 -B scripts/raspy/recovery.py list` identifies the intended snapshot. Store its full ID in the restricted recovery record.
- `python3 -B scripts/raspy/recovery.py check` runs the repository check. Confirm capacity and timing before a resource-intensive check.

## Prove recoverability

On an isolated drill host, substitute the complete selected snapshot ID in `python3 -B scripts/raspy/recovery.py drill --snapshot FULL_64_HEX_ID`. Check the reported file, hash, archive and database restore results. Verify temporary resources were cleaned up.

A successful drill is only part of acceptance. Exercise an isolated application restore, check a sample attachment, an old signed document, branch restrictions and worker readiness. Measure elapsed time and lost-work interval. Escalate missed objectives and repeat the drill after correction.

See [recovery prerequisites and procedures](../operations/recovery.md).

## Screen guide · Verify recovery readiness

![Trusted Pi recovery environment](../assets/screenshots/maintainer/annotated/snapshot-status.png)

1 Inspect the timer. 2 Verify the last successful point against the permitted loss interval. 3 Select the matched snapshot. Keep its full ID restricted.

![Isolated drill host only](../assets/screenshots/maintainer/annotated/restore-drill.png)

1 Check repository integrity after confirming capacity. 2 Substitute the complete selected ID. Check hashes, archive, database restore and cleanup. Verify application and media separately.
