# Electronic Medical Record (EMR) - Patient Endpoint

## Live review status

After a staff ticket decision commits, the medical EMR resolver emits the
patient-scoped `record:statusInvalidated` socket event without record details,
independently of notification preferences. Patient web and mobile re-read the
authorized credential and ticket status when this event arrives or the socket
reconnects. While an unverified patient waits for review, both clients also
recheck every 30 seconds while active and when returning to the app. Web loads
revision prefill before opening the initial revision form and avoids reapplying
it during the same revision, so reconnects do not replace edits. Optional
notification, email, and push delivery remain on their existing channels.

## Record catalog administration

Open **Management > System > System Catalog**. **Document Catalog** manages document labels, **Student Catalog** manages school programs, and **Record Catalog** manages allergens, vaccines, hospitalization conditions, operations, medications, and oral appliances. The staff server exposes `/documents/service-catalogs/:kind` for listing and creation and `/documents/service-catalogs/:kind/:id` for renaming and deletion. Each operation requires the corresponding staff permission for both campuses. Deletion is rejected when a database foreign key references the entry. Patient forms can search the vaccine catalog and add missing vaccines through the patient EMR catalog mutation. Other patient-facing custom-choice workflows remain available. Renaming an entry changes its displayed name wherever that shared entry is used.

**Employee Catalog** manages searchable departments and positions. Employee profiles return the catalog IDs and display labels, and older clients can still submit their existing text fields. The department is required in employee forms and the position is optional.

