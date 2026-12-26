# Support and downtime

## Receive a report

Collect the portal or app version, device, time and time zone, branch, action, last confirmed state and sanitized error. Record the impact and whether another authorized user sees the same problem. Use the institution's restricted case system for any necessary identifiers.

Never ask for a password, verification code, access token, patient screenshot or copy of the database in a support conversation.

## Triage

- Sign-in failure. Confirm the portal, account status and verification method. Use approved recovery. Escalate repeated lockouts to the account administrator.
- Missing record or control. Confirm the branch, role, filter, date and review state. Avoid granting broader access to make an item appear.
- Save timed out. Reopen the item and check history. For a medicine issue, check the transaction and stock. For a document, check the issued list. Avoid duplicate writes.
- Missing alert. Check the underlying item, preferences, delivery channel and network. Operations can correlate request and job IDs with worker history.
- Multiple users affected. Check System Status and the last release. Notify the service owner and clinical lead. For suspected disclosure, use the incident response plan immediately.

## Continue service during an outage

1. The clinical lead activates the site's approved downtime process. Record the start time, unavailable functions and person coordinating recovery.
2. Keep temporary records in approved restricted storage. Assign each action a reconciliation reference. Track outstanding visits, issued medicines and documents. Do not use personal messaging or personal spreadsheets.
3. Operations verifies access, storage, queues and dependency health before reopening. The clinic checks a synthetic workflow.
4. Reconcile each temporary entry against existing server records before entering anything. A second reviewer checks stock and document discrepancies. Record what remains unresolved and assign an owner.
5. The clinical lead confirms normal service. Close the incident only after follow-up and secure disposition of temporary records under site policy.

See [incident response](../security/incident-response-plan.md) and [recovery](../operations/recovery.md).
