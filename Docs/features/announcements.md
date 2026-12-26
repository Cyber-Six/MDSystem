# Announcements

Use this guide for clinic posts and their images. For individual notices, see [notifications](notifications.md).

Both [patient](../../Backend/server.js) and [staff](../../Backend/staff.js) servers mount the [announcement router](../../Backend/routes/info/announcement/announcement.js) at `/announcement`. The router checks the caller and location for each operation.

| Task | Request | What to check |
| --- | --- | --- |
| Read the feed | `GET /announcement` | Active posts with no expiry or a future `viewableUntil`, filtered by branch, newest first |
| Open a post | `GET /announcement/:id` | Visibility for the requesting account |
| Manage posts | `GET /announcement/admin/all` | Medical authentication and permitted location |
| Create or edit | `POST /announcement` or `PUT /announcement/:id` | Location-based `announcement_allow_publish` |
| Remove | `DELETE /announcement/:id` | Location-based `announcement_allow_delete` |

The web directory is spelled `anouncement` in both [patient web](../../mds-patient/src/modules/anouncement/) and [staff web](../../mds-staff/src/modules/anouncement/). Check the [mobile service](../../mds-mobile/src/services/announcement-service.ts) for the same fields. Test a synthetic post before and after expiry, visibility across campuses and a denied write. See [router tests](../../Backend/routes/info/announcement/announcement.test.js) and [image smoke tests](../../e2e/smoke/announcement-images.spec.js).
