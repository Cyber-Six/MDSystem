# Patient and staff dashboards

The home page summarizes work. Reopen the owning feature before making a decision. Distinguish an empty list from a failed request and a field withheld because of permissions.

| Surface | Contract | Verify |
| --- | --- | --- |
| [Patient web](../../mds-patient/src/modules/dashboard/) and [mobile](../../mds-mobile/src/screens/dashboard/) | `/dashboard/patient` and `getPatientDashboardData` | Appointment, medicine requests, update ticket and chat data belong to the signed-in patient |
| [Staff web](../../mds-staff/src/pages/Dashboard.jsx) | `/dashboard` and `getDashboardStats` | Permitted fields, branch, date and links to authorized queues |
| Staff REST | `GET /dashboard/rest/stats` | Medical authentication and [handler response](../../Backend/routes/dashboard/rest-endpoint.js) |

Use the [route setup](../../Backend/routes/dashboard/graphql.js), [schema](../../Backend/routes/dashboard/schema.graphql) and [resolvers](../../Backend/routes/dashboard/resolvers/) together. Patient and staff home pages use different operations. Historical analytics exports use [analytics](analytics.md).

## Troubleshoot mismatches

1. Compare the same account, filters, branch and reporting day. Refresh both the dashboard and source module after an update.
2. Check the GraphQL errors array as well as HTTP status. If a request failed, preserve sanitized request identifiers and check [service health](../operations/system-status.md).
3. Test an empty account, an authorized staff account and an account without the corresponding permission. Verify no previous account's data survives sign-out. Start with the [patient integration tests](../../Backend/routes/dashboard/__tests__/dashboard-patient.integration.test.js) and [staff resolver tests](../../Backend/routes/dashboard/resolvers/dashboard-resolver.test.js).

## Action Center

The staff Action Center uses the existing dashboard approval counts scoped to the signed-in staff member. Nonzero counts link to Record Requests, Appointments or Inventory. Counts reflect the outstanding requests visible to the dashboard and refresh with it each minute. Complete each action in the linked module.

## Staff operations

The Action Center also refreshes authorized waiting room, due follow-up and unacknowledged urgent chat counts every minute. See [operations](../development/staff-workflow-roadmap.md).
