# Technical maintenance responsibilities

This manual is for the person who maintains the MDSystem software, hosting environment and recovery process. Work from the release actually deployed at the site. The edition date identifies this guide. Record the running application revision separately.

## What you maintain

- Keep the patient and staff portals, mobile API, PostgreSQL, Redis, shared media and background workers operating together.
- Validate builds, configuration and migrations. Plan approved releases, compare the running version with the release record and keep a tested way back.
- Investigate failures, coordinate service restoration, test backups and document unresolved risks for the next shift.
- Maintain the technical inventory, dependency locks, certificates, monitoring, provider connections and operator instructions within your assigned access.

## Who decides what

The application administrator manages staff assignments, account decisions, clinical permissions and administrator succession. Ask that person to verify access problems in the portal. Host access alone gives no authority to assign privileges or change clinical records.

The clinical lead decides how to continue care during downtime and validates clinical reconciliation. The database owner approves data changes and recovery targets. The privacy or security lead handles suspected disclosure. The release owner authorizes cutover or rollback. A small team may combine duties. Record who is acting in each role.

## Before acting

1. Identify the site, environment, deployment method, affected users and last confirmed working time. Confirm whether you are investigating, rehearsing or changing a live service.
2. Start with observation. Before any live change, establish scope, authorization, backup readiness, rollback criteria and who will check the result.
3. Use synthetic records for reproduction. Keep secrets, patient material and raw logs in the authorized environment. Share only the minimum sanitized evidence.

For an active outage, go to Incident triage. For first-time custody, begin with Environment and access. Keep the [operations guides](../README.md) for the exact release alongside this manual.
