# Data ownership and migration handoff

Use this map when tracing a discrepancy or preparing a restore. The receiving DBA should compare the approved baseline, installed catalog and release migrations before signing off. The repository contains incremental SQL. A complete column dictionary depends on the externally supplied database.

## Record ownership

| Domain | Representative records | Reconciliation check |
| --- | --- | --- |
| Identity and profile | `UserCredentials`, `UsersPersonal`, `UsersPersonalLog` | Compare sign-in status, profile branch, requested change and review outcome. [Patient intake](../features/patient-emr.md) |
| Preferences and notices | `UsersPreferences`, `NotificationHistory`, browser-local history and Redis delivery state | Check the correct portal, user, branch and channel. [Notifications](../features/notifications.md) |
| Medical and dental history | `VitalSigns`, `DentalRecord`, `ToothPlacement` and reference catalogs | Match the reviewed ticket and effective record. Check older records with optional dates. [Staff EMR](../features/staff-emr.md) |
| Appointments and queue | Booking, attendance, queue ticket, follow-up task | Confirm the link for a booked visit. A walk-in can have no booking. Compare Manila dates. [Queue](../features/clinic-queue.md) |
| Medicine | `MedicineRequestLog`, `MedicineRequestEntity`, `MedicineTransactionLog`, `MedicineEntity`, `MedicineBatch` | Match the approved request to the completed issue and actual batch allocations. [Inventory](../features/medical-inventory.md) |
| Documents | `rawDocumentTag`, `patientRawDocument`, staged media, issued originals and `document_status_event` | Compare requested and submitted IDs, availability of the original, issuer, verification deadline and revocation state. [Documents](../features/patient-documents.md) |
| Audit and security | `SystemAuditLog`, application logs and optional exported signals | Reconcile an approved synthetic action across its source, audit entry and enabled monitoring channels. [Coverage limits](../security/logging-gaps.md) |

## Fresh installation versus upgrade

1. Inventory the baseline schema, post-build setup and startup files by approved version and custody location. See [Docker initialization](../operations/docker.md). Keep SQL containing private records out of the repository.
2. Inspect [Compose](../../compose.yaml) and the selected release procedure. The schema initializer exits when its initialization marker exists. A restart does not establish migration completion. Never delete a marker or reset a database to perform an upgrade.
3. Compare the source and destination schema to the [migration files](../../schemas/migrations/). Distinguish alternative SQL and psql packaging, prerequisites and retired changes. Do not run the directory as a blanket script. Check the [employee-category migration](../../schemas/migrations/20261015_employee_category_other.psql) explicitly on old databases.
4. Rehearse with a disposable copy. Preserve a matched backup and document the rollback point. Test previously saved records and new writes, staff decisions, downloads, stock movement and audit readback. Check both portals and mobile.
5. In the restricted change record capture source and target revision, migration identifier, checksum, execution order, operator, timestamp, result, verification and recovery reference. Update [custody](../turnover/assets.md) and [acceptance](../turnover/test-record.md).

The [recovery procedure](../operations/recovery.md) covers isolated restoration. Keep outbound providers disabled during a rehearsal.
