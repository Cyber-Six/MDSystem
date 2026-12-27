# Role Management System

## Overview

An explicitly empty permission list clears a template’s grants. Saving permissions updates assigned staff within the same database transaction and records grant and branch changes. Revoking sessions records who requested the action, the account and the number of sessions, without saving tokens. For a partial bulk failure, refresh the session list and retry as needed.

Before confirming an administrator transfer, verify the recipient. **Leave verification** removes the form from view. The pending transfer expires ten minutes after initiation.

Open **Management** and choose a workspace. **Staff & Roles** covers staff accounts, templates and administrator transfer. **Patients** covers patient accounts and session monitoring. **System** covers catalogs, schedules and system health. Available tabs depend on permissions. Administrators can also open **Data Quality**, **Staff & Roles > Access Reviews** and the **Service Targets**, **Recovery** and **Integrations** tabs under **System**. See [staff operations](../development/staff-workflow-roadmap.md) for review and reconciliation steps.

For staff changes, select the account, choose a role, branch or status, then verify the name, email and new value before confirming. If the update cannot be confirmed, reload the list and verify the saved value before retrying.

For read-only monitoring, grant **System Management > System Status** in a role template. See [System Status](../operations/system-status.md) for separate diagnostic grants and reporting limits.

Role assignments, templates, direct grants and administrator transfer require administrator access. User and service operations have their own grants. The staff portal displays only sections and actions available to the signed-in account. The API verifies each action independently.

**Patients > Current Sessions** loads a snapshot of ongoing patient sign-ins when you open the tab. Select **Refresh Sessions** to update it. The list groups sessions by patient account and shows the number of unexpired sessions and the latest recorded session update. A current sign-in can remain valid while the patient is away. Staff sessions are available under **Staff & Roles > Staff Accounts**.

In **Patient Accounts**, **Mark as Protected** saves the protection status on the patient profile. The account list and permissions read that saved profile. **Remove protection** uses the account's underlying Student or Employee identity when restoring its profile type.

