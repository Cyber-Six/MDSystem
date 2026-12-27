# MDSystem production handover · Milestone 4

**Decision pending.** This release adds [security monitoring](../security/security-monitoring.md), production socket origin checks, bounded Docker logs, configuration review and deployment verification. Collection, export and new database correlation fields are opt-in. MDSoc can be developed separately against the v1 contract while MDSystem continues to receive releases. Production acceptance requires evidence from the target site.

See the [turnover checklist](../turnover/README.md) for receipt, training and the [current local results](../turnover/issues.md).

## Before the maintenance window

1. Name a release owner, DBA, clinical approver, privacy lead and on-call backup. Record the change window, approved commit and image digest, previous digest, data-loss and downtime limits, rollback authority and restricted evidence location. Keep credentials in the site vault. Verify the incoming operators can access it and remove obsolete access after transfer.
2. Require the [release workflow](../../.github/workflows/raspy-release.yml) to pass for the chosen revision, including disposable core E2E and ARM64 verification. Review skipped cases, dependencies, unresolved findings, local customizations and migration order. Confirm DNS, TLS renewal, clock sync, host updates and firewall exposure. Restrict PostgreSQL and Redis to the private network.
3. On a trusted Node 22 machine run `npm run check:production` from the release root or `npm run check:production -- /secure/path/runtime.env`. Use the intended environment. Shell settings take precedence for this offline check. Verify effective Compose and build settings separately without printing secrets. Resolve every block and document warning decisions. The check cannot verify secret randomness, certificates, actual container settings or delivery.
4. Use production mode, independent generated secrets, loopback publishing behind the approved proxy, minimal trusted proxy ranges and exact HTTPS origins for both portals. Disable bootstrap and test switches. Confirm reCAPTCHA keys match the frontend build if enabled. Review access lifetimes on web and mobile. Require privileged users to enroll MFA and test recovery. Escrow existing TOTP encryption material securely before any change. Blind replacement can lock users out.
5. Follow [recovery](recovery.md) for off-device backup, integrity check and isolated drill. Record snapshot ID in restricted evidence, age, actual recovery time, lost-work interval and media reconciliation. Confirm independent failure notification and a second operator's recovery access. Never point drills at production. Pause scheduled changes and take a fresh verified backup before the upgrade.

## Upgrade on the Pi

The [Pi puller](raspy-pull.md) pauses on migration or base Compose changes. Stop its timer, confirm the intended project, review the new configuration and stage the verified release manually. Under the change window, quiesce writers and workers while leaving PostgreSQL available. Keep optional export stopped. Fresh Compose installations run migrations in schema-init. Existing initialized volumes skip it. Never reset a volume to force migrations.

For an existing site already on milestones 1 to 3, confirm scheduler, system status, queue and engagement migrations are present. Use the release migration procedure once. If applying manually from the release root, the incremental command is

```sh
docker compose exec -T postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < schemas/migrations/20261223_document_lifecycle.psql
docker compose exec -T postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < schemas/migrations/20261222_security_feed.psql
docker compose exec -T postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < schemas/migrations/20261227_healthchat_priority.psql
docker compose exec -T postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < schemas/migrations/20261227_operations.psql
```

The migration is transactional with a five-second lock timeout. On failure stop and review blockers before retrying. Older sites must apply earlier prerequisites in the order in compose.yaml. Keep SECURITY_CORRELATION_ENABLED=false until migration verification. Enable it only with privacy approval and an independent LOG_CORRELATION_KEY of at least 32 characters. Recreate both APIs and workers with the reviewed image and configuration. Docker log defaults are 10m per file and three files per container, configurable with DOCKER_LOG_SIZE and DOCKER_LOG_FILES. Budget separately for database growth, application files, media, snapshots and staging.

## Acceptance before reopening

After at least two 30-second reporting cycles, check the running image digests, health checks and recent service status. Run the following from the intended Compose project.

```sh
docker compose ps
docker compose exec -T postgres sh -ec 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < scripts/raspy/verify-handover.psql
```

