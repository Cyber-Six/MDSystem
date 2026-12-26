# MDSystem role manuals

Edition **26 December 2026** · [Publication history](../editions.md)

Choose your role. Each PDF has a linked contents page and bookmarks. The [turnover handbook](../turnover/handbook.pdf) is the shorter handoff edition.

## Technical maintainer manual

[Download the maintainer PDF](maintainer-manual.pdf) · Operating, diagnosing and recovering the MDSystem services.

1. [Technical maintenance responsibilities](maintainer-scope.md)
2. [Environment and access](maintainer-environment.md)
3. [Follow a request through the system](maintainer-runtime.md)
4. [Daily checks and shift handoff](maintainer-checks.md)
5. [Incident triage](maintainer-triage.md)
6. [Logs and request tracing](maintainer-logs.md)
7. [Portal, proxy and mobile failures](maintainer-portals.md)
8. [Sign-in and permission failures](maintainer-access.md)
9. [PostgreSQL, Redis and storage](maintainer-data.md)
10. [Email, notifications and live updates](maintainer-delivery.md)
11. [Scheduled work and monitoring](maintainer-schedules.md)
12. [Uploads, documents and reports](maintainer-files.md)
13. [Reproduce and test a defect](maintainer-development.md)
14. [Release and configuration changes](maintainer-release.md)
15. [Fresh installation or upgrade?](maintainer-schema.md)
16. [Backups and restore drills](maintainer-backup.md)
17. [Rollback, restoration and reopening](maintainer-rollback.md)
18. [Maintenance and incident record](maintainer-handoff.md)

## Patient manual

[Download the patient PDF](patient-manual.pdf) · Using your account, visiting the clinic and following up.

1. [Find your way around](patient-access.md)
2. [Registration and sign-in](patient-sign-in.md)
3. [Submit your first health record](patient.md)
4. [Update or correct a record](patient-records.md)
5. [Book, attend and follow up](patient-appointments.md)
6. [Visits and clinic services](patient-services.md)
7. [Request and collect medicine](patient-medicine.md)
8. [Submit and retrieve documents](patient-files.md)
9. [Chat, notices and announcements](patient-communication.md)
10. [Settings and account recovery](patient-settings.md)
11. [Mobile guide](mobile.md)

## Staff manual

[Download the staff PDF](staff-manual.pdf) · Daily clinical work and the permissions each task requires.

1. [What your account can do](staff-access.md)
2. [Front desk and record review](staff.md)
3. [Patient search and clinical records](staff-records.md)
4. [Schedules, bookings and recalls](staff-bookings.md)
5. [Clinical and dispensing staff](clinical.md)
6. [Consultations and signed documents](staff-encounters.md)
7. [Inventory and medicine release](staff-stock.md)
8. [Conversations and notices](staff-messages.md)
9. [Reports and delegated management](staff-reports.md)
10. [Workflow and status guide](workflows.md)
11. [Support and downtime](support.md)

## Administrator manual

[Download the administrator PDF](administrator-manual.pdf) · Managing access, system oversight and transfer of authority.

1. [Where administrator authority applies](admin-authority.md)
2. [Staff account lifecycle](admin-staff.md)
3. [Build and review role templates](admin-roles.md)
4. [Example access assignments](admin-examples.md)
5. [Patient accounts and sign-ins](admin-patients.md)
6. [Catalogs, schedules and diagnostics](admin-system.md)
7. [Transfer administrator authority](admin-transfer.md)
8. [Verify the handoff and resolve errors](admin-after-transfer.md)
9. [Authority handoff record](admin-checklist.md)
10. [Support and downtime](support.md)

## Quick guides and operations

Print the [role sheets](../README.md#school-clinic-turnover) or use the [screen library](../assets/screenshots/README.md) for teaching.

- [Administrator guide](administrator.md)
- [Operator runbook](operator.md)

## Permission reference

The staff and administrator manuals include the [action catalog](../../Backend/services/authorization/actions.json) with the [role editor descriptions](../../mds-staff/src/modules/role-management/permission-manual.json). Actual access depends on assignments, branch, record status and operation-specific checks. See [role management](../features/role-management.md) and [local verification results](../turnover/issues.md).
