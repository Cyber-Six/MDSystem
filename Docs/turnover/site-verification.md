# Site verification backlog

No target environment has been accepted by this review. The receiving team should assign a named owner, priority and retest date to each applicable item. Record sanitized evidence in the controlled release record.

## Clinical and mobile

- S1 / QA. The [staff-record report](../archive/reports/staff-record-test-results.md) lacks complete deployed decisions. Verify a dedicated reviewer, original submission evidence, revision, resubmission and staff readback. A skipped path does not establish success.
- S2 / Database owner. For [custom choices](../archive/reports/custom-choice-investigation.md), verify the employee category migration on both an existing database copy and a fresh disposable install. Run student and employee intake and update through review. A pending initial record blocks the update case.
- S3 / Mobile QA. Reproduce the [iPhone 15 intake delay](../archive/reports/beta-batch-1.md) on a physical device. Check failed photo staging, restored drafts, retry and exactly one completed submission.
- S4 / Product owner. Confirm appointment history excludes staff notes. Decide whether browser-local notice history meets requirements. The automation inbox covers only its own events. Cross-device history for every notice remains a separate scope decision.

## Security and operations

- S5 / Security. Retest login, verification, lock, refresh, logout and cross-process session revocation with the deployed Redis adapter. Compare the [authentication review](../archive/reviews/authentication-review.md) with current configuration.
- S6 / Administrators. Compare assigned templates with the [action catalog](../../Backend/services/authorization/actions.json). Exercise permitted and denied actions across campuses. The [privilege review](../archive/reviews/staff-privilege-review.md) includes proposals, not proof of rollout.
- S7 / Operations. Review [monitoring gaps](../security/logging-gaps.md). Prove backup restoration, off-device alerts, retained history, rollback, capacity and any enabled export with synthetic evidence.

- S8 / Clinic QA and operations. Verify urgent Health Chat on a migrated installation. Exercise requests, staff acknowledgement, campus-restricted alerts and reminders, and patient access restrictions. Verify native mobile and browser behavior. Assign backup coverage, confirm staffed hours, and agree on acknowledgement targets before enabling the escalation schedule.

- S9 / Staff QA. Verify the Timeline on patients with existing records and on an empty record. Compare dates and source links, switch between patient tabs, and test restricted records with a limited-role account. Compare Action Center counts and destinations for staff in different campuses.

- S10 / Operations. Test two campuses and a restricted role. Check the data quality scan against known discrepancies, review assignment races, compare service intervals and targets, verify grant changes reopen access reviews, compare directory counts and reconcile recovery entries with independent evidence.

## Closure rule

For each item record the affected build, target, expected outcome, actual result, evidence location, reviewer and date. Keep blocked, deferred, accepted risk and passed distinct. Update the [production checklist](../operations/production-handover.md) only after site verification.
