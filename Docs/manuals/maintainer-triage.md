# Incident triage

## First response

1. Establish who is affected. Compare patient web, mobile and staff web. Ask whether the problem affects one account, a branch, one feature or every user. Record the last known good time and recent changes.
2. Check for a scheduled maintenance window. Confirm the symptom from an approved device without repeating the original write.
3. If a record, medicine issue or document may have been saved twice, pause further attempts and involve the clinical lead. For possible disclosure or unauthorized access, restrict evidence and contact the security lead immediately.
4. For an outage affecting care, notify the service owner and clinical lead. Agree on the next update time. The clinic activates its approved downtime process.

## Choose the next check

- Both portals unavailable. Check DNS, certificates, proxy, host resources, Compose status and shared dependencies.
- Patient services unavailable while staff works. Check the maintenance response, patient process and patient origin.
- One account denied. Check the requested portal, account state and permitted action with the administrator. Avoid a global restart.
- The page loads but an operation fails. Inspect the API response and request ID. Check for GraphQL errors even with HTTP 200.
- A save succeeded but the screen looks old. Reopen the saved item. Compare the other portal and inspect socket delivery.
- A queued task or email is missing. Check worker history and delivery identifiers before any retry.

## Communicate accurately

Use a short update such as “Patient booking requests are unavailable. Staff booking review still works. The clinic has activated its downtime procedure. The next update is at the agreed time.” Include a specific next update time in the actual notice.

Record facts separately from suspected causes. Keep evidence in the restricted case. Follow [incident response](../security/incident-response-plan.md) and the [clinic downtime guide](support.md).

## Screen guide · Localize a service failure

![With the application administrator](../assets/screenshots/admin/annotated/health.png)

1 Open System Status. 2 Refresh. 3 Select Services & Integrations. Use host monitoring if the page is unavailable.

![Check last signals against Manila time](../assets/screenshots/admin/annotated/reports.png)

1 Patient API and 2 Staff API handle different requests. 3 Check Scheduler for automated work. 4 Inspect the email worker for delivery issues. Verify any stale signal on the host.
