# Go-live and cutover checklist
School clinic · Release owner and clinical lead · Complete one controlled copy per site

Site / campus __________________   Environment __________________   Window (Manila) __________________

Release / digest __________________   Schema __________________   Last good backup __________________

## Before opening the semester
- [ ] Record academic year and term. Reconcile the approved student, faculty and school staff lists by campus and identifier. Check duplicate, missing and inactive accounts. Resolve exceptions with the administrator.
- [ ] Verify a student and employee can reach the correct intake or approved record state. Review outstanding records, clinician assignments, role limits and branch denials.
- [ ] Confirm services, session capacity, exceptions and affected bookings. Reconcile starting inventory, pending requests and prior paper transactions. Publish portal addresses, clinic hours and support coverage.
- [ ] Review all eight production handover checks, privacy clearance, UAT evidence and outstanding issues. Confirm recovery objectives, a rehearsed restore and the last compatible release. Hold on unresolved clinical, access or recovery risk.

## At the cutover window
- [ ] Confirm production host, Compose project, image digest, database and media identity. Pause competing writers for a coordinated backup. Verify the encrypted off-device copy before resuming approved work.
- [ ] IT/MIS verifies both portal origins, authenticated reads, mobile origin, healthy PostgreSQL and Redis, API and worker reports, queue movement, certificates and storage. Confirm authorized delivery checks with isolated recipients.
- [ ] Clinical lead checks a permitted record, booking, document and stock balance. Confirm the release owner’s recorded approval before switching traffic. Watch the first worker runs and next backup.

## Day 1 rollback
1. On lost access, incorrect records, duplicate issues or a critical service failure, alert the release owner. Pause adoption and affected writes. Record time, impact and revision. Start the approved downtime register.
2. For intact data, restore the approved compatible image and configuration under release authority. For damage or a schema mismatch, preserve the original and involve the database owner for isolated recovery of matched data and media.
3. Retest the failure and allowed and denied access. Reconcile visits, medicines, documents and queues. Obtain recorded approval before reopening and watch for repeat failures.

## Decision record
[ ] Hold     [ ] Approved     [ ] Pending      Evidence / exception owner ______________________

Release approver / time ______________________     Next review ______________________

[Production handover](../operations/production-handover.md) · [Decision record](sign-off.md) · [Recovery](../manuals/maintainer-rollback.md)
