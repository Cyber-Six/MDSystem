# Archived documentation

These documents preserve dated implementation notes, bug-fix reports, analyses, and verification snapshots. They describe the repository at the time they were written and are not maintained as current operating instructions.

**AI agents and developers: refrain from using files in this archive as context for current MDSystem behavior, architecture, implementation, or task decisions.** Start with [the documentation index](../README.md) and its current guides, then verify details against the active code, schemas, and tests. Read archived files only when the task explicitly calls for historical information, and treat their claims as describing the state at the time they were written.

## Reviews and test evidence

- [Superseded brochure draft](reviews/earlier-brochure.md) contains unverified product claims. Use the [current brochure](../outreach/brochure.md) for distribution.

- [Authentication review](reviews/authentication-review.md), [admin transfer design](reviews/admin-transfer-security.md) and [staff privilege proposals](reviews/staff-privilege-review.md)
- [Workflow review](reviews/module-workflow-review.md) and [obsolete patient EMR reference](reviews/legacy-patient-emr.md)
- [Beta batch 1](reports/beta-batch-1.md), [custom choice investigation](reports/custom-choice-investigation.md) and [staff record results](reports/staff-record-test-results.md)

## Consolidated guides

| Archived documents | Current guide |
| --- | --- |
| `ANALYTICS_EXPORT.md`, `ANALYTICS_IMPLEMENTATION.md`, `ANALYTICS_IMPROVEMENTS.md`, `analytics-documents.md` | [Analytics and documents](../features/analytics.md) |
| `NOTIFICATIONS_SYSTEM.md`, `NOTIFICATION_PREFERENCES_IMPLEMENTATION.md`, `IMPLEMENTATION_STATUS_NOTIFICATION_PREFERENCES.md` | [Notifications](../features/notifications.md) |
| `APPOINTMENT_NOTIFICATIONS.md` | [Appointments](../features/appointments.md) |
| `API_KEYS_OAUTH_RECAPTCHA.md`, `RECAPTCHA_AND_GOOGLE_OAUTH.md`, `MOBILE_OAUTH_RECAPTCHA_VERIFICATION.md` | [Authentication integrations](../security/authentication-integrations.md) |
| `EMR_ALIGNMENT_VERIFICATION.md`, `EMR_IMPLEMENTATION_VERIFICATION.md`, `REVISION_IMPLEMENTATION.md`, `BACKEND_PENDING_UPDATES_ANALYSIS.md` | [Patient EMR](../features/patient-emr.md) and [Staff EMR](../features/staff-emr.md) |
| `HEALTHCHAT_COMPACTNESS_SCAN.md`, `HEALTHCHAT_MERGE_FIXES.md` | [Health chat](../features/health-chat.md) |
| `DOCUMENT_ALLOW_VIEW_PERSISTENCE_FIX.md`, `DOCUMENT_ROUTES_ALIGNMENT.md`, `PATIENT_DOCUMENTS_AND_NOTIFICATIONS.md` | [Patient documents](../features/patient-documents.md) |
| `CONSULTATION_OUTCOME_LINKING.md`, `PRESCRIPTION_CROSS_MODULE_IMPLEMENTATION.md` | [Consultation](../features/consultations.md) and [Analytics and documents](../features/analytics.md) |
| `MEDICINE_REQUEST_AND_NOTIFICATIONS_ANALYSIS.md`, `QUICK_REFERENCE_MEDICINE_REQUESTS.md`, `STOCK_RESERVATION_FIX_SUMMARY.md` | [Medical inventory](../features/medical-inventory.md) |
| `DASHBOARD_DYNAMIC_STATS.md`, `DASHBOARD_FIX.md` | No dedicated current guide; verify dashboard behavior in source before relying on these reports. |
| `PENDING_REVIEW-IMPLEMENTATION.md` | No dedicated current guide; treat this as an implementation snapshot. |
| `NOTIFICATIONS_BUGFIX_REPORT.md` | [Notifications](../features/notifications.md) |

## Archive contents

- Analytics: `ANALYTICS_EXPORT.md`, `ANALYTICS_IMPLEMENTATION.md`, `ANALYTICS_IMPROVEMENTS.md`, `analytics-documents.md`.
- Authentication: `API_KEYS_OAUTH_RECAPTCHA.md`, `MOBILE_OAUTH_RECAPTCHA_VERIFICATION.md`, `RECAPTCHA_AND_GOOGLE_OAUTH.md`.
- Appointments and consultation: `APPOINTMENT_NOTIFICATIONS.md`, `CONSULTATION_OUTCOME_LINKING.md`.
- Backend and dashboard analysis: `BACKEND_PENDING_UPDATES_ANALYSIS.md`, `DASHBOARD_DYNAMIC_STATS.md`, `DASHBOARD_FIX.md`.
- Documents and EMR: `DOCUMENT_ALLOW_VIEW_PERSISTENCE_FIX.md`, `DOCUMENT_ROUTES_ALIGNMENT.md`, `EMR_ALIGNMENT_VERIFICATION.md`, `EMR_IMPLEMENTATION_VERIFICATION.md`, `PATIENT_DOCUMENTS_AND_NOTIFICATIONS.md`, `PRESCRIPTION_CROSS_MODULE_IMPLEMENTATION.md`, `REVISION_IMPLEMENTATION.md`.
- Health chat: `HEALTHCHAT_COMPACTNESS_SCAN.md`, `HEALTHCHAT_MERGE_FIXES.md`.
- Notifications and inventory: `IMPLEMENTATION_STATUS_NOTIFICATION_PREFERENCES.md`, `MEDICINE_REQUEST_AND_NOTIFICATIONS_ANALYSIS.md`, `NOTIFICATION_PREFERENCES_IMPLEMENTATION.md`, `NOTIFICATIONS_BUGFIX_REPORT.md`, `NOTIFICATIONS_SYSTEM.md`, `QUICK_REFERENCE_MEDICINE_REQUESTS.md`, `STOCK_RESERVATION_FIX_SUMMARY.md`.
- Review workflow: `PENDING_REVIEW-IMPLEMENTATION.md`.
