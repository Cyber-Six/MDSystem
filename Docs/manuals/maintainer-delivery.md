# Email, notifications and live updates

## A verification message never arrives

1. Use a synthetic account and an isolated mailbox. Confirm the request was accepted before tracing mail. Check for a challenge failure, cooldown or rejected account.
2. Find email.queued in the producing API logs. If absent, inspect the request outcome and whether this workflow should enqueue mail. If present, record its job ID in the restricted incident.
3. Review the email-worker for email.started, email.completed, email.failed or email.stalled. If queued jobs do not start, check the worker and Redis. If SMTP connections fail, check provider availability, DNS, outbound connectivity and deployment settings.
4. If the worker completed, confirm receipt at the approved mailbox and check provider rejection or delay. A completed job alone cannot establish inbox receipt. Never replay an old verification message.

## A saved decision produced no notice

Check the record first. Review event type, recipient scope, online state and module preferences. A linked medicine issue can refresh the request without a second pickup alert. Automation inbox entries have different storage from browser-local history. For mobile, verify device permission and registration using an approved test device.

## A refresh works but live updates fail

Compare the authenticated HTTP read with the Socket.IO connection. Check the proxy upgrade path, configured origin, session validity and Redis adapter. If users on one process receive events but another process does not, check adapter connectivity and Redis channel permissions. Inspect fallback warnings.

Test a synthetic event across both portals, disconnect and reconnect, then verify the saved state. Verify logout or revocation blocks further access. Do not issue a clinical transaction again just to test delivery.

References include the [worker](../../Backend/services/email/emailworker.js), [channel rules](../features/notifications.md) and [Socket.IO guide](../architecture/socket-io.md).

## Screen guide · Trace a missing notification

![Identify the last successful step](../assets/screenshots/maintainer/annotated/trace-logs.png)

1 Locate the sanitized request and email.queued event. 2 Follow jobId on the worker. 3 Check Redis and PostgreSQL if connections failed. Verify the receiving mailbox separately.

![Synthetic patient / Settings](../assets/screenshots/patient/annotated/alert-channels.png)

1 Open Notifications. 2 Verify web notices. 3 Check email and module preferences. Review device permissions separately.