Medical administrators open **System > System Schedules**. Use **One-time jobs** to schedule semester inactivation or delete selected patients. Use **Recurring schedules** to configure deletion based on inactivity and sign-in history. See [Patient account schedules](../operations/scheduler.md#patient-account-schedules).

Staff operations are exclusive to administrators under **Staff & Roles > Staff Accounts**. Open an account to edit its title, suspend or restore access, view the activity log, or expand Staff sessions. The session list shows staff portal sign-ins and recent activity signals. Active means a visible staff portal reported recent interaction. Away means it reported inactivity or a hidden tab. No recent signal means the portal has not reported lately. These signals describe portal use and can expire when the browser closes or loses connectivity. Older Staff Operations grants in the database are ignored.

The [action catalog](../../Backend/services/authorization/actions.json) defines the supported keys and labels.

In **Role Templates**, select a permission name to open its manual. The manual explains what the grant allows and shows related workflows and prerequisites when available. Use the separate switch to edit a grant. Under **System Management > System Catalog**, expand a catalog group to see its individual permissions.

Each template grant carries a campus scope. When staff have a single campus designation, their clinical grants stay within the intersection of that designation and the template scope. Global administration and service operations require a grant covering Both. The role editor preserves existing action scopes when changing other actions.

Search Patient appears automatically when staff can view at least one patient record tab: Personal, Medical, Dental, Consultations, Appointments, Medicine Requests, or Documents. The search uses the campuses covered by those permissions and the staff member's designation. Patient pickers in Appointments, Notifications, and Inventory use the permission for their own workflow. The former standalone Find patients grant no longer authorizes search. Existing database entries for it can remain in place.

Medicine request revision needs a patient resubmission workflow on web and mobile. The current catalog leaves that action out. Cross-sender notification history and standard form generation are exposed through their protected endpoints. The staff portal does not have standalone controls for those two actions. Scheduled job permissions cover the scheduler operations across both campuses. Rechecking a specific operator’s domain grants when a scheduled job runs remains an open item.

### Raspberry Pi upgrade

Apply [the staff actions migration](../../schemas/migrations/20261216_staff_actions.psql) to the intended PostgreSQL database before deploying the updated staff and patient APIs. The Pi pull service stops automatic adoption when a tracked migration changes. Follow the [manual adoption procedure](../operations/raspy-pull.md) for this release.

Fresh Compose setups and Pi QA database resets run the staff actions migration through the updated setup. QA deployments also apply it to existing QA databases. Use the command below to upgrade an existing production database in place.

From the target checkout on the Pi after backing up the database, run the migration against the existing Compose project.

```bash
docker compose exec -T postgres sh -ec 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' < schemas/migrations/20261216_staff_actions.psql
```

The migration adds the action labels and copies existing grants to narrower read permissions while retaining database records used by the previous release. It does not create newly delegated administrative grants or grant the new write actions. Prepare explicit grants for the split write workflows as part of the cutover. Recheck branch scope and refresh staff sessions after upgrading. Do not use the QA database reset for this upgrade.

**Endpoint:** `POST /rolemanagement/admin` (requires JWT auth)

Role Management uses a separate IP rate-limit bucket from staff authentication. Its default is 60 requests per 60 seconds, configurable with `ROLE_MANAGEMENT_RATE_LIMIT_MAX_REQUESTS` and `ROLE_MANAGEMENT_RATE_LIMIT_WINDOW`. Staff sharing an IP share this limit. Authentication and admin authorization remain required.

---

## Schema Change Notes

### 2026-04-16 - Role Template Query Alignment
- Added `roleTemplates: [PermissionTemplate!]!` to `Query` as an array alias for template listing.
- Kept `listPermissionTemplates` and `getPermissionTemplate` for backward compatibility.
- Frontend entangled permission fetch removed deprecated `permissionTemplate` query usage and now reads `getStaffPermissions(userId)`.
- Result: role-management frontend queries align with live schema and avoid invalid-field runtime failures.

---

## Key Concepts

### Permission Model
- **Granular Permissions:** Individual permission keys (e.g., `profile_allow_view`, `emr_allow_edit`) with branch designations (Manila, QuezonCity, Both)
- **Module-Level Permissions:** High-level toggles (Appointments, Inventory, Medical Records, etc.) that map to multiple granular keys
- **Permission Templates:** Reusable permission sets for common roles (Admin, Doctor, Nurse, etc.)
- **Module summary:** A module shows as available when at least one associated grant is enabled. Grant individual actions in the editor.

### Identity & Roles
- **Identity Types:** Medical, Employee, Student, Superior
- **Roles:** Dynamic strings (any text), optionally linked to permission templates
- **CredentialsStatus:** Active, Unverified, Suspended

### Branches
Permissions can be designated for specific locations:
- `Manila`
- `QuezonCity`
- `Both` (access to both locations)

---

## GraphQL API

### Queries

**Staff Accounts:**
- `listStaffAccounts(status: CredentialsStatus, location: Designation): StaffAccountList!`
- `getStaffAccount(userId: ID!): StaffAccount`
- `listStaffSessions(userId: ID!): StaffSessionList!`

**Medical Personnel:**

- `listMedicalPersonnel(role: String, designation: Designation, isActive: Boolean): MedicalPersonnelList!`
- `getMedicalPersonnel(userId: ID!): MedicalPersonnel`

**Permissions:**
- `getStaffPermissions(userId: ID!): Permissions!` — All granular BranchPermission objects
- `getStaffModulePermissions(userId: ID!): ModulePermissionList!` — Module-level derived status

**Permission Templates:**
- `roleTemplates: [PermissionTemplate!]!`
- `listPermissionTemplates: PermissionTemplateList!`
- `getPermissionTemplate(templateId: ID!): PermissionTemplate`

**Sessions:**
- `listAllSessions(offset: Int!, limit: Int!): UserSessionPage!` — Current sessions grouped by patient account
- `listUserSessions(userId: ID!, offset: Int, limit: Int): [LinkedUserSession!]!` — Device sessions for a patient account
- `countActiveRefreshTokens: Int!` — Current patient session count

### Mutations

**Medical Personnel:**

Add Staff requires an Employee without a MedicalPersonnel record. Choose a non-administrator template. When creating staff or changing the role through updateStaffAccount, the template ID must match the role label. Creation grants staff membership and scoped permissions in the same transaction. An ineligible or duplicate assignment returns a conflict.

- `createMedicalPersonnel(input: CreateMedicalPersonnelInput!): MedicalPersonnelMutationResult!`
  - Input: `{ userId: ID!, title: String!, role: String!, designation: Designation!, templateId: ID }`
- `updateMedicalPersonnel(userId: ID!, input: UpdateMedicalPersonnelInput!): MedicalPersonnelMutationResult!`
  - Input: `{ title: String, role: String, designation: Designation, isActive: Boolean, templateId: ID }`
- `deleteMedicalPersonnel(userId: ID!, revertIdentity: Boolean): DeleteMedicalPersonnelResult!`

**Permissions:**
- `setStaffPermissionsStandard(userId: ID!, permissions: [StandardPermissionInput!]!, branch: Designation!): MutationResult!`
  - StandardPermissionInput: `{ key: String!, enabled: Boolean! }`
- `setStaffPermissionsExtended(userId: ID!, permissions: [ExtendedPermissionInput!]!, defaultBranch: Designation): MutationResult!`
  - ExtendedPermissionInput: `{ key: String!, enabled: Boolean!, branch: Designation }`
- `setStaffModulePermissions(userId: ID!, modules: [ModulePermissionInput!]!, branch: Designation!): MutationResult!`
  - ModulePermissionInput: `{ moduleId: String!, enabled: Boolean! }`
- `updateStaffAccount(userId: ID!, modules: [ModulePermissionInput!], status: AccountStatus): StaffAccountMutationResult!`

**Permission Templates:**
- `createPermissionTemplate(input: CreateTemplateInput!): TemplateMutationResult!`
  - Input: `{ label: String!, permissions: [ExtendedPermissionInput!]!, defaultBranch: Designation }`
- `updatePermissionTemplate(templateId: ID!, input: UpdateTemplateInput!): TemplateMutationResult!`
  - Input: `{ label: String, permissions: [ExtendedPermissionInput!], defaultBranch: Designation }`
- `deletePermissionTemplate(templateId: ID!): MutationResult!`
- `applyTemplateToStaff(userId: ID!, templateId: ID!): MutationResult!`

**Session Management:**
- `rotateStaffAnchor(userId: ID!): RotateAnchorResult!`

**Admin Transfer:**
- `initiateAdminTransfer(newAdminUserId: ID!, password: String!): InitiateAdminTransferResult!`
- `confirmAdminTransfer(verificationToken: String!): ConfirmAdminTransferResult!`

---

## Example Workflows

### Create Medical Staff with Template

```graphql
mutation CreateDoctor {
  createMedicalPersonnel(input: {
    userId: "123"
    title: "Doctor"
    role: "Senior Doctor"
    designation: Both
    templateId: "1"
  }) {
    ok
    message
    personnel { id role title designation isActive }
  }
}
```

### Set Module Permissions

```graphql
mutation UpdateModuleAccess {
  setStaffModulePermissions(
    userId: "123"
    modules: [
      { moduleId: "personalRecords", enabled: true }
      { moduleId: "appointments", enabled: true }
      { moduleId: "inventory", enabled: false }
    ]
    branch: Manila
  ) {
    ok
    message
  }
}
```

### Set Granular Permissions (Extended)

```graphql
mutation SetGranularAccess {
  setStaffPermissionsExtended(
    userId: "123"
    permissions: [
      { key: "emr_allow_view", enabled: true, branch: Manila }
      { key: "emr_allow_edit", enabled: true, branch: QuezonCity }
      { key: "profile_allow_view", enabled: true }
    ]
    defaultBranch: Both
  ) {
    ok
    message
  }
}
```

### Check User Permissions

```graphql
query UserAccess {
  getStaffAccount(userId: "123") {
    name
    status
    permissions {
      permissions { key label enabled branch }
      count
    }
    modulePermissions {
      modules { moduleId label enabled }
    }
  }
}
```

### Create & Apply Permission Template

```graphql
mutation CreateNurseTemplate {
  createPermissionTemplate(input: {
    label: "Nurse Standard"
    permissions: [
      { key: "emr_allow_view", enabled: true }
      { key: "appointment_allow_view_records", enabled: true }
      { key: "inventory_allow_view", enabled: true }
    ]
    defaultBranch: Both
  }) {
    ok
    template { id label permissionCount }
  }
}

mutation ApplyTemplate {
  applyTemplateToStaff(userId: "456", templateId: "1") {
    ok
    message
  }
}
```

### Admin Handoff

```graphql
mutation InitiateTransfer {
  initiateAdminTransfer(
    newAdminUserId: "456"
    password: "current-admin-password"
  ) {
    ok
    message
    verificationRequired
  }
}

mutation ConfirmTransfer {
  confirmAdminTransfer(
    verificationToken: "ABCD1234"
  ) {
    ok
    message
    oldAdminId
    newAdminId
  }
}
```

---

## Permission Keys

All granular permission keys (mapped to modules):

**Patient Search:** `profile_allow_view`, `emr_allow_view`

**Record Requests:** `emr_allow_approval`, `profile_allow_approval`, `appointment_allow_approval`, `medicine_request_allow_approve`

**Medical Records:** `emr_allow_view`, `emr_allow_edit`, `emr_allow_edit_catalogs`, `consultation_allow_view`, `consultation_allow_edit`, `profile_allow_view`, `profile_allow_edit`

**Dental Records:** `emr_allow_view`, `emr_allow_edit`, `emr_allow_set_dental_record`, `consultation_allow_view`, `consultation_allow_edit`

**Appointments:** `appointment_allow_approval`, `appointment_allow_view_records`, `appointment_allow_view_configuration`, `appointment_allow_edit_configuration`

**Inventory:** `inventory_allow_view`, `inventory_allow_edit`, `inventory_allow_dispense`, `inventory_allow_manage_requests`, `inventory_allow_prescribe`

**Health Chat** uses `health_chat_allow_queue`, `health_chat_allow_read`, `health_chat_allow_triage`, `health_chat_allow_reply`, `health_chat_allow_transfer` and `health_chat_allow_takeover`.

The role editor requires queue and read access for triage. Triage includes ticket decisions, urgency changes and temporary suspension or restoration of patient requests. Existing triage grants include all these actions within patient and branch scope. See [Health Chat](health-chat.md) and the [administrator guide](../manuals/admin-roles.md#health-chat-access).

**Analytics:** *(no keys mapped yet)*

**Special (not in any module):**
- `is_admin` — Admin access (label: `IS_ADMIN`)
- `is_staff` — Staff portal gate (label: `IS_STAFF`, auto-managed)
- `privileged_to_perform_on_superior` — Allows granted actions on Protected patients
- `profile_allow_update_email_identifier` — Update email identifier
- `announcement_allow_crud` — CRUD announcements

**Note:** Some keys appear in multiple modules (e.g., `emr_allow_view`). Union logic applies: permission enabled if ANY module using it is ON; revoked only if ALL modules using it are OFF.

---

## Database Schema

### UserCredentials

| Column | Type | Notes |
|--------|------|-------|
| id | INT | PK |
| email | VARCHAR | Unique |
| password_hash | VARCHAR | Hashed |
| identity | ENUM | Medical, Employee, Student, Superior |
| credentials_status | ENUM | Active, Unverified, Suspended |

### MedicalPersonnel

| Column | Type | Notes |
|--------|------|-------|
| id | INT | PK, FK to UserCredentials.id |
| role | VARCHAR | Free-form role string |
| title | VARCHAR | Job title |
| designation | ENUM | Manila, QuezonCity, Both |
| is_active | BOOLEAN | Active status |

### rolesTable

| Column | Type | Notes |
|--------|------|-------|
| id | INT | PK |
| label | VARCHAR | Unique permission label (e.g., "IS_ADMIN", "ALLOW_TO_VIEW_EMR") |
| description | VARCHAR | Human-readable description |

### rolesMap

| Column | Type | Notes |
|--------|------|-------|
| personnelId | INT | FK to MedicalPersonnel.id (composite PK with rolesId) |
| rolesId | INT | FK to rolesTable.id (composite PK with personnelId) |
| branch | ENUM | Manila, QuezonCity, Both |
| assignedBy | INT | FK to UserCredentials.id |

Row existence = permission granted. No record = not granted.

### rolesTemplate

| Column | Type | Notes |
|--------|------|-------|
| id | INT | PK |
| label | VARCHAR | Template name |
| created_by | INT | Creator user ID |
| created_at | TIMESTAMP | Creation time |

### rolesTemplateMap

| Column | Type | Notes |
|--------|------|-------|
| templateId | INT | FK to rolesTemplate.id |
| rolesId | INT | FK to rolesTable.id |
| branch | ENUM | Manila, QuezonCity, Both |
| created_at | TIMESTAMP | Creation time |

---

## Admin Transfer Protocol

See the [outgoing administrator procedure](../manuals/admin-transfer.md) and [successor checks](../manuals/admin-after-transfer.md). The [transaction](../../Backend/routes/admin/role-management/resolvers/wrapper/wrapper.js) assigns the successor the Admin role and Both designation, removes the outgoing administrator grant, clears the outgoing designation and upserts staff membership. The [grant helper](../../Backend/services/authorization/permit.js) changes the listed grants. Check other permissions explicitly. Leaving verification does not cancel a pending server request.

Secure handoff of admin privileges with multi-factor verification and audit logging.

**Flow:**
1. Current admin initiates with `newAdminUserId` and their `password`
2. Backend verifies the password and checks that the incoming admin is active, validated, and has an authenticator app enabled.
3. The current admin uses a 6-digit authenticator code when TOTP is enabled. Otherwise, the system sends an 8-digit code by email. In bootstrap mode, the current admin confirms after entering their password.
4. Current admin confirms with the code, or the bootstrap confirmation when that mode is enabled.
5. The backend checks the incoming admin's authenticator enrollment again while locking their account in the transfer transaction.
6. Audit log records all actions

**Requirements:**
- Current admin password authentication
- New admin must be active medical personnel with validated account
- The incoming admin must have an authenticator app enabled in every mode. Outside bootstrap, the outgoing admin must have email or authenticator 2FA enabled.
- Password failures locked after 3 attempts (Redis-based)
- Transfer initiation is rate-limited. Confirmations are capped at eight per admin in five minutes.
- Only one pending transfer at a time per admin

---

## Implementation Files

- **Endpoint:** `Backend/routes/admin/role-management/graphql.js`
- **Schema:** `Backend/routes/admin/role-management/schema.graphql`
- **Authorization:** `Backend/routes/admin/role-management/resolvers/admin/admin-resolver.js`
- **Business Logic:** `Backend/routes/admin/role-management/resolvers/wrapper/wrapper.js`
- **Permission Service:** `Backend/services/authorization/permit.js`
- **Redis Functions:** `Backend/config/redis.js` (session & admin transfer management)
- **Frontend Page:** `mds-staff/src/modules/role-management/role-management-page.jsx`
- **Frontend Service:** `mds-staff/src/modules/role-management/staff-service.js`
- **Permission Matrix:** `mds-staff/src/modules/role-management/components/permission-matrix.jsx`
- **Admin Transfer UI:** `mds-staff/src/modules/role-management/components/admin-transfer.jsx`

---

## Error Handling

Common error responses:

| Error | Cause |
|-------|-------|
| `Unauthorized` | Missing or invalid JWT token |
| `Admin access required.` | User lacks `is_admin` permission |
| `Staff account not found.` | Invalid user ID for staff operations |
| `Permission template not found.` | Invalid template ID |
| `Too many password failures.` | Admin transfer password lockout (3 attempts) |
| `Transfer already initiated.` | Rate limit on admin transfer initiation |
| `Invalid or expired verification token.` | OTP incorrect or expired |
| `Target user is not an active medical personnel.` | Admin transfer target validation |
| `Target user must have 2FA enabled.` | Admin transfer 2FA requirement |

## Catalog review

Apply `schemas/migrations/20261222_catalog_review.psql` after the employee catalog migration and before deploying the APIs. The setup and deployment scripts include both migrations. Back up existing data before rollout. No historical wording is inferred. New clinical rows snapshot the selected catalog name in `originalValue`. This captures the selection, not every character typed in the search field.

In **Record Catalog**, start with **All catalogs** and **Not validated**. Oral appliances have activation status and appear under **All entries**. Choose **Manage** on the original term, select a validated formatting variant and submit it for approval. The existing `catalogs_allow_transfer` grant now permits proposing an alias only. The old transfer endpoint returns HTTP 410. A different staff member with `catalogs_allow_status` reviews the proposal under **Pending approval**. This permission also allows reversing a mapping under **Aliases**. Catalog administration requires access to both campuses.

Only case, spaces and hyphens between letters can differ. Matching entries must share the same catalog and relevant allergen type or arch setting. Review clinical meaning independently. Distinct procedures, doses or uncertain matches should stay separate. A mapping never combines events or changes the stored selection. Staff record views show the original name with its standardized term. Name-based vaccination and dental procedure analytics use the approved term. Reversing the mapping restores separate grouping. Only unused entries can be archived. Historical references prevent renaming and deletion.

Patients can search the program, department and position pickers and request a missing option. Request only the institutional name. Staff with the corresponding edit grant can create an entry, associate an existing one or reject the request. Patients can reopen the picker to see recent decisions and select the approved option. Required fields still require a selection. Review decisions never write to a profile automatically.
