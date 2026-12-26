# Security feed v1

HTTPS POST with JSON content type. One synthetic example follows.

```json
{"events":[{"schemaVersion":1,"eventId":"11111111-1111-4111-8111-111111111111","timestamp":"2026-12-22T10:00:00.000Z","site":"clinic_qa","service":"login","category":"authentication","action":"login_attempt","severity":"warning","outcome":"failure"}]}
```

| Field | Contract |
| --- | --- |
| schemaVersion, eventId | Integer 1 and a stable UUID per queued event. Deduplicate by site and eventId. |
| timestamp | UTC ISO string from the source record or queue time. Metric and transition timestamps mark enqueue. |
| site | 1 to 40 lowercase letters, digits, underscores or hyphens, starting alphanumeric. |
| service | audit, login, scheduler, a recognized module or service name, or monitor fallback |
| category | authentication, identity, access, records, consultation, appointments, inventory, documents, chat, reporting, communication, operations or other |
| action | Fixed action or generalized label defined by the [projection](../../Backend/services/security-events.js). Unknown activities default to audit_recorded. |
| severity | info, warning or high in ascending order |
| outcome | recorded, success or failure. Recorded makes no assertion about success. |
| count, state | Optional positive integer metric delta or allowlisted transition state. Unknown states become Unknown. |
| requestId, loginReference, actorReference | Optional request UUID, 32 lowercase hexadecimal session reference and 64 lowercase hexadecimal actor reference |

Batches contain 1 to 500 events. A 2xx response acknowledges the whole batch. Reject incompatible versions before accepting a batch. Store duplicate IDs idempotently and return success for already accepted events. Retries can regroup events or arrive out of order. Preserve v1 fixtures when adding versions. Coordinate breaking changes with the receiver before rollout.
