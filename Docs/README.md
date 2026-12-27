# MDSystem documentation

Choose a task below. Start with the [system context](architecture/system-context.md) for cross-portal changes or the [repository map](architecture/repository-map.md) to find a file. The [repository README](../README.md) introduces the product and local setup.

## Use the system or take over a deployment

Choose a complete PDF or browse the [manuals by chapter](manuals/README.md). Check [publication history](editions.md) for edition dates.

| Manual | What it covers |
| --- | --- |
| [Patient manual](manuals/patient-manual.pdf) | First sign-in, forms, visits, medicines, documents, chat, settings and mobile |
| [Staff manual](manuals/staff-manual.pdf) | Assigned tasks, clinic workflows, permitted actions and troubleshooting |
| [Technical maintainer manual](manuals/maintainer-manual.pdf) | Service diagnosis, deployment, PostgreSQL, Redis, scheduled work, backups, recovery and technical custody |
| [Administrator manual](manuals/administrator-manual.pdf) | Staff accounts, role design, patient access, service oversight and [transfer of authority](manuals/admin-transfer.md) |

Review the [local verification results](turnover/issues.md) and [site checks](turnover/site-verification.md) before training.

| Reader | Start here |
| --- | --- |
| Patient | [Register](manuals/patient-sign-in.md) · [First record](manuals/patient.md) · [Visits and services](manuals/patient-services.md) · [Mobile guide](manuals/mobile.md) |
| Clinic team | [Front desk and review](manuals/staff.md) · [Clinical and dispensing staff](manuals/clinical.md) · [Workflow and status guide](manuals/workflows.md) |
| Application administrator | [Accounts and management](manuals/administrator.md) · [Transfer of authority](manuals/admin-transfer.md) |
| Technical maintainer | [Responsibilities](manuals/maintainer-scope.md) · [Incident triage](manuals/maintainer-triage.md) · [Daily checks](manuals/maintainer-checks.md) · [Operator quick guide](manuals/operator.md) · [Downtime](manuals/support.md) |
| Receiving team | [Turnover checklist](turnover/README.md) · [Asset custody](turnover/assets.md) · [Training and acceptance](turnover/acceptance.md) · [Test record](turnover/test-record.md) · [Sign-off](turnover/sign-off.md) |
| Release reviewer | [Open issues and local results](turnover/issues.md) · [Site verification backlog](turnover/site-verification.md) · [Production checks](operations/production-handover.md) |
| Print and distribute | [Turnover handbook](turnover/handbook.pdf) · [Clinic brochure and patient handout](outreach/clinic-overview.pdf) |

## School clinic turnover

Print at A4, actual size. Complete contact details, decisions and signatures on restricted site copies. The [screenshot library](assets/screenshots/README.md) pairs clean originals with numbered teaching views.

| One-page job aid | Print | Edit |
| --- | --- | --- |
| Students and faculty | [Patient quick guide](quick-reference/patient-quick-guide.pdf) | [Source](quick-reference/patient-quick-guide.md) |
| Nurses and physicians | [Clinic shift guide](quick-reference/staff-cheat-sheet.pdf) | [Source](quick-reference/staff-cheat-sheet.md) |
| Clinic head | [Administration](quick-reference/admin-cheat-sheet.pdf) | [Source](quick-reference/admin-cheat-sheet.md) |
| School IT / MIS | [Service health and recovery](quick-reference/technical-it-cheat-sheet.pdf) | [Source](quick-reference/technical-it-cheat-sheet.md) |

1. Prepare the [ten video storyboards](training/video-sop-layout.md) and [live workshop and UAT plan](training/training-and-uat-plan.md). Print the [agenda and role sign-off sheets](training/training-and-uat-plan.pdf).
2. Complete the [privacy and credential reset](turnover/privacy-and-credential-reset.md) ([PDF](turnover/privacy-and-credential-reset.pdf)) and [go-live and cutover checklist](turnover/go-live-and-cutover-checklist.md) ([PDF](turnover/go-live-and-cutover-checklist.pdf)).
3. Record receipt on the [turnover certificate](turnover/official-turnover-certificate.md) ([PDF](turnover/official-turnover-certificate.pdf)). Record release approval separately in the [decision record](turnover/sign-off.md).

