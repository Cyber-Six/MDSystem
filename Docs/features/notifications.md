# Notifications

MDSystem delivers real-time events through Socket.IO and can queue offline notifications in Redis. Email fallback and push delivery are used where configured and supported by the event. Notification preferences are stored in `UsersPreferences.notification` and cached in Redis.

The patient and staff web menus keep up to 50 delivered notices in local storage per account on the same browser and site. Staff history is also scoped to the assigned branch and filtered by current permissions. Signing out hides history. Signing back in restores it. Open tabs share changes. The Redis delivery queue is separate.

Opening a notice marks it read. Mark as read, Mark as unread and Delete work without navigating. Deleting a browser-local notice removes it from that browser. Automation notices have separate server-side state. Inventory alerts come from current stock, so the staff bell stores only the action for each alert ID. Once a refresh sees the condition resolve, a recurrence can appear as a new alert.

## Delivery and preferences

- Web delivery is enabled by default. Online users receive the Socket.IO event; offline events can be queued for delivery after reconnecting. Expo push is attempted when an offline recipient has a registered push token and the event has push content.
- Direct email is disabled by default. Email fallback is enabled by default and queues an email when the recipient is offline. Email must be configured for queued mail to be delivered.
- Global channel preferences can be overridden by module. Current module keys are `appointments`, `healthChat`, `medicineRequests`, `documents`, `emr`, `inventory`, `roleManagement`, and `general`.
- Preference updates go through `GET`, `PUT`, or `PATCH /settings`; the server invalidates the notification-preference cache after updates.

The effective defaults and event-to-module mapping are implemented in `Backend/config/sockets/notification-preferences.js`. Delivery decisions are implemented in `Backend/config/sockets/socket-emitter.js`.

## Health Chat priority notices

Urgent creation and escalation send a generic **Urgent Health Chat: Action Needed** alert to authorized connected staff. The staff bell opens the Health Chat queue. With web notices and banners enabled, a red alert also appears over the current workspace with **Open Health Chat** and **Dismiss**. Sound follows the staff member's Health Chat sound settings. The alert contains no clinical text. Dismissing it does not acknowledge urgency. The Health Chat queue holds the pending action when staff connect later. With the staffed-hours escalation timer enabled, an unacknowledged request can generate one **Review Overdue** alert per urgency period. Reading a notice leaves the ticket awaiting acknowledgement until a staff member records it.

These are live web alerts. They do not page an on-call clinician, send staff SMS or email, or dispatch emergency help. A saved request does not prove anyone saw it. The queue is the source of truth after a disconnect or missed alert.

Suspension and restoration notices go to the patient under Health Chat notification preferences. Push notifications use a generic title and point patients to Health Chat for details.

## Staff notification endpoints

The staff router mounts these paths under `/staff`:

| Method and path | Purpose |
| --- | --- |
| `POST /staff/notify-staffs` | Staff broadcast with the Notify staff grant across Both campuses. See the [staff notification router](../../Backend/routes/staff/notifications.js). |
| `POST /staff/notify-patients` | Staff notification to patients within the branch scope of the patient notification permission. |
| `GET /staff/notify-patient-groups` | List available campuses and eligible recipient counts for student and employee groups. |
| `POST /staff/notify-patient-groups` | Send to an authorized campus and patient group after reviewing its recipient count. |
| `POST /staff/notify-acknowledge` | Acknowledge a notification. |
| `GET /staff/notify-status/:notificationId` | Read delivery and acknowledgement status. |
| `GET /staff/notify-sent` | List notifications sent by the caller. |
| `GET /staff/notify-received` | List notifications received by the caller. |

These routes enforce authentication and role or permission checks. Socket acknowledgements are also available for supported client event handlers.

The staff portal's **Notice Center** patient groups use the branch set on **Send Notification to Patients** in Role Management. Admins have both-campus access. Group recipients must have an active account, a matching Student or Employee patient profile, and a campus within the chosen scope. Patients assigned to both campuses are included in either campus group and counted once for a both-campus send.

A group send accepts `message`, `profile`, `branch`, and the reviewed `expectedCount`. The server checks the sender's current permission and rebuilds the recipient list before sending. If the count changes, it returns HTTP 409 so the sender can review a new count. Group results include aggregate delivery outcomes.

## Socket events

Clients authenticate to Socket.IO and may join their own user room and authorized branch rooms. Event handlers and event-to-module mappings are in `Backend/config/sockets/`. Appointment, health chat, medicine request, document, EMR, inventory, role, and general notification events use module-specific preference keys where mapped; unmapped events use `general`.

Appointment-specific event behavior is described in [Appointments](appointments.md). Connection and Redis adapter configuration is described in [Socket.IO](../architecture/socket-io.md).

## Code locations

- Preference storage and resolution: `Backend/config/sockets/notification-preferences.js`.
- Online/offline, email, and push delivery: `Backend/config/sockets/socket-emitter.js`.
- Offline queue and push token storage: `Backend/config/sockets/notification-store.js`.
- Send/status routes: `Backend/routes/staff/notifications.js`.
- Notification services: `Backend/services/notifications/`.
- Email queue and worker: `Backend/services/email/`.

## Automation inbox

Both portals mount the [inbox router](../../Backend/routes/automation-inbox.js) at `/automation-inbox`. GET returns up to 50 unexpired, undeleted automation notices for the signed-in account and portal. Staff results also depend on branch. PATCH accepts 1–50 IDs such as `auto:42` and an action of `read`, `unread` or `delete`. It updates eligible rows in NotificationHistory and returns 204. Malformed batches return 400. See the [router tests](../../Backend/routes/automation-inbox.test.js).

## Follow-up notices

The optional [Patient Engagement](patient-engagement.md) scheduler rule writes automation:followups to the patient web inbox. It uses Appointments notification preferences and links to /appointments. The mobile app shows tasks in Appointments when the screen opens or refreshes. No email or push delivery is scheduled by this rule.
