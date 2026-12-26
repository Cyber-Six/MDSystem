# Staff privilege review

> Historical snapshot. Use the [documentation index](../../README.md) for current guidance.

Review date 2026-12-16. This document records the original audit and design proposal. See [Role Management](../../features/role-management.md) for the implemented action catalog and rollout procedure.

**Decision proposed** — Keep Role Management exclusive to the administrator. Let the administrator delegate individual actions in Patient Management, Service Management and the clinical modules. Grant none of the newly delegable admin actions by default. The administrator keeps existing access.

The [server registry](../../../Backend/services/authorization/permit.js) defines 36 keys. The [staff template editor](../../../mds-staff/src/modules/role-management/role-permissions.js) represents 32, including the superior-account modifier. Two identity flags and two legacy role keys account for the difference.

Use one checkbox per independently assignable responsibility. Pair opposite decisions on the same case, such as approve and reject. Separate actions that change audience, clinical authority, retention, or many records at once. A heading shows how many actions are enabled. Opening a tab or selecting a parent must never silently grant all its actions.

## Documents first

The [patient tab](../../../mds-staff/src/modules/search-patient/components/documents-tab.jsx) uses a single management flag even to show certain status filters. The [record page](../../../mds-staff/src/modules/search-patient/patient-record-view.jsx) passes generation separately into consultation history. The [staff document routes](../../../Backend/routes/documents/document/document-staff.js) also cover templates, persisted documents and chat. Change all three surfaces together.

| Current grant | Proposed checkbox | What it allows |
|---|---|---|
| View | View document lists and status | See required and generated entries, missing items, history and pending filters. Exclude file content and sensitive structured details. |
| View | Open submitted files | Read uploaded evidence, including the corresponding private media. |
| View | Open issued documents | Read generated PDFs and structured prescription or certificate details. |
| Manage | Request or cancel a submission | Ask for an existing requirement or withdraw the request. |
| Manage | Upload on behalf of a patient | Submit a file without deciding whether it is acceptable. |
| Manage | Approve or reject submissions | Review the file and record the decision. Require submitted-file access. |
| Manage | Archive required documents | Remove an entry from active use while retaining history. |
| Manage plus admin | Add a custom patient requirement | Create a one-off requirement. If it also creates a reusable label, require the label grant or split that write first. |
| Generate | Preview document drafts | Browse templates, samples and patient previews. Limit the preview to authorized source data and keep it unissued. |
| Generate | Generate standard forms | Produce ordinary forms from an explicit list. Unknown types require classification first. |
| Generate | Issue medical certificates | Finalize certificates independently of prescriptions. |
| Generate | Issue prescriptions | Reuse the prescribing authority from Inventory for new prescriptions. Keep fulfillment of an approved request separate. |
| Generate | Share a document in chat | Attach an authorized file to the same patient's conversation. Require chat reply access and file access, including when generation sends it automatically. |

Keep inline viewing and downloading the same original file together when both return the same bytes. A separate download button cannot prevent saving those bytes. Protect alternate file URLs and [media](../../../Backend/routes/media/media.js) consistently. Keep template samples separate from live patient data in the implementation.

**Example assignments** — A records clerk gets lists, request/cancel and upload. A reviewer gets lists, submitted files and decisions. Neither gets archive, clinical issuance or chat sharing. A clinician who only issues certificates gets the necessary source reads, preview and certificate issuance. Show required reads before saving a role.

## Delegate administration by task

Before the redesign, the [dashboard](../../../mds-staff/src/pages/Dashboard.jsx) puts the [three administration sections](../../../mds-staff/src/modules/role-management/role-management-page.jsx) behind an admin-only route. The [admin resolvers](../../../Backend/routes/admin/role-management/resolvers/admin/admin-resolver.js) check administrator status per operation. Give Users and Services their own guarded navigation and scoped operations. Keep the existing role endpoint restricted while extracting those operations. Each item separated by a bullet below is one proposed checkbox.

