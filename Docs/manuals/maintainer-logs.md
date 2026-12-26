# Logs and request tracing

## Collect a narrow time window

Use the site's restricted terminal. Compose examples assume the confirmed project. Match log timestamps to the reported time zone. Record both Manila time and UTC when coordinating across systems.

- `docker compose logs --since 15m --tail 100 patient staff` checks recent API activity.
- `docker compose logs --since 15m --tail 100 scheduler email-worker` checks background work.
- `docker compose logs --since 15m --tail 60 postgres redis` checks dependencies if the application reports connection failures.

Container logs can include identifying details. Inspect them locally. Do not paste complete outputs, browser request archives, headers, tokens, file URLs or form values into shared reports. Capture evidence before recreating containers because local logs rotate.

## Follow the identifiers

1. Locate the failed request in the browser network panel. Record the method, sanitized route, response status, time and X-Request-Id when present. A new request receives a new ID.
2. Find the matching requestId on the relevant API. Inspect the operation result, including GraphQL errors. Check whether the failure occurred before or after the database change.
3. For mail, look for email.queued and its jobId. Follow that job in the worker. A stalled event may have only a job ID. Scheduled work can also be correlated by runId.
4. If the expected service has no matching entry, confirm the time window, hostname and process. Check whether the proxy rejected the request before Express or whether logs have rotated.

## Report the result

Write a short sequence of observations. For example, a synthetic submission returned success, the receiving portal displayed the saved item and the worker then reported a delivery failure. Route that case to delivery support. Do not repeat the submission to generate another email.

See [request context](../../Backend/utils/log-context.js) and [logging and recovery](../operations/recovery.md).

## Screen guide · Trace a narrow time window

![Restricted Compose terminal](../assets/screenshots/maintainer/annotated/trace-logs.png)

1 Follow the sanitized request reference on the relevant API. 2 Match the worker jobId or runId. 3 Inspect dependencies for connection failures. Keep raw evidence restricted.