In **Record Catalog**, staff can change validation status or appliance activation. For duplicate terms, use [alias review](role-management.md#catalog-review). A second staff member reviews the proposed mapping. The [former transfer route](../../Backend/routes/documents/document/document-staff.js) returns HTTP 410. See the [review handler](../../Backend/routes/documents/document/catalog-review.js) for permission and validation checks.

Service Management catalog creation, renaming, status changes and deletion are recorded in `SystemAuditLog` under `DOCUMENT_MANAGEMENT` with the staff actor and catalog details. The audit write and catalog change share a transaction; a failed audit rolls back the change. Document-label creation, editing, and deletion use the same transaction pattern. Staff activity logs can be viewed from role management for the acting staff account.

## OB-GYN form fields

Student and employee initial forms, their requested revisions, and the mobile
record form no longer collect or display Menarche Year/Age or Pads Per Day.
The initial and mobile submission builders ignore these values in restored
legacy drafts. Last menstrual period, menstruation duration, and dysmenorrhea
remain in those forms. Web update forms and their revisions already omit the
two retired fields; staff record views have no dedicated fields for them either.

The shared `/emr/patient` and `/emr/medical` schema and SQL writer store only
`lastMenstrualPeriod`, `hasDysmenorrhea`, and general `notes` alongside the
`ObGynHistory` record ID. The configured initial SQL schema has no separate
menarche or pads columns. Duration is still encoded as `Duration: N days` in
notes. No database migration or historical-note deletion is needed for this
form change. Existing notes can still contain the retired values and remain
available to staff; older installed clients can also send them as free text.
The configured local database refused the read-only metadata connection, so
its running schema was not independently verified.

## Initial patient submission and failure diagnosis

Admission and discharge dates are optional in the student and employee web
initial forms. The shared EMR schema and hospitalization writer accept null
admission dates. Apply
[`20261205_emr_hospitalization_admission_optional.psql`](../../schemas/migrations/20261205_emr_hospitalization_admission_optional.psql)
to existing databases before deploying the updated EMR API and patient web.
Fresh app setup, disposable E2E setup, and Pi QA deployments apply the migration.

Operation and dental procedure dates are optional in the student and employee
initial forms and Record Update on the patient website. Before deploying the
updated API and website to an existing database, apply
[`20261207_emr_operation_date_optional.psql`](../../schemas/migrations/20261207_emr_operation_date_optional.psql)
and verify that
[`20261205_emr_dental_procedure_month.psql`](../../schemas/migrations/20261205_emr_dental_procedure_month.psql)
has already been applied. Fresh Compose setup, disposable E2E setup, and Pi QA
deployments apply both migrations.

The active patient intake uses two GraphQL endpoints. The patient server mounts
`/profile/patient` and `/emr/patient`, plus the medical and staff EMR endpoints.
The staff server mounts `/profile/medical`, `/emr/medical`, and `/staff/emr`.
Check the [mounts](../../Backend/routes/emr/graphql.js), [schema](../../Backend/routes/emr/schema.graphql) and [patient resolver](../../Backend/routes/emr/resolvers/patient/patient-resolver.js) for the current contract.

1. `initial-medical-record-form.jsx` calls `createInitialMedicalRecord` in
   `mds-patient/src/services/emr-service.js`. Personal fields and the identifier
   go first to `createInitialPersonalRecord` at `/profile/patient`.
2. The patient profile resolver checks authentication, Unverified credentials,
   existing personal/EMR revision state, and the email-derived branch. Its
   transaction inserts a Pending `UsersPersonalLog` (or updates the existing
   revision log), upserts `UsersPersonal` branch/identifier, and commits.
   An insert/upsert failure rolls back; the public GraphQL error masks the
   underlying error logged by `_PersonalRecordLog` or `_UserBranchIdentifier`.
   This happens before ticket resolution, photo staging, or the EMR batch.
3. After personal setup, web resolves/creates the EMR ticket and stages photos,
   fetches catalogs, then sends one serial GraphQL mutation at `/emr/patient`.
   `createMedicalHistory` and `createImmunizationProfile` enforce ticket ownership,
   scope, and editable status, then call the shared mutation wrapper and anchors.
   Each anchor inserts only `id`. Readback selects the anchor ID and ticket
   metadata explicitly. Child rows store conditions/relationships and
   vaccine IDs/dates/doses. After every section succeeds, web sends
   `submitUpdateTicket` in a separate request. GraphQL can continue after a
   nullable mutation field fails, so submitting in the section batch could
   submit stale revision data after an earlier write failed. Completeness
   validation remains mandatory.

MedicalHistory and Immunization no longer store profile-level notes. Current
web/mobile submissions, prefill, staff review, and history readback omit them.
For installed mobile clients, optional legacy input fields remain accepted and
ignored; deprecated output fields always resolve to null. Other profile, child,
and ticket notes retain their existing behavior. Catalog-backed custom choices
remain child records. Old profile notes and free text carried only in those
retired fields are no longer saved or displayed; existing database columns and
values, where present, are not deleted. Do not apply the historical profile-notes
migration for this fix; the disposable E2E harness no longer installs it.

A separate local schema defect was confirmed: `UsersPersonalLog_id_fkey` targets
the independently generated log `id` instead of owner `user_id`. When there is
no credential with the generated log ID, PostgreSQL raises `23503`. The original
incident logs were unavailable, so the screenshot alone cannot identify that
incident's exact underlying exception. The defect was reproduced using synthetic
tables with the inspected constraint definition.

The personal-log constraint remains unchanged. No database repair or migration
is included or authorized. An application workaround that forces log IDs to match
user IDs would break independent log history and repeat submissions; it is not
used. The personal-record failure therefore remains unresolved at the schema
level under the no-database-changes constraint.

Run `node scripts/test-initial-record-db.js` for the synthetic PostgreSQL
regression using the already-local `postgres:17-bookworm` image. It captures
the application's SQL, starts a disposable container without network, published
ports, or mounts, and reads no `.env`. It checks the original foreign-key
and notes failures, notes-free inserts, and unchanged completeness. Unit tests additionally cover GraphQL
masking/rollback, mobile compatibility, submission ordering, and client payloads.

A synthetic browser/device submission followed by staff review/readback is
still needed in the intended test environment. Capture only the PostgreSQL
code, table, and constraint from any remaining personal-record failure. The
generic client message does not identify the failing SQL operation.

On 2026-11-28, 183 tests passed across 18 Jest suites and 36 Node diagnostics
passed. An earlier disposable PostgreSQL run reproduced `23503` and verified
notes-free completeness. The latest application checks were:

```powershell
npm.cmd test -- --selectProjects backend patient staff mobile --runTestsByPath `
  Backend/routes/emr/query/anchor.test.js `
  Backend/routes/emr/wrapper/mutation.test.js `
  Backend/routes/emr/wrapper/query.test.js `
  Backend/routes/emr/retired-profile-notes.test.js `
  Backend/routes/profile/resolvers/patient/initial-personal-record.test.js `
  Backend/routes/profile/resolvers/patient/patient-resolver.test.js `
  Backend/routes/profile/resolvers/wrapper/wrapper.test.js `
  Backend/routes/emr/graphql.test.js `
  Backend/routes/emr/resolvers/patient/mutation.test.js `
  Backend/routes/emr/resolvers/record-validator.test.js `
  mds-patient/src/services/initial-submission.test.js `
  mds-patient/src/modules/record-forms/update-record/__tests__/update-record-service.test.js `
  mds-patient/src/modules/record-forms/initial-record/medical/initial-medical-record-form.test.js `
  mds-patient/src/modules/record-forms/initial-record/review-components.test.js `
  mds-mobile/src/__tests__/emrServiceEmployeeProfile.test.ts `
  mds-mobile/src/__tests__/initialRecordFormValidation.test.ts `
  mds-staff/src/modules/pending-requests/patient-record-service.test.js `
  mds-staff/src/modules/search-patient/patient-record-data.test.js --silent
node --test e2e/staff-records/*.test.js e2e/custom-choices/workflow-readback.test.js scripts/apply-employee-category-migration.test.js
git -c core.safecrlf=false diff --check
```
