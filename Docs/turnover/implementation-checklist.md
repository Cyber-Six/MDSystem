# MDSystem implementation checklist

Reviewed against revision `9393f168` on 27 December 2026. A check means the described capability is in the repository. Site acceptance is tracked separately.

## Implemented

- [x] Structured logging, audit events and security feed delivery controls
- [x] Backup and recovery tooling, restore procedures and handover checks
- [x] Clinic queue and patient engagement follow-up workflows
- [x] Production configuration checks, deployment procedures and rollback guide
- [x] Urgent Health Chat requests, triage, acknowledgement and staff alerts
- [x] Search Patient timeline with additional activity and links to source tabs
- [x] Dashboard Action Center with approvals, urgent chats, waiting patients and due follow-ups
- [x] Data Quality scans for unfinished visits, linked medicine quantities and missing stored document originals
- [x] Finding assignment, release, rescan and optional scheduling, disabled by default
- [x] Campus service targets and elapsed-time reports for queue waits and urgent chat acknowledgement
- [x] Manual access reviews with grant snapshots and change detection
- [x] Operator-entered backup, integrity check and restore drill results
- [x] Audit freshness and MDSoc delivery counters
- [x] Read-only comparison of up to 500 numeric directory identifiers

See the [staff operations guide](../development/staff-workflow-roadmap.md) for navigation, scope and recorded local test results.

## Further development

- [ ] Agree on field ownership and conflict handling before building live institutional synchronization.
- [ ] Add automatic backup freshness and restore evidence to the recovery screen.
- [ ] Add staffed hours and holiday calendars to service reporting.
- [ ] Schedule recurring access reviews and reminders.
- [ ] Build and validate the separate MDSoc deployment.

## Turnover

- [ ] Confirm which further enhancements the receiving team requires for acceptance.
- [ ] Verify configuration, migrations, permissions, monitoring and rollback against the [production handover guide](../operations/production-handover.md).
- [ ] Complete or formally disposition [site checks S1 through S10](site-verification.md), including mobile testing, campus isolation, user acceptance and an off-device restore.
- [ ] Regenerate published PDF manuals from the updated Markdown and verify the release package.
- [ ] Record evidence, owners, accepted risks and receiving-team sign-off.
