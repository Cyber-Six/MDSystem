# API and data ownership map

Read [patient server](../../Backend/server.js) and [staff server](../../Backend/staff.js) before changing a route. A mounted path identifies where a request can arrive. Middleware and resolvers decide what it may do. A medical route mounted by the patient process still requires the correct role.

## GraphQL mounts

| Process | Paths |
| --- | --- |
| Patient only | `/profile/patient`, `/emr/patient`, `/appointment/patient`, `/healthchat/patient`, `/medical-inventory/medicine-request/patient`, `/dashboard/patient` |
| Both | `/emr/medical`, `/staff/emr`, `/appointment/medical`, `/healthchat/medical`, `/medical-inventory/prescription/patient`, `/medical-inventory/prescription/medical` |
| Staff only | `/profile/medical`, `/consultation`, `/medical-inventory/medical`, `/medical-inventory/medicine-request/medical`, `/rolemanagement/admin`, `/dashboard` |

The admin patient-management initializer is commented out. Do not infer an available API from the existence of a module. See [route sources](../../Backend/routes/) for individual schemas.

## HTTP route families

- Both processes serve sign-in, password recovery, CAPTCHA, email verification, refresh, logout, OAuth, consent, media, announcements, documents, automation inbox, preferences, TOTP, password changes, engagement, clinic queue and the chatbot proxy. Document routers and portal-specific factories differ.
- Patient adds `/auth/register`, `/auth/user` and `/auth/push-token`. Check the individual handlers for retired operations.
- Staff adds `/staff`, `/dashboard/rest`, `/analytics`, `/system-status` and `/schedules`.

## Follow a write

Trace the caller, mount, authorization, schema, resolver and transaction. Check rollback and stale submissions. Reopen the result through the receiving client. Inspect the [audit trail](../security/auditing.md), [notifications](../features/notifications.md) and any [documents](../features/patient-documents.md) separately. Check the GraphQL response for errors even on HTTP success.

PostgreSQL holds application records. File-backed records also depend on shared media. Redis supports sessions, delivery state, socket coordination and queued work. The [migration directory](../../schemas/migrations/) contains incremental changes. The external baseline schema is a separate turnover dependency.