| Area | Actions available for delegation | Boundary |
|---|---|---|
| Users and sessions | Find accounts • View session counts • Inspect sessions and login attempts • Revoke or restore one session • Revoke or restore all sessions for one user | Return only the fields needed. Check target account type and branch. |
| Patient accounts | Lock or unlock accounts • Mark or unmark superior accounts | Prevent self-approval of a change to protected status. |
| Patient account schedules | Schedule semester inactivation • Schedule selected patient deletions | Medical administrators review the scope or selection before confirming. The worker records the outcome and audit entries. |
| Activity log | Read audit history | Scope results to authorized accounts and events. A log reader gets no permission editor. |
| Staff operations | View personnel directory • Edit staff title • Suspend or reactivate staff • View or end staff sessions | Administrator only in Role Management → Staff Accounts. |
| Service Management → Documents | View reusable labels • Create or edit labels • Delete labels | Selecting an existing requirement needs no label maintenance rights. |
| Service Management → Programs | View programs • Create or edit programs • Delete programs | Keep school program maintenance independent of clinical catalogs. |
| Service Management → Catalogs | View clinical catalogs • Create or edit entries • Activate or retire entries • Transfer linked records • Delete entries | Consolidate overlapping EMR and service controls for the same data. Validate both ends of a transfer and show the affected count. Keep lookup of active choices available to authorized forms. |
| [Scheduled jobs](../../../Backend/routes/staff/schedules.js) | View schedules and previews • Create or edit schedules • Remove schedules • Run a job now | Require authority for the underlying job and its scope at scheduling and execution. A preview must be read-only. |

**Reserved Role Management** includes granting staff access, changing role assignments or effective permission scope, creating and applying templates, editing individual grants, promoting or removing staff identities and transferring administrator ownership. Keep role inspection inside that area. Do not expose a combined staff update mutation to a directory editor. Keep the existing transfer verification flow.

## Other modules

The middle column describes current behavior or overlap. Each bullet in the last column separates proposed grants unless the row describes a derived view.

| Module | Finding | Recommended actions |
|---|---|---|
| Patient search | The server's search module includes email identifier changes. The editor reuses six domain keys, including managing medicine requests. | Find patients by basic identifiers. Require a separate domain read for each tab. Derive navigation from available reads and keep search results minimal. |
| Pending requests and dashboard | Approval keys are repeated across sections. Profile approval appears in the server pending group but the editor puts it in personal records. | Derive each queue, count and alert from its domain read. Reuse that domain's decision grant. Remove duplicate editable switches. |
| [Personal records](../../../Backend/routes/profile/resolvers/medical/medical-resolver.js) | Profile view also reads login details. Edit includes branch and identifier changes. | View profiles and history • View account identifiers • Edit profile details • Change patient branch and identifier • Approve or reject profile changes |
| [Medical and dental records](../../../Backend/routes/emr/resolvers/medical/mutation.js) | Both use EMR view/edit. The same edit key covers dental history, medical history, emergency contacts and linking records. | View medical history • Edit medical history • View dental history • Edit dental history • Review record changes. Put contact edits under profile editing. Split mixed tickets by content or require rights to all included domains. |
| [Clinical entries](../../../Backend/routes/staff/emr/mutation.js) | Vital signs and dental chart writes already have dedicated keys. Linking to a ticket uses EMR edit. | Record or correct vital signs • Record or correct dental charts. Require the corresponding entry permission and ticket access to link. Keep catalog edits in Services. |
| [Consultations](../../../Backend/routes/consultation/consult/resolvers/medical/medical-resolver.js) | Edit covers creating, updating, submitting and reopening. | View consultations • Create and edit open notes • Finalize consultations • Reopen finalized consultations. Check embedded vitals, dental entries and document issuance separately. |
| [Appointments](../../../Backend/routes/appointment/resolvers/medical/medical-resolver.js) | Approval covers responses, attendance and scheduler cancellation. Configuration edits also cancel an entire date. | View bookings • Approve or decline bookings • Record attendance • Cancel bookings in bulk • View schedule settings • Edit dates, capacity and requirements • Change eligibility and whitelists. Use the same bulk grant for date and scheduler cancellation. |
| [Inventory](../../../Backend/routes/medical-inventory/inventory/resolvers/medical/medical-resolver.js) | Edit combines receiving, splitting and correcting stock. Configure covers item creation, updates and deletion. | View stock and batches • Receive stock • Split or adjust stock • Create or edit item definitions • Delete item definitions |
| [Medicine requests](../../../Backend/routes/medical-inventory/medicine-request/resolvers/medical/medical-resolver.js) | Reads and non-Approved status changes use Manage. Approved alone uses the approval key. | View requests • Request revisions • Approve or reject requests • Cancel requests. Tie completion to verified dispensing. Keep automatic expiry in the job workflow. |
| [Prescriptions](../../../Backend/routes/medical-inventory/prescription/resolvers/medical/medical-resolver.js) | Prescribe also permits reading prescription history. Issuance with a request ID checks dispense. | View prescription history • Issue prescriptions • Dispense against approved requests. Share clinical issuance with Documents. Validate patient, request, status and location before fulfillment. |
| [Health chat](../../../Backend/routes/health-chat/resolvers/medical/medical-resolver.js) | One access key covers reading, triage, messaging, extension, closure and transfer. Takeover requires admin. | View queue • Read conversations • Accept or reject tickets • Reply, extend and close assigned chats • Transfer assigned chats • Take over active chats. Preserve assignment and branch checks for messages, sockets and attachments. |
| [Announcements](../../../Backend/routes/info/announcement/announcement.js) | One CRUD key controls the management list, posting, editing and deletion. | View management list • Publish or edit announcements • Delete announcements. Keep ordinary feed reading separate. Only introduce a draft grant if a draft workflow exists. |
| [Notifications](../../../Backend/routes/staff/notifications.js) | Patient sends include groups. Sending to staff requires admin. | Notify individual patients • Notify patient groups • Notify staff • View delivery history across senders. Keep own receipts and acknowledgments with the sender or recipient. Limit recipient lookup to the allowed audience and branches. |
| [Analytics](../../../Backend/routes/analytics/analytics.js) | View and export are already distinct. Server module expansion lists view only. | View reports • Export reports. Require view for the same scope and intersect both branches on export. Keep single and batch report exports together. |
| Superior accounts | The current modifier is easy to confuse with changing a user's superior status. | Rename to “Include protected patients in permitted actions”. Require the underlying action and branch too. Review deliberate exceptions, including prescription checks passing false for strict superiority. |

