# MDSystem documentation

Use these guides to find the relevant code and workflows, then verify behavior against the active server mounts, clients, schemas, and tests. Files in [the archive](archive/README.md) are historical records. AI agents and developers should refrain from using them as context for current implementation or task decisions unless the task explicitly asks for history.

## Start here

- [System context and agent orchestration](SYSTEM_CONTEXT.md) — runtime map, feature ownership, verification, and handoffs.
- [Repository overview](../README.md) — applications, backend, and workspace layout.
- [File structure](file_structure.md) — current repository map.
- [Staff portal tutorials](STAFF_TUTORIALS.md) — add, update, and verify staff walkthroughs.

## Operations and testing

- [Local container validation and performance baseline](LOCAL_VALIDATION.md)

- [Milestone 4 security architecture and monitoring](security/SECURITY_ARCHITECTURE.md)
- [Production handover and release acceptance](PRODUCTION_HANDOVER.md)

- [Logging, scheduled backups and recovery drills](RECOVERY.md) covers the Pi host, event fields, retention and isolated recovery.

- [System Status](system-status.md) - monitoring, diagnostics access and operational limits.
- [Service schedules](scheduler.md) - worker deployment, triggers and execution history.

- [Docker deployment](DOCKER.md) — prerequisites, first database initialization, routine start/stop, backups, and troubleshooting.
- [CI and deployment](CI_CD.md) — GitHub Actions, selecting a release branch and version, staging use-case testing, and production promotion.
- [Raspberry Pi QA workflows](PI_QA_RUNNERS.md) for runner installation, per-Pi deployment, and database reset.
- [Raspy pull deployments](RASPY_PULL.md) — ARM64 release publication and the Pi pull service.
- [Backend testing](TESTING.md) — Jest commands, coverage rules, and test boundaries.
- [Playwright GUI and E2E testing](PLAYWRIGHT_E2E.md) — hosted smoke tests and isolated Pi database-backed workflows.
- [Connected patient and staff lifecycle](PLAYWRIGHT_LIFECYCLE.md) — disposable lifecycle browser runs.
- [Security](SECURITY.md) — authentication, authorization, account protection, and operational security.
- [Audit coverage](auditing.md) — audited workflows, transaction guarantees, and privacy guidance.

## Current feature guides

- [Analytics and documents](analytics.md) — analytics queries, report and data exports, document endpoints.
- [Follow-ups & Recalls](PATIENT_ENGAGEMENT.md) covers follow-ups, recalls, missed visits, task ownership, contact requests and ratings.
- [Clinic queue management](CLINIC_QUEUE.md) covers check-in, waiting room displays, ticket tracking, configuration and rollout.
- [Appointments](appointment.md) — patient and staff GraphQL endpoints, scheduling, and appointment events.
- [Consultation](consultation.md) — consultation API and workflow.
- [Patient and staff EMR](emr.md) and [staff EMR details](staff-emr.md).
- [Health chat](health-chat.md) — GraphQL and Socket.IO workflows.
- [Medical inventory](medical-inventory.md) — inventory and medicine request workflows.
- [Patient documents](patient-documents.md) — patient document access and data flow.
- [Notifications](notifications.md) — delivery channels, preferences, acknowledgements, and notification endpoints.
- [Authentication integrations](authentication-integrations.md) — Google OAuth and reCAPTCHA configuration and behavior.
- [TOTP two-factor authentication](2FA_TOTP_IMPLEMENTATION.md).
- [Role management](role-management.md).
- [Staff privilege review and proposed action list](staff-privilege-review.md).
- [Socket.IO](sockets.md) — connection, Redis adapter, rooms, and events.
- [User preferences API](USER_PREFERENCES_API.md).

## Other project material

- [Academic project report](Documentation/) — thesis and presentation materials; maintained separately from implementation guides.
- [MDSystem brochures](MDSYSTEM_BROCHURE.md) and [minimal brochure](MDSYSTEM_BROCHURE_MINIMAL.md) — presentation material.
- [Beta test batch 1](BETA_BATCH_1.md) — dated test results and remaining follow-up items; check current code before relying on its status.
- [Archived reports](archive/README.md) — historical material for explicitly historical tasks.