The read-only check verifies the urgent Health Chat columns, restrictions table and schedule entry, selected tables and columns, six active triggers, scheduler heartbeat, four recent snapshots and exporter health if enabled. It fails on missing or stale snapshots. Check dependency states and errors in the staff status view separately. Inspect counter increases and verify receiver delivery if applicable. Follow [optional export](../security/soc-integration.md) only after separate approval.

| Required evidence | Responsible owner | Result, date and restricted reference |
| --- | --- | --- |
| CI, signed-off image digest, target configuration and migration | Release owner | Pending |
| TLS, proxy, browser socket origin, native socket login, logout and revocation, MFA and role restrictions | Security lead | Pending |
| Synthetic patient and staff sign-in, appointments, [queue](../features/clinic-queue.md), [follow-ups](../features/patient-engagement.md), notifications and email | Clinic and QA | Pending |
| Record access restrictions, consultation, dispensing, document issuance and Health Chat attachments | Clinical lead | Pending |
| Backup and recovery drill within approved limits, successful reboot, timer and alert delivery | DBA and operations | Pending |
| Pi peak-load test with representative synthetic concurrency, latency, CPU temperature, memory, storage headroom, database connections and worker backlog | Operations | Pending |
| Data retention, [coverage gaps](../security/logging-gaps.md), export decision, incident tabletop and escalation contacts | Privacy and security | Pending |
| Previous release rollback rehearsal, support ownership and final go or hold decision | Release and clinical owners | Pending |

Use disposable QA for state-changing scenarios. On the live site use approved non-destructive probes. Compare measured load with site-approved limits and record the maximum tested concurrency. Check power interruption recovery on a spare host. Keep dashboards and labs off the Pi. A passing CI run provides no Pi capacity guarantee.

## Rollback and transfer

Hold reopening for failed access controls, stale workers, unreconciled records, missed recovery objectives or unacceptable latency. Follow the [incident plan](../security/incident-response-plan.md) for disclosure or outage. Stop optional export, disable collection and correlation, restore the previous verified image and configuration, then repeat acceptance checks. Leave the additive schema in place for compatible previous versions. Never drop audit data as a rollback step. For data damage, isolate writers and follow the approved recovery cutover with clinical reconciliation.

After approval, adopt the healthy release and resume the timer per [Pi deployment](raspy-pull.md). Monitor the first scheduled jobs and backup, verify the next alert test and record unresolved issues with owners and due dates. Hand over the repository, revision, runbooks, vault access, support roster and decision record. Changes to the wire contract require review by both repositories.

## Historical implementation checks

The implementation run used synthetic fixtures and local portals. Re-run on the actual release revision.

- `npm test -- --silent` and `npm run test:coverage -- --silent` passed 3,129 tests with 21 skipped. Aggregate line coverage was 47.55%. Jest warned about project-level thresholds. Root thresholds apply to the combined run.
- `npm run build:assets`, `mds-mobile/node_modules/.bin/tsc -p mds-mobile --noEmit` and the local Playwright smoke project passed. The smoke suite covered 20 cases.
- `node --test scripts/check-production.test.js scripts/deploy-pi-qa.test.js` passed 15 checks. `python -B -m unittest discover -s scripts/raspy -p 'test_*.py'` passed 32 simulated operations tests.
- With @electric-sql/pglite 0.6.4 available via NODE_PATH, `node scripts/check-security-feed.cjs` passed migration replay, rollback, restricted role, retry, filtering, missing source, expiry, overflow, acknowledgement and worker freshness cases. `node scripts/check-clinic-queue.cjs --engagement --browser` and `node scripts/check-clinic-queue-ui.cjs` passed at 390 and 1280 pixels.
- `docker compose --env-file .env.example -f compose.yaml -f compose.security.yaml --profile security config --quiet` passed with synthetic required settings and SOC_ENV_FILE pointing at the sample. This validates configuration only. The local development environment failed the production check. No target deployment, live receiver, physical restore or external alert was exercised.