## Remove stale entries and roll out safely

1. Retire `role_management_allow_access` and `role_management_allow_edit` from new grants. The active admin guard uses `is_admin`. Preserve old labels for history and reject them on writes. Treat `is_staff` as a system identity flag.
2. Deprecate `profile_allow_update_email_identifier`. The backend registry and module map reference it, but no matching enforcement was found. The actual branch/identifier mutation checks profile edit. Do not convert the unused key into new authority.
3. Define one action registry with display name, scope, prerequisites and owning module. Derive module summaries and template groups from it. Align [staff permission responses](../../../Backend/routes/staff/profile.js), [client context](../../../mds-staff/src/context/permissions-context.jsx), [template serialization](../../../mds-staff/src/modules/role-management/staff-service.js) and the editor. Stop inferring individual writes from module access. Missing grants default to denied.
4. Compare existing templates and individual overrides before conversion. Carry forward exact equivalents at their current scope. Produce a review list for broad grants and newly sensitive actions. Never expand Manage into every child automatically. Resolve ambiguous assignments before cutover. Test both direct application and template propagation because branch handling differs. Preserve a rollback snapshot and refresh cached permissions and active sessions after changes.
5. Start with Documents and separated admin navigation, then clinical decisions, chat, inventory and communications. Enforce actions on the server before exposing switches. Check both [staff](../../../Backend/staff.js) and [patient](../../../Backend/server.js) mounts. The patient process also initializes medical EMR, staff EMR, medical appointments, prescriptions and medical chat. Preserve patient web and mobile ownership flows.

## Acceptance checks for implementation

- For each action, test the grant alone with its required reads, a sibling grant alone, wrong branch, protected patient, revoked grant and administrator. Verify denied operations leave records, notifications, files, queues and socket deliveries unchanged.
- Verify a reviewer can decide but cannot upload or archive. Verify a preview creates no issued record or chat message. Verify a certificate issuer cannot issue a prescription through either entry point.
- Verify a schedule editor cannot run a job immediately, a user operator cannot assign roles, and a service editor cannot access templates or admin transfer. Check direct API requests as well as visible controls.
- Compare saved and reloaded grants for Manila, QuezonCity and Both, including old templates, individual exceptions, disabled children and partial module selection. Verify patient web and mobile receive only intended documents and notifications.
