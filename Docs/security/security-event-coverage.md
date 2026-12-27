# Monitoring coverage

Check these cases in disposable QA using synthetic users. Compare committed source rows, pending counts and accepted event IDs. One user operation may create several rows. The table describes inputs to the projection, not proof that every path emits them.

| Area | Feed evidence | Acceptance exercise |
| --- | --- | --- |
| Patient and staff login | UserLoginAttempt success or failure | Check both portals and an unknown synthetic account. No identity should appear in the payload. |
| Password, MFA and sessions | ACCOUNT_SECURITY, PASSWORD_CHANGE and known authenticator or sign-out actions | Change settings, sign out, verify optional correlation. Review revocation independently. |
| Staff roles and admin transfer | Role, permission, template and transfer audit types | Apply a test role. Confirm warning. Failed admin transfer is high. |
| Patient access, EMR, dental and vitals | records category, generalized activity | Open an authorized test chart. Confirm no record type, patient or clinical detail. |
| Consultations and documents | consultation and documents audits | Complete a test encounter and issue a document. Check access separately from printing. |
| Inventory and medicine requests | inventory audits | Process a synthetic request and compare audit totals. |
| Appointments and clinic queue | appointments, clinic_queue_issue and clinic_queue_update | Issue and update a ticket. Roll back a fixture and check no delivery. |
| Patient engagement | appointments for create, update, response and rating, records for view | Confirm a reminder response and verify that no rating or note escapes. |
| Health chat | Chat audit types, priority raised, acknowledged and cleared, request access suspended or restored, service metrics | Check access, reconnection and triage. Message content and suspension reasons stay local. |
| Reports and audit history | reporting, analytics export or denial | Verify export warning and explicit analytics denial high severity. |
| Notices and announcements | communication audit types | Acknowledge a synthetic notice. |
| Scheduler and email | schedule completion, delivery failures and service transitions | Check failed and successful synthetic runs, reconcile job logs separately. |
| APIs, Redis, storage and socket services | status transitions and selected metric increments | Compare module counts after a flush. Aggregates are not individual requests. |
| Backups, restore and host health | Independent host evidence only | Check recovery status, failed timer alerts, disk and power monitoring from another host. |

New audit types default to other. Review Backend/services/security-events.js and the SQL trigger filter together for any change. Extend projection tests and this matrix before relying on a new detection.
