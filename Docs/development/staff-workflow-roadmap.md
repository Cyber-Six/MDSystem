# Staff workflow and operations

## Deployment

Apply 20261227_operations.psql after 20261227_healthchat_priority.psql, the scheduler, document lifecycle, queue and engagement migrations. Fresh installations use Compose. For existing installations follow [production handover](../operations/production-handover.md). Recreate the staff API, staff web assets and scheduler together. Apply the migration before deploying the new staff API. For rollback disable the data quality job, return to the previous application revision and retain the additive tables for investigation.

The staff API mounts /operations. Management functions require an administrator within the requested campus. Performance requires analytics access to the selected campus. Each request rechecks the authorized locations. The UI uses Manila time for scans and recovery records.

## Staff workflows

- **Search Patient → Timeline** combines dated summaries from medical, dental, consultation, appointment and medicine tabs with permitted document issuance, queue entry, follow-up creation, chat closure and priority events. Open a source tab where offered. Each added event type returns up to 20 records. A failed source displays an availability notice. See [staff records](../features/staff-emr.md).
- **Dashboard → Action Center** includes waiting tickets today, open tasks due or overdue, and urgent open or ongoing chats awaiting acknowledgement. Counts refresh every minute. Check the linked workspaces for current assignments. See [dashboards](../features/dashboards.md).

## Management → Data Quality

Choose a campus and run a scan. Each scan takes a campus lock and publishes all results in one transaction. A failed scan leaves prior findings intact. To automate scans enable Check data quality under System Schedules. This recurring job checks both campuses and is disabled on installation. Review the schedule and run outside peak hours.

| Rule | What gets flagged | Investigation |
| --- | --- | --- |
| Visit | A prior-day queue ticket remains in a nonterminal state | Review the visit with clinic staff and reconcile attendance through the authorized workflow. |
| Inventory | The count of linked medicine units differs from transaction quantity for a transaction with linked batches all in the campus | Compare the transaction and batch movements. Transactions with no linked units or mixed campuses require separate investigation. |
| Document | A tracked active original has a null or empty encrypted payload | Investigate the issuance and recovery history. This check excludes intentionally removed and revoked copies. It does not verify filesystem attachments or cryptographic integrity. |

Use **Assign to me** to claim an open finding or **Release** to return it. The number identifies a source ticket, transaction or document. Links open the relevant workspace. Correct source data through authorized procedures and rescan. Findings that disappear resolve automatically. Recurrences reopen unassigned. The panel lists 50 open findings per page and the latest ten scan totals.

## Analytics → Service Performance

Choose a campus and a rolling 7, 30 or 90 days. The report groups by start time, uses elapsed minutes including nights and holidays, and shows median, p95 and counts within the current targets. The denominator for compliance is the number of nonnegative completed intervals. Compare that number to the total before interpreting the result.

- Queue wait runs from entry to first call. Cancelled tickets are excluded.
- Urgent chat runs from raising priority to acknowledgement. The migration imports timestamps still present and preserves subsequent priority episodes across clearing and re-raising. Earlier cleared episodes cannot be reconstructed. Chat location follows the patient’s current campus.

Administrators set one pair of reporting targets per campus in **Management → System → Service Targets**. Choose 1 to 1,440 minutes for each. Concurrent edits require a refresh. Clinicians should approve the thresholds. Urgent alerts use the separate scheduler configuration.

## Governance and resilience

- **Management → Staff & Roles → Access Reviews** shows staff ID, status, designation, authenticator enrollment, last successful login and role grants. Expand a row, review each grant and record Confirmed or Review required. A change in grants makes the review due again. Self-review is blocked. Change access separately in Staff Accounts.
- **Management → System → Recovery** records operator-reported backup, integrity check and restore drill results. Only enter completed checks. Verify evidence independently with [the recovery procedure](../operations/recovery.md). The log shows the latest 20 entries by recording time. Continue to monitor off-device alerts.
- **Management → System → Integrations** compares up to 500 numeric directory identifiers with local campus records. Use an institution-approved source. The comparison returns aggregate matches, missing identifiers, ambiguous matches and repeated inputs. It writes an audit count and makes no directory changes. The system-wide security panel reads audit freshness and MDSoc delivery counters. Configuration and credential rotation follow [SOC integration](../security/soc-integration.md).

## Verification and remaining work

Run node scripts/check-operations.cjs with the same PGlite dependency as the security feed drill. This exercises migration replay, transactions, scoped reads, denials, review, comparisons and urgency history with synthetic fixtures. Use the disposable core suite for authenticated access.

Site acceptance includes confirming thresholds, reviewing findings with real role holders, verifying campus isolation and completing an off-device restore. Staffed-hours calendars, institution-specific live connectors, recurring access-review reminders and automatic restic telemetry require additional implementation and site decisions.

## Local validation on 27 December 2026

- `npm test -- --silent --testTimeout=20000` passed 3,227 tests in 366 suites. Six suites and 21 tests were skipped.
- `npm run build:staff` completed with the existing Vite warning about NODE_ENV=test.
- `node scripts/e2e.js core` passed all six cases in disposable Docker. The administrator case includes the scan API, management reads, workspace navigation and tab persistence after reload.
- `node --test scripts/deploy-pi-qa.test.js scripts/readiness.test.js scripts/check-production.test.js` passed 21 checks including deployment order.
- `node scripts/check-operations.cjs` and `node scripts/check-security-feed.cjs` passed with PGlite 0.6.4. These drills use synthetic fixtures.

Record site results separately in the [site verification backlog](../turnover/site-verification.md).
