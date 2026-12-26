# Rollback, restoration and reopening

## Decide which failure you have

A bad application release with intact data may permit a rollback to a known compatible image. Missing or damaged records, mismatched media or an incompatible schema require a recovery decision with the database owner. Replacing a container cannot recover lost data.

## Roll back a software release

1. Confirm the decision owner. Pause automated adoption and affected writes. Capture the deployed revision, failure timing and last good state.
2. Verify compatibility with the current schema and existing encrypted data. Restore the approved previous image and matching configuration using the site's release procedure. Keep audit history intact.
3. Repeat the original failing operation with a synthetic fixture, then the access and service checks. Confirm the rollout mechanism will not immediately reapply the failed version.

## Recover data on a replacement host

Use the restricted recovery procedure. Recover the selected full snapshot into private staging. Prepare an empty compatible PostgreSQL 17 database and media volume. Keep outbound delivery, scheduled changes and optional export disabled. Restore the matched dump and media, ownership and grants. Confirm key custody and schema state.

Check record counts, attachment readback, issuer access, sign-in and branch isolation. Plan session invalidation and reconcile pending delivery. Preserve the original system while preventing concurrent writes to both deployments.

## Reopen deliberately

The clinical lead reconciles downtime records, including medicines already handed out and documents already issued. The operator checks queues for duplicate work. The release owner records approval before switching traffic. Restore integrations in a controlled order and watch the first real service cycles.

Record recovery time, data-loss interval, unresolved exceptions and follow-up owner. Securely dispose of temporary plaintext recovery material under the approved site process.

See [release rollback](../operations/production-handover.md), [isolated restore](../operations/recovery.md) and [downtime reconciliation](support.md).

## Screen guide · Check the replacement before reopening

![Keep competing writers stopped](../assets/screenshots/maintainer/annotated/confirm-target.png)

1 Check revision. 2 Review changes. 3 Confirm host context. 4 Verify the replacement project. 5 Match services. Have the database owner verify schema and media continuity.

![After approved rollback or restoration](../assets/screenshots/maintainer/annotated/shift-health.png)

1 Check services. 2 Verify compatible images. 3 Check disk. 4 Review load. Repeat the failed operation in isolation and reconcile downtime activity before release authorization.