## Set up, change or test the system

| I need to… | Start here | Then check |
| --- | --- | --- |
| Run the stack locally | [Docker and first database setup](operations/docker.md) | [Local validation and performance](testing/local-validation.md) |
| Work on mobile or shared code | [Mobile setup](../mds-mobile/README.md) | [Shared core](../packages/core/README.md) |
| Add a staff walkthrough | [Staff tutorial authoring](development/staff-tutorials.md) | [Roles and actions](features/role-management.md) |
| Run unit tests or check coverage | [Jest projects and thresholds](testing/jest.md) | [Core security tests](../packages/core/SECURITY_TESTING.md) |
| Verify browser workflows | [Playwright setup and suites](testing/playwright-e2e.md) | [Connected patient and staff lifecycle](testing/playwright-lifecycle.md) |
| Review or add documentation | [Maintenance and verification](development/documentation.md) | [Historical reports](archive/README.md) |

Check the target before running database-backed tests. Use disposable environments and synthetic data.

## Trace a feature

Use the [clinical workflow diagrams](architecture/clinical-workflows.md) and [data and migration handoff](architecture/data-and-migrations.md) for cross-module changes. Start with the [API and data map](architecture/api-map.md), [account lifecycle](features/accounts.md) and [dashboards](features/dashboards.md). Shared services include [file staging and private media](features/media.md) and the [e-consultation proxy](features/e-consultation.md).

| Workflow | Guides |
| --- | --- |
| Sign-in and account settings | [Google OAuth and reCAPTCHA](security/authentication-integrations.md) · [Two-factor authentication](security/two-factor-authentication.md) · [Preferences API](features/user-preferences-api.md) |
| Staff authorization | [Role management and permissions](features/role-management.md) · [Audit coverage](security/auditing.md) |
| Records and clinical review | [Patient intake and updates](features/patient-emr.md) · [Staff EMR](features/staff-emr.md) · [Dental grading notices](features/dental-grading-notifications.md) |
| Visits | [Appointments](features/appointments.md) · [Clinic queue](features/clinic-queue.md) · [Consultations](features/consultations.md) · [Follow-ups, recalls and feedback](features/patient-engagement.md) |
| Medicines | [Stock, requests and dispensing](features/medical-inventory.md) |
| Communication | [Announcements](features/announcements.md) · [Health chat](features/health-chat.md) · [Notifications and automation inbox](features/notifications.md) · [Socket.IO](architecture/socket-io.md) |
| Documents and reporting | [Patient documents](features/patient-documents.md) · [Analytics and exports](features/analytics.md) |

## Operate a deployment

- **Release** — [CI and promotion](operations/ci-and-deployment.md) · [Production handover](operations/production-handover.md)
- **Raspberry Pi** — [Named QA runners](operations/pi-qa-runners.md) · [Raspy pull service](operations/raspy-pull.md). The manual QA `reset-database` operation deletes the selected project's PostgreSQL data.
- **Diagnose and recover** — [System status](operations/system-status.md) · [Scheduled jobs](operations/scheduler.md) · [Logging, backups and recovery](operations/recovery.md) · [Incident response](security/incident-response-plan.md)
- **Monitor security** — [Architecture](security/security-monitoring.md) · [Event coverage](security/security-event-coverage.md) · [Known gaps](security/logging-gaps.md) · [Privacy boundaries](security/data-privacy-boundaries.md) · [Event schema](security/security-event-schema.md) · [SOC exporter](security/soc-integration.md)

## Planned enhancements

- [Staff workflow and operations guide](development/staff-workflow-roadmap.md)
- [Implementation and turnover checklist](turnover/implementation-checklist.md)

## Find background material

- [Archive](archive/README.md) contains investigations, proposals, old contracts and test snapshots. Consult it only for historical questions. Verify current behavior against the mounted routes, clients, schemas and tests.
- [Academic report](Documentation/) and [data-flow diagrams](DFD%20xml/) describe project design.
- [Full brochure](outreach/brochure.md) and [short brochure](outreach/brochure-short.md) are for presentations.
