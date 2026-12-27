# Staff workflow and operations roadmap

The first workflow release adds a read-only Timeline in the Search Patient record header and an Action Center on the staff dashboard. The Timeline summarizes existing dated records and links to source tabs. The Action Center links to existing approval queues using the dashboard?s permission-scoped counts. See the [staff record guide](../features/staff-emr.md) and [dashboard guide](../features/dashboards.md).

| Planned enhancement | Placement | First deliverable |
| --- | --- | --- |
| Data Quality | Management ? Data Quality | Read-only findings for inventory discrepancies, incomplete visits and missing attachments. Assign findings and recheck corrections made in the source workflows. |
| Service Performance | Analytics ? Service Performance | Campus-scoped wait times and turnaround metrics with documented start and end events. |
| Service Targets | Management ? System ? Service Targets | Configurable targets per campus, with staffed hours, holidays and ownership agreed with the clinic. |
| Recovery | Management ? System ? System Status ? Recovery | Read-only backup freshness, restore drill results and downtime procedures using independently monitored evidence. |
| Access Reviews | Management ? Staff & Roles ? Access Reviews | Periodic review of privileged, inactive and cross-campus access. Record approvals and evidence. |
| Security | Management ? System ? System Status ? Security | Expand existing security findings with audit and exporter health. Investigations belong in MDSoc. |
| Integrations | Management ? System ? Integrations | Start with one institution-approved source and a dry-run comparison. Define field ownership and conflict handling before enabling writes. |

Timeline expansion depends on reliable source timestamps and existing permissions for documents, visits and communication. Action Center expansion can add urgent chat, clinic queue and follow-up work once each source can provide campus-scoped actionable counts. Use the original workflow as the source of truth for each item.

## Local validation

The staff production build, six core browser cases in disposable Docker, 20 Node readiness and deployment checks, and the PostgreSQL migration and handover drill passed. Nine focused tests passed for Timeline behavior and security event labels. The full Jest run reported 3,222 passed, 21 skipped and one document issuance timeout at the default five seconds. All seven issuance tests passed in an isolated rerun with a 20-second limit. Target-site validation is tracked in the [site backlog](../turnover/site-verification.md).
