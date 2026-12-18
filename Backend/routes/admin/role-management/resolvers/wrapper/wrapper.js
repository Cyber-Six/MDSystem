const db = require('../../../../../config/query.js');
const {
  permissions,
  getStaffPermissions,
  setStaffPermissionsExtended,
  setStaffPermissionsStandard,
  createPermissionTemplate,
  getPermissionTemplate,
  listPermissionTemplates,
  updatePermissionTemplate,
  deletePermissionTemplate,
  applyTemplateToStaff,
  propagateTemplatePermissions,
  isMedicalPermitted,
  MODULE_PERMISSION_MAP,
  MODULE_LABELS,
  setStaffModulePermissions,
  getStaffModulePermissions,
  clearMedicalPermits,
  PERMISSION_GROUP_DEFINITIONS,
  normalizeTemplatePermissionsInput,
} = require('../../../../../services/authorization/permit.js');
const {
  setKey,
  getKey,
  listUserSessionsWithMeta,
  scanAllRefreshSessions,
  scanAllRefreshSessionsWithMeta,
  revokeRefreshSession,
  getStaffAnchor,
  saveStaffAnchor,
  createAdminTransferSession,
  getAdminTransferSession,
  consumeAdminTransferSession,
  claimAdminTransferTotpStep,
  rateLimitIP,
  deleteAdminTransferSession,
  recordAdminTransferAttempt,
  getAdminActivePendingTransfer,
  recordAdminTransferPasswordFailure,
  isAdminTransferPasswordLocked,
  clearAdminTransferPasswordFailures,
} = require('../../../../../config/redis.js');
const { enqueueAdminTransferEmail } = require('../../../../../services/email/emailservice.js');
const { emitToUser, getIO } = require('../../../../../config/sockets');
const { generateOTP, verifyPassword, 
  delayRandom, generateUUID } = require('../../../../../utils/security.js');
const { isTotpAvailable, decryptTotpSecret, totpMatchStep } = require('../../../../../utils/totp.js');
const crypto = require('crypto');
const { isAccessTokenExpired, getLiveAccessTokens, staffPresenceKey, isValidUserId } = require('../../../../../utils/access-token-session');
const logger = require('../../../../../utils/logger.js');
const { throwGraphQLError } = require('../../../../../utils/graphql-helper.js');

const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../../../../../.env") });

const REFRESH_SESSION_TTL_SECONDS = Number(process.env.JWT_REFRESH_EXPIRATION) || 604800;
const REFRESH_SESSION_TTL_MS = REFRESH_SESSION_TTL_SECONDS * 1000;
const USER_IDENTITY_ENUM_CANDIDATES = ['userIdentity', 'userIdentity_new'];
const REQUIRED_USER_IDENTITY_VALUES = ['Student', 'Employee', 'Superior'];
const SEMESTRAL_ALLOWED_IDENTITIES = ['Student', 'Employee'];
const USER_LIST_BRANCH_VALUES = ['Manila', 'QuezonCity', 'Both'];
const USER_LIST_IDENTITY_VALUES = ['Student', 'Employee', 'Medical', 'Superior'];
const USER_LIST_STATUS_VALUES = ['Unverified', 'Active', 'Inactive', 'Locked'];
const PATIENT_IDENTITY_VALUES = ['Student', 'Employee', 'Superior'];
const PATIENT_DELETION_MAX_BATCH = 500;
const PATIENT_DELETION_MAX_LIMIT = 200;
const AUDIT_LOG_MAX_PAGE_SIZE = 100;

async function applyPermissionChangeWithAudit({ actorId, userId, action, details, apply }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await apply(client);
    await db.setSystemAuditLog({
      client, eventType: 'ROLE_PERMISSION_CHANGE', actorId, actorType: 'Staff',
      targetId: String(userId), action, details: JSON.stringify(details), changedBy: 'Medical',
    });
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * ─── PERMISSIONS REFACTORING ──────────────────────────────────────────────
 * 
 * MIGRATION: Unified Permission Type (BranchPermission)
 * 
 * This module has been refactored to use a unified BranchPermission type across
 * all permission queries and mutations. This ensures consistency and scalability.
 * 
 * BEFORE (Old Structure):
 *   type Permissions {
 *     is_admin: Boolean!
 *     is_staff: Boolean!
 *     emr_allow_view: Boolean!
 *     ... 20+ individual boolean fields
 *   }
 * 
 * AFTER (New Structure):
 *   type BranchPermission {
 *     key: String!           # Permission key (e.g., "emr_allow_view")
 *     label: String!         # Permission label (e.g., "ALLOW_TO_VIEW_EMR")
 *     enabled: Boolean!      # Whether permission is granted
 *     branch: Designation    # Branch assignment (Manila, QuezonCity, Both)
 *   }
 * 
 *   type Permissions {
 *     permissions: [BranchPermission!]!
 *     count: Int!
 *   }
 * 
 * BENEFITS:
 *   ✓ Scalable: Add new permissions without schema changes
 *   ✓ Consistent: Same format for StaffPermissions, Permissions, templates
 *   ✓ Branch-aware: Each permission has explicit branch assignment
 *   ✓ Maintainable: Single source of truth for permission structure
 * 
 * IMPACT:
 *   - SQL queries now use json_object_agg to map labels to branches
 *   - Helper function converts label->branch map to BranchPermission array
 *   - Permission checks use hasPermission() utility instead of direct property access
 *   - All StaffAccount queries return unified permission format
 * ────────────────────────────────────────────────────────────────────────────
 */

// ─── HELPERS ──────────────────────────────────────────────────────────────────

/**
 * Convert label->branch map to BranchPermission array format
 * @param {Object} labelToBranchMap - Map of label -> branch (from database query)
 * @returns {Array} Array of BranchPermission objects
 */
function labelsAndBranchesToBranchPermissions(labelToBranchMap) {
  const activePermissions = new Map(Object.entries(labelToBranchMap || {}));
  
  const permsList = [];
  for (const [key, label] of Object.entries(permissions)) {
    const enabled = activePermissions.has(label);
    permsList.push({
      key,
      label,
      enabled,
      branch: enabled ? activePermissions.get(label) : null
    });
  }
  
  return permsList;
}

/**
 * Check if staff has a specific permission enabled
 * @param {Array} branchPermissions - Array of BranchPermission objects
 * @param {string} permissionKey - Permission key to check (e.g., 'is_staff')
 * @returns {boolean} True if permission is enabled
 */
function hasPermission(branchPermissions, permissionKey) {
  const perm = branchPermissions?.find(p => p.key === permissionKey);
  return perm?.enabled || false;
}

/**
 * Derive module-level permissions from a BranchPermission array (in-memory, no DB hit)
 * @param {Array} branchPermissions - Array of BranchPermission objects
 * @returns {{modules: Array<{moduleId: string, label: string, enabled: boolean}>, count: number}}
 */
function deriveModulePermissions(branchPermissions) {
  const enabledKeys = new Set();
  for (const p of branchPermissions) {
    if (p.enabled) {
      enabledKeys.add(p.key);
    }
  }

  const modules = [];
  for (const [moduleId, keys] of Object.entries(MODULE_PERMISSION_MAP)) {
    let enabled;
    if (keys.length === 0) {
      enabled = false;
    } else {
      enabled = keys.every(key => enabledKeys.has(key));
    }
    modules.push({
      moduleId,
      label: MODULE_LABELS[moduleId] || moduleId,
      enabled,
    });
  }

  return { modules, count: modules.length };
}

const DOCUMENT_PERMISSION_GROUP = PERMISSION_GROUP_DEFINITIONS.documents || null;
const DOCUMENT_PERMISSION_KEYS = DOCUMENT_PERMISSION_GROUP?.childKeys || [];

function getEnabledPermissionKeySet(permissionEntries) {
  const enabledKeys = new Set();

  for (const entry of permissionEntries || []) {
    if (!entry) continue;

    if (typeof entry === 'string') {
      enabledKeys.add(entry);
      continue;
    }

    const key = typeof entry.key === 'string' ? entry.key : null;
    if (!key) continue;

    const enabled = entry.enabled === undefined ? true : Boolean(entry.enabled);
    if (enabled) {
      enabledKeys.add(key);
    }
  }

  return enabledKeys;
}

function summarizeDocumentPermissionChanges(beforePermissions, afterPermissions) {
  const beforeEnabledKeys = getEnabledPermissionKeySet(beforePermissions);
  const afterEnabledKeys = getEnabledPermissionKeySet(afterPermissions);

  const before = DOCUMENT_PERMISSION_KEYS.filter((key) => beforeEnabledKeys.has(key));
  const after = DOCUMENT_PERMISSION_KEYS.filter((key) => afterEnabledKeys.has(key));

  const added = after.filter((key) => !beforeEnabledKeys.has(key));
  const removed = before.filter((key) => !afterEnabledKeys.has(key));

  return {
    changed: added.length > 0 || removed.length > 0,
    before,
    after,
    added,
    removed,
  };
}

async function logTemplateDocumentPermissionChange({
  client,
  eventType,
  action,
  actorId,
  templateId,
  templateLabel,
  changeSummary,
}) {
  if (!changeSummary?.changed) return;

  await db.setSystemAuditLog({
    client,
    eventType,
    actorId,
    actorType: 'Staff',
    targetId: null,
    action,
    details: JSON.stringify({
      templateId,
      templateLabel,
      documentPermissions: {
        before: changeSummary.before,
        after: changeSummary.after,
        added: changeSummary.added,
        removed: changeSummary.removed,
      },
      timestamp: new Date().toISOString(),
    }),
    changedBy: 'Medical',
  });
}

async function ensureUserIdentityEnumValues() {
  const enumTypesResult = await db.query(
    `SELECT typname
     FROM pg_type
     WHERE typtype = 'e'
       AND typname = ANY($1::text[])`,
    [USER_IDENTITY_ENUM_CANDIDATES]
  );

  const enumTypes = enumTypesResult.rows.map((row) => String(row.typname || ''));

  for (const enumType of enumTypes) {
    const labelsResult = await db.query(
      `SELECT e.enumlabel
       FROM pg_type t
       JOIN pg_enum e ON e.enumtypid = t.oid
       WHERE t.typname = $1`,
      [enumType]
    );

    const existingLabels = new Set(labelsResult.rows.map((row) => String(row.enumlabel || '')));

    for (const requiredValue of REQUIRED_USER_IDENTITY_VALUES) {
      if (existingLabels.has(requiredValue)) continue;

      // enumType is sourced from USER_IDENTITY_ENUM_CANDIDATES and pg_type, so this is safe.
      await db.query(`ALTER TYPE "${enumType}" ADD VALUE IF NOT EXISTS '${requiredValue}'`);
      existingLabels.add(requiredValue);
    }
  }
}

function normalizeOptionalScopeValue(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  if (!normalized || normalized.toLowerCase() === 'all') return null;
  return normalized;
}

function resolveSemestralIdentities(identities, res) {
  if (!Array.isArray(identities) || identities.length === 0) {
    return [...SEMESTRAL_ALLOWED_IDENTITIES];
  }

  const normalized = [...new Set(
    identities
      .map((value) => String(value || '').trim())
      .filter(Boolean)
  )];

  const invalid = normalized.filter((value) => !SEMESTRAL_ALLOWED_IDENTITIES.includes(value));
  if (invalid.length > 0) {
    throwGraphQLError(res)
      .message('identities must only include Student and/or Employee.')
      .status(400)
      .throw();
  }

  return normalized;
}

function validateSemestralScope(branch, department, res) {
  const normalizedBranch = normalizeOptionalScopeValue(branch);
  const normalizedDepartment = normalizeOptionalScopeValue(department);

  if (!normalizedBranch && !normalizedDepartment) {
    throwGraphQLError(res)
      .message('Either branch or department must be provided.')
      .status(400)
      .throw();
  }

  if (normalizedBranch && !['Manila', 'QuezonCity', 'Both'].includes(normalizedBranch)) {
    throwGraphQLError(res)
      .message('branch must be one of Manila, QuezonCity, or Both.')
      .status(400)
      .throw();
  }

  return { normalizedBranch, normalizedDepartment };
}

function normalizeDeletionIds(ids, res) {
  if (!Array.isArray(ids) || ids.length === 0) {
    throwGraphQLError(res)
      .message('ids must contain at least one patient account id.')
      .status(400)
      .throw();
  }

  const normalizedIds = [...new Set(
    ids
      .map((value) => String(value || '').trim())
      .filter(Boolean)
  )];

  if (normalizedIds.length === 0) {
    throwGraphQLError(res)
      .message('ids must contain at least one valid patient account id.')
      .status(400)
      .throw();
  }

  if (normalizedIds.length > PATIENT_DELETION_MAX_BATCH) {
    throwGraphQLError(res)
      .message(`A maximum of ${PATIENT_DELETION_MAX_BATCH} patient ids is allowed per delete request.`)
      .status(400)
      .throw();
  }

  return normalizedIds;
}

function resolveDeleteGuardRole(userRole, isAdminPermission) {
  const normalizedRole = String(userRole || '').trim().toLowerCase();
  if (normalizedRole === 'admin' || Boolean(isAdminPermission)) {
    return 'admin';
  }
  return normalizedRole || 'unknown';
}

function isAdminSelfDeleteAttempt(targetUserId, currentUserId, currentUserRole) {
  const normalizedTargetId = String(targetUserId || '').trim();
  const normalizedCurrentUserId = String(currentUserId || '').trim();
  const normalizedCurrentUserRole = String(currentUserRole || '').trim().toLowerCase();

  return Boolean(
    normalizedTargetId
      && normalizedCurrentUserId
      && normalizedCurrentUserRole === 'admin'
      && normalizedTargetId === normalizedCurrentUserId
  );
}

async function appendAccountDeleteAuditLog({
  client,
  actorId,
  actorRole,
  targetUserId,
  targetIdentity,
  previousStatus,
  deleteMode,
  actionType,
}) {
  const normalizedActionType = String(actionType || '').trim().toUpperCase();
  const normalizedDeleteMode = String(deleteMode || '').trim().toLowerCase();
  const normalizedTargetUserId = String(targetUserId || '').trim();
  const normalizedTargetIdentity = String(targetIdentity || '').trim() || 'Unknown';
  const normalizedPreviousStatus = String(previousStatus || '').trim() || 'Unknown';
  const normalizedActorId = String(actorId || '').trim();
  const normalizedActorRole = String(actorRole || '').trim().toLowerCase() || 'unknown';

  const isSoftDelete = normalizedActionType === 'SOFT_DELETE';
  const eventType = isSoftDelete ? 'ACCOUNT_SOFT_DELETE' : 'ACCOUNT_HARD_DELETE';
  const action = isSoftDelete ? 'SOFT_DELETE_ACCOUNT' : 'HARD_DELETE_ACCOUNT';

  await db.setSystemAuditLog({
    client,
    eventType,
    actorId: normalizedActorId,
    actorType: 'Staff',
    // targetId uses FK ON DELETE CASCADE, so hard-delete logs intentionally use null.
    targetId: isSoftDelete ? normalizedTargetUserId : null,
    action,
    details: JSON.stringify({
      targetUserId: normalizedTargetUserId,
      targetIdentity: normalizedTargetIdentity,
      previousStatus: normalizedPreviousStatus,
      actorRole: normalizedActorRole,
      actionType: normalizedActionType || 'UNKNOWN',
      deleteMode: normalizedDeleteMode || 'unknown',
      timestamp: new Date().toISOString(),
    }),
    changedBy: 'Medical',
  });
}

function quoteIdentifier(identifier) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(identifier || ''))) {
    throw new Error(`Invalid SQL identifier: ${identifier}`);
  }
  return `"${identifier}"`;
}

async function hasTableColumn(client, tableName, columnName) {
  const result = await client.query(
    `SELECT 1
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = $1
       AND column_name = $2
     LIMIT 1`,
    [tableName, columnName]
  );

  return result.rows.length > 0;
}

async function deleteRowsByIdColumnIfExists(client, tableName, columnName, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;

  const exists = await hasTableColumn(client, tableName, columnName);
  if (!exists) return 0;

  const query = `DELETE FROM ${quoteIdentifier(tableName)} WHERE ${quoteIdentifier(columnName)}::text = ANY($1::text[])`;
  const result = await client.query(query, [ids]);
  return Number(result.rowCount) || 0;
}

async function selectColumnValuesByFilter(client, {
  tableName,
  selectColumn = 'id',
  filterColumn = 'id',
  filterValues = [],
}) {
  if (!Array.isArray(filterValues) || filterValues.length === 0) return [];

  const [hasSelectColumn, hasFilterColumn] = await Promise.all([
    hasTableColumn(client, tableName, selectColumn),
    hasTableColumn(client, tableName, filterColumn),
  ]);

  if (!hasSelectColumn || !hasFilterColumn) return [];

  const query = `
    SELECT DISTINCT ${quoteIdentifier(selectColumn)}::text AS value
    FROM ${quoteIdentifier(tableName)}
    WHERE ${quoteIdentifier(filterColumn)}::text = ANY($1::text[])
  `;

  const result = await client.query(query, [filterValues]);
  return [...new Set(
    (result.rows || [])
      .map((row) => String(row.value || '').trim())
      .filter(Boolean)
  )];
}

async function deleteNonCascadeChildrenByRootIds(client, rootTableNames, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  if (!Array.isArray(rootTableNames) || rootTableNames.length === 0) return 0;

  const fkResult = await client.query(
    `SELECT
       tc.constraint_name,
       tc.table_name AS child_table,
       ccu.table_name AS parent_table,
       rc.delete_rule,
       array_agg(kcu.column_name ORDER BY kcu.ordinal_position) AS child_columns
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu
       ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
     JOIN information_schema.constraint_column_usage ccu
       ON tc.constraint_name = ccu.constraint_name
      AND tc.table_schema = ccu.table_schema
     JOIN information_schema.referential_constraints rc
       ON tc.constraint_name = rc.constraint_name
      AND tc.table_schema = rc.constraint_schema
     WHERE tc.constraint_type = 'FOREIGN KEY'
       AND tc.table_schema = 'public'
       AND ccu.table_schema = 'public'
       AND ccu.table_name = ANY($1::text[])
     GROUP BY tc.constraint_name, tc.table_name, ccu.table_name, rc.delete_rule`,
    [rootTableNames]
  );

  let totalDeleted = 0;
  const processedKeys = new Set();

  for (const row of fkResult.rows || []) {
    const deleteRule = String(row.delete_rule || '').toUpperCase();
    const childTable = String(row.child_table || '').trim();
    const childColumns = Array.isArray(row.child_columns) ? row.child_columns : [];

    if (!childTable || deleteRule === 'CASCADE') continue;
    if (rootTableNames.includes(childTable)) continue;
    if (childColumns.length !== 1) continue;

    const childColumn = String(childColumns[0] || '').trim();
    if (!childColumn) continue;

    const dedupeKey = `${childTable}.${childColumn}`;
    if (processedKeys.has(dedupeKey)) continue;
    processedKeys.add(dedupeKey);

    totalDeleted += await deleteRowsByIdColumnIfExists(client, childTable, childColumn, ids);
  }

  return totalDeleted;
}

async function getSemestralScopeSummary({ identities, normalizedBranch, normalizedDepartment }) {
  const summaryResult = await db.query(
    `WITH scoped_users AS (
       SELECT uc.id
       FROM "UserCredentials" uc
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       LEFT JOIN LATERAL (
         SELECT COALESCE(ed.label, ep.department) AS department
         FROM "patientUpdateLog" pul
         JOIN "profileRecord" pr ON pr.id = pul.id
         JOIN "employee_profile" ep ON ep."profileId" = pr.id
         LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
         WHERE pul."patientId" = uc.id
           AND pr.profile_type = 'Employee'
         ORDER BY pul.created_at DESC
         LIMIT 1
       ) latest_employee ON true
       WHERE uc.identity::text = ANY($1::text[])
         AND ($2::text IS NULL OR LOWER(COALESCE(up.branch::text, '')) = LOWER($2))
         AND ($3::text IS NULL OR LOWER(COALESCE(latest_employee.department, '')) = LOWER($3))
     )
     SELECT
       COUNT(*)::int AS scoped_count,
       COUNT(*) FILTER (
         WHERE COALESCE(uc.credentials_status::text, '') <> 'Inactive'
       )::int AS will_update_count
     FROM scoped_users su
     JOIN "UserCredentials" uc ON uc.id = su.id`,
    [identities, normalizedBranch, normalizedDepartment]
  );

  return {
    scopedCount: Number(summaryResult.rows?.[0]?.scoped_count) || 0,
    willUpdateCount: Number(summaryResult.rows?.[0]?.will_update_count) || 0,
  };
}

function normalizeMutableUserSessionRecord(record, expectedUserId) {
  const rawSession = record?.session;
  if (!rawSession || typeof rawSession !== 'object' || rawSession.role === 'medical') {
    return null;
  }

  const key = String(record.key || '').trim();
  const keyParts = key.split(':');
  const keyUserId = keyParts[1];
  const keyDeviceId = keyParts[2];

  const resolvedUserId = String(rawSession.userId ?? keyUserId ?? '').trim();
  if (!resolvedUserId || resolvedUserId !== expectedUserId) {
    return null;
  }

  const status = String(rawSession.status || 'active').trim().toLowerCase();
  if (!['active', 'revoked'].includes(status)) {
    return null;
  }

  const ttlSeconds = Number(record.ttlSeconds) || 0;
  if (ttlSeconds <= 0) {
    return null;
  }

  const deviceId = String(rawSession.deviceId || keyDeviceId || '').trim();
  if (!deviceId) {
    return null;
  }

  const refreshToken = typeof rawSession.refreshToken === 'string'
    ? rawSession.refreshToken.trim()
    : '';
  if (!refreshToken) {
    return null;
  }

  return {
    sessionKey: key || `rt:${expectedUserId}:${deviceId}`,
    session: rawSession,
    deviceId,
    status,
    ttlSeconds,
  };
}

function buildUserInfo(row) {
  const nameParts = [
    row.first_name,
    row.middle_name,
    row.last_name
  ].filter(Boolean);

  return {
    email: row.email,
    identity: row.identity,
    credentialsStatus: row.credentials_status,
    name: nameParts.join(' ') || row.email
  };
}

async function getMedicalPersonnelRecordById(medicalId, queryClient = db) {
  const normalizedMedicalId = String(medicalId || '').trim();
  if (!normalizedMedicalId) {
    return null;
  }

  const result = await queryClient.query(
    `SELECT mp.id::text AS id, uc.email
     FROM "MedicalPersonnel" mp
     LEFT JOIN "UserCredentials" uc ON uc.id = mp.id
     WHERE mp.id::text = $1
     LIMIT 1`,
    [normalizedMedicalId]
  );

  return result.rows?.[0] || null;
}

function toAuditPayloadString(payload) {
  if (payload === null || payload === undefined) {
    return null;
  }

  if (typeof payload === 'string') {
    try {
      const parsed = JSON.parse(payload);
      const redactVerificationCodes = (value) => {
        if (Array.isArray(value)) return value.map(redactVerificationCodes);
        if (!value || typeof value !== 'object') return value;

        return Object.fromEntries(Object.entries(value).map(([key, nestedValue]) => [
          key,
          /^(tokenPrefix|existingTokenPrefix|verificationTokenPrefix)$/i.test(key)
            ? '[redacted]'
            : redactVerificationCodes(nestedValue),
        ]));
      };

      return JSON.stringify(redactVerificationCodes(parsed));
    } catch {
      return payload.replace(/("(?:tokenPrefix|existingTokenPrefix|verificationTokenPrefix)"\s*:\s*")[^"]*(")/gi, '$1[redacted]$2');
    }
  }

  try {
    return JSON.stringify(payload);
  } catch {
    return String(payload);
  }
}

function buildTargetInitials({ targetId, firstName, middleName, lastName }) {
  const normalizedTargetId = String(targetId || '').trim();
  if (!normalizedTargetId) {
    return '----';
  }

  const normalizedLastName = String(lastName || '').trim().replace(/\s+/g, '');
  const firstInitial = String(firstName || '').trim().charAt(0).toUpperCase();
  const middleInitial = String(middleName || '').trim().charAt(0).toUpperCase();
  const targetInitials = `${normalizedLastName}${firstInitial}${middleInitial}`.trim();

  if (targetInitials) {
    return targetInitials;
  }

  const compactTargetId = normalizedTargetId.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!compactTargetId) {
    return '----';
  }

  return compactTargetId.slice(0, 12);
}

function toTimestampMs(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return numeric > 1e12 ? numeric : numeric * 1000;
}

function getSessionExpirationMs(session) {
  const explicitExpiration = toTimestampMs(session?.exp);
  if (explicitExpiration) {
    return explicitExpiration;
  }

  const updatedAt = toTimestampMs(session?.updatedAt);
  const createdAt = toTimestampMs(session?.createdAt);
  const lastTouchedAt = updatedAt || createdAt;

  if (!lastTouchedAt) {
    return null;
  }

  return lastTouchedAt + REFRESH_SESSION_TTL_MS;
}

function normalizeActiveRefreshSession(session, nowMs) {
  if (!session || session.userId === undefined || session.userId === null) {
    return null;
  }

  const role = String(session.role || '').toLowerCase();
  if (role && role !== 'patient') {
    return null;
  }

  const status = String(session.status || 'active').toLowerCase();
  if (status !== 'active') {
    return null;
  }

  const expMs = getSessionExpirationMs(session);
  if (expMs && expMs <= nowMs) {
    return null;
  }

  return {
    userId: String(session.userId),
    deviceId: String(session.deviceId || 'unknown'),
    role: role || 'patient',
    expMs,
    createdAtMs: toTimestampMs(session.createdAt),
    updatedAtMs: toTimestampMs(session.updatedAt),
  };
}

function compareSessionsByRecencyDesc(a, b) {
  const expDelta = (b.expMs || 0) - (a.expMs || 0);
  if (expDelta !== 0) return expDelta;

  const updatedDelta = (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
  if (updatedDelta !== 0) return updatedDelta;

  const createdDelta = (b.createdAtMs || 0) - (a.createdAtMs || 0);
  if (createdDelta !== 0) return createdDelta;

  const userIdOrder = a.userId.localeCompare(b.userId, undefined, { numeric: true, sensitivity: 'base' });
  if (userIdOrder !== 0) return userIdOrder;

  return a.deviceId.localeCompare(b.deviceId, undefined, { numeric: true, sensitivity: 'base' });
}

function isSessionMoreRecent(candidate, current) {
  return compareSessionsByRecencyDesc(candidate, current) < 0;
}

async function getPatientEmailMap(userIds) {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return new Map();
  }

  const result = await db.query(
    `SELECT uc.id::text AS "userId", uc.email
     FROM "UserCredentials" uc
     JOIN "Patients" p ON p.id = uc.id
     WHERE uc.id::text = ANY($1::text[])`,
    [userIds]
  );

  return new Map(
    result.rows.map((row) => [String(row.userId), row.email || 'unknown'])
  );
}

async function getActivePatientRefreshSessions() {
  const nowMs = Date.now();
  const allSessions = await scanAllRefreshSessions();
  const normalized = allSessions
    .map((session) => normalizeActiveRefreshSession(session, nowMs))
    .filter(Boolean);

  const candidateUserIds = [...new Set(normalized.map((session) => session.userId))];
  const patientEmails = await getPatientEmailMap(candidateUserIds);

  return normalized
    .filter((session) => patientEmails.has(session.userId))
    .map((session) => ({
      ...session,
      email: patientEmails.get(session.userId) || 'unknown',
    }));
}

async function getUserEmailMap(userIds) {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return new Map();
  }

  const result = await db.query(
    `SELECT uc.id::text AS "userId", uc.email
     FROM "UserCredentials" uc
     WHERE uc.id::text = ANY($1::text[])`,
    [userIds]
  );

  return new Map(
    result.rows.map((row) => [String(row.userId), row.email || 'unknown'])
  );
}

function normalizeScannedRefreshSession(record, nowMs) {
  if (!record || !record.session) {
    return null;
  }

  const ttlSeconds = Number(record.ttlSeconds);
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    return null;
  }

  const rawSession = record.session;
  const key = String(record.key || '');
  const parts = key.split(':');
  const keyUserId = parts[1];
  const keyDeviceId = parts[2];

  const sessionRefreshToken = typeof rawSession.refreshToken === 'string'
    ? rawSession.refreshToken.trim()
    : '';

  if (!sessionRefreshToken) {
    return null;
  }

  const userIdRaw = rawSession.userId ?? keyUserId;
  if (userIdRaw === undefined || userIdRaw === null || userIdRaw === '') {
    return null;
  }

  const status = String(rawSession.status || 'active').toLowerCase();
  if (status !== 'active') {
    return null;
  }

  const expMs = getSessionExpirationMs(rawSession) || (nowMs + ttlSeconds * 1000);
  if (!Number.isFinite(expMs) || expMs <= nowMs) {
    return null;
  }

  const updatedAtMs = toTimestampMs(rawSession.updatedAt);
  const createdAtMs = toTimestampMs(rawSession.createdAt);
  const lastActiveMs = updatedAtMs || createdAtMs || expMs;

  const deviceId = String(rawSession.deviceId || keyDeviceId || 'unknown');
  const userId = String(userIdRaw);

  return {
    sessionId: String(rawSession.sessionId || `${userId}:${deviceId}`),
    userId,
    deviceId,
    accessTokenExpired: isAccessTokenExpired(rawSession, nowMs),
    ttlSeconds,
    lastActiveMs,
    status,
    role: String(rawSession.role || 'unknown').toLowerCase(),
    expMs,
    createdAtMs,
    updatedAtMs,
  };
}

function getSessionActivityMs(session) {
  const updatedAtMs = Number(session?.updatedAtMs);
  if (Number.isFinite(updatedAtMs) && updatedAtMs > 0) {
    return updatedAtMs;
  }

  const createdAtMs = Number(session?.createdAtMs);
  if (Number.isFinite(createdAtMs) && createdAtMs > 0) {
    return createdAtMs;
  }

  const expMs = Number(session?.expMs);
  if (Number.isFinite(expMs) && expMs > 0) {
    const inferredIssuedAtMs = expMs - REFRESH_SESSION_TTL_MS;
    return inferredIssuedAtMs > 0 ? inferredIssuedAtMs : null;
  }

  return null;
}

async function getActiveRefreshSessionsAcrossUsers({ includeEmails = false } = {}) {
  const nowMs = Date.now();
  const scannedSessions = await scanAllRefreshSessionsWithMeta();
  logger.debug(
    `Scanned ${scannedSessions.length} refresh sessions from Redis.`
  );
  
  const normalizedSessions = scannedSessions
    .map((record) => normalizeScannedRefreshSession(record, nowMs))
    .filter(Boolean);

  if (!includeEmails || normalizedSessions.length === 0) {
    return normalizedSessions;
  }

  logger.info(`Identified ${normalizedSessions.length} active refresh sessions after normalization. Fetching user emails...`);
  const candidateUserIds = [...new Set(normalizedSessions.map((session) => session.userId))];
  const emailMap = await getUserEmailMap(candidateUserIds);

  return normalizedSessions.map((session) => ({
    ...session,
    email: emailMap.get(session.userId) || 'unknown',
  }));
}

// ─── QUERIES ──────────────────────────────────────────────────────────────────

const Query = {
  _listStaffAccounts: async (_, { status, location }, { user, res }) => {
    const result = await db.query(
      `SELECT
         uc.id, uc.email, uc.identity, uc.credentials_status,
         up.first_name, up.middle_name, up.last_name,
         mp.designation AS branch,
         mp.is_active,
         mp.role AS personnel_role,
         COALESCE(json_object_agg(rt.label, rm.branch) FILTER (WHERE rt.label IS NOT NULL), '{}'::json) AS label_branch_map,
         lla.last_login
       FROM "UserCredentials" uc
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       LEFT JOIN "rolesMap" rm ON rm."personnelId" = uc.id
       LEFT JOIN "rolesTable" rt ON rt.id = rm."rolesId"
       LEFT JOIN (
         SELECT user_id, MAX(attempted_at) AS last_login
         FROM "UserLoginAttempt"
         WHERE was_successful = true
           AND type = 'Medical'
         GROUP BY user_id
       ) lla ON lla.user_id = uc.id
       WHERE
          ($1::"CredentialStatus" IS NULL OR uc.credentials_status = $1::"CredentialStatus")
          AND ($2::"UserDesignation" IS NULL OR mp.designation = $2::"UserDesignation")
       GROUP BY uc.id, uc.email, uc.identity, uc.credentials_status,
                up.first_name, up.middle_name, up.last_name, mp.designation,
                mp.is_active, mp.role, lla.last_login
       ORDER BY up.last_name NULLS LAST, up.first_name NULLS LAST`,
      [status || null, location || null]
    );

    const staff = result.rows.map((row) => {
      const labelBranchMap = typeof row.label_branch_map === 'string' 
        ? JSON.parse(row.label_branch_map) 
        : row.label_branch_map || {};
      
      const branchPermissions = labelsAndBranchesToBranchPermissions(labelBranchMap);

      let staffStatus;
      if (row.is_active) {
        staffStatus = 'Active';
      } else {
        staffStatus = 'Suspended';
      }

      const nameParts = [
        row.first_name,
        row.middle_name ? `${row.middle_name[0]}.` : null,
        row.last_name,
      ].filter(Boolean);

      return {
        id: String(row.id),
        email: row.email,
        name: nameParts.join(' ') || row.email,
        role: row.personnel_role || null,
        branch: row.branch || 'Both',
        identity: row.identity,
        status: staffStatus,
        permissions: {
          permissions: branchPermissions,
          count: branchPermissions.length
        },
        modulePermissions: deriveModulePermissions(branchPermissions),
        credentialsStatus: row.credentials_status,
        lastLogin: row.last_login
          ? new Date(row.last_login).toLocaleString('en-US', {
              month: 'short', day: 'numeric', year: 'numeric',
              hour: '2-digit', minute: '2-digit',
            })
          : null,
      };
    });

    return { staff, count: staff.length };
  },

  _getStaffAccount: async (_, { userId }, { user, res }) => {
    const result = await db.query(
      `SELECT
         uc.id, uc.email, uc.identity, uc.credentials_status,
         up.first_name, up.middle_name, up.last_name,
         mp.designation AS branch,
         mp.is_active,
         mp.role AS personnel_role,
         COALESCE(json_object_agg(rt.label, rm.branch) FILTER (WHERE rt.label IS NOT NULL), '{}'::json) AS label_branch_map,
         lla.last_login
       FROM "UserCredentials" uc
       JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       LEFT JOIN "rolesMap" rm ON rm."personnelId" = uc.id
       LEFT JOIN "rolesTable" rt ON rt.id = rm."rolesId"
       LEFT JOIN (
         SELECT user_id, MAX(attempted_at) AS last_login
         FROM "UserLoginAttempt"
         WHERE was_successful = true
           AND type = 'Medical'
         GROUP BY user_id
       ) lla ON lla.user_id = uc.id
       WHERE uc.id = $1
       GROUP BY uc.id, uc.email, uc.identity, uc.credentials_status,
                up.first_name, up.middle_name, up.last_name, mp.designation,
                mp.is_active, mp.role, lla.last_login`,
      [userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    const labelBranchMap = typeof row.label_branch_map === 'string' 
      ? JSON.parse(row.label_branch_map) 
      : row.label_branch_map || {};
    
    const branchPermissions = labelsAndBranchesToBranchPermissions(labelBranchMap);

    let staffStatus;
    if (row.is_active) {
      staffStatus = 'Active';
    } else {
      staffStatus = 'Suspended';
    }

    const nameParts = [
      row.first_name,
      row.middle_name ? `${row.middle_name[0]}.` : null,
      row.last_name,
    ].filter(Boolean);

    return {
      id: String(row.id),
      email: row.email,
      name: nameParts.join(' ') || row.email,
      role: row.personnel_role || null,
      branch: row.branch || 'Both',
      identity: row.identity,
      status: staffStatus,
      permissions: {
        permissions: branchPermissions,
        count: branchPermissions.length
      },
      modulePermissions: deriveModulePermissions(branchPermissions),
      credentialsStatus: row.credentials_status,
      lastLogin: row.last_login
        ? new Date(row.last_login).toLocaleString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric',
            hour: '2-digit', minute: '2-digit',
          })
        : null,
    };
  },

  _searchUsers: async (_, { query, mdsOnly }, { user, res }) => {
    if (!query || query.trim().length < 2) {
      throwGraphQLError(res).message('Search query must be at least 2 characters.').status(400).throw();
    }

    const searchTerm = `%${query.trim()}%`;

    // Strictly search Employee identity only (Students excluded, Medical are already staff)
    const result = await db.query(
      `SELECT
         uc.id, uc.email, uc.identity, uc.credentials_status,
         up.first_name, up.middle_name, up.last_name,
         up.identifier,
         CASE WHEN mp.id IS NOT NULL THEN true ELSE false END AS is_medical_personnel
       FROM "UserCredentials" uc
       JOIN "UsersPersonal" up ON up.id = uc.id
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       WHERE
         uc.identity = 'Employee'
         AND ($3::boolean IS NOT TRUE OR uc.email LIKE '%.mds@tip.edu.ph')
         AND (
           uc.email ILIKE $1
           OR up.first_name ILIKE $1
           OR up.last_name ILIKE $1
           OR CONCAT(up.first_name, ' ', up.last_name) ILIKE $1
           OR CONCAT(up.first_name, ' ', up.middle_name, ' ', up.last_name) ILIKE $1
           OR CAST(up.identifier AS TEXT) ILIKE $1
           OR CAST(uc.id AS TEXT) = $2
         )
       ORDER BY up.last_name, up.first_name
       LIMIT 20`,
      [searchTerm, query.trim(), mdsOnly || false]
    );

    const users = result.rows.map(row => {
      const nameParts = [row.first_name, row.middle_name, row.last_name].filter(Boolean);
      return {
        id: String(row.id),
        email: row.email,
        name: nameParts.join(' ') || row.email,
        identity: row.identity,
        credentialsStatus: row.credentials_status,
        isMedicalPersonnel: row.is_medical_personnel,
      };
    });

    return { users, count: users.length };
  },

  _listMedicalPersonnel: async (_, { role, designation, isActive }, { user, res }) => {
    const result = await db.query(
      `SELECT
         mp.id, mp.role, mp.title, mp.designation, mp.is_active,
         NOT EXISTS (SELECT 1 FROM "rolesMap" rm JOIN "rolesTable" rt ON rt.id = rm."rolesId"
           WHERE rm."personnelId" = mp.id AND rt.label = 'IS_ADMIN') AS can_modify,
         uc.email, uc.identity, uc.credentials_status,
         up.first_name, up.middle_name, up.last_name
       FROM "MedicalPersonnel" mp
       JOIN "UserCredentials" uc ON uc.id = mp.id
       JOIN "UsersPersonal" up ON up.id = mp.id
       WHERE
         ($1::text IS NULL OR mp.role = $1)
         AND ($2::"UserDesignation" IS NULL OR mp.designation = $2::"UserDesignation")
         AND ($3::boolean IS NULL OR mp.is_active = $3::boolean)
       ORDER BY mp.id DESC`,
      [role || null, designation || null, isActive !== undefined ? isActive : null]
    );

    const personnel = result.rows.map(row => ({
      canModify: row.can_modify && String(row.id) !== String(user.id),
      id: row.id,
      role: row.role,
      title: row.title,
      designation: row.designation,
      isActive: row.is_active,
      user: buildUserInfo(row)
    }));

    return { personnel, count: personnel.length };
  },

  _getMedicalPersonnel: async (_, { userId }, { user, res }) => {
    const result = await db.query(
      `SELECT
         mp.id, mp.role, mp.title, mp.designation, mp.is_active,
         uc.email, uc.identity, uc.credentials_status,
         up.first_name, up.middle_name, up.last_name
       FROM "MedicalPersonnel" mp
       JOIN "UserCredentials" uc ON uc.id = mp.id
       JOIN "UsersPersonal" up ON up.id = mp.id
       WHERE mp.id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    return {
      id: row.id,
      role: row.role,
      title: row.title,
      designation: row.designation,
      isActive: row.is_active,
      user: buildUserInfo(row)
    };
  },

  _getSystemAuditLog: async (
    _,
    {
      medicalId,
      page = 1,
      pageSize = 10,
      sortDirection = 'DESC',
      eventType,
      actionKeyword,
      dateFrom,
      dateTo,
    },
    { user, res }
  ) => {
    const normalizedMedicalId = String(medicalId || '').trim();
    if (!normalizedMedicalId) {
      throwGraphQLError(res).message('medicalId is required.').status(400).throw();
    }

    const parsedPage = Number.parseInt(page, 10);
    const normalizedPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    const parsedPageSize = Number.parseInt(pageSize, 10);
    const normalizedPageSize = Number.isFinite(parsedPageSize) && parsedPageSize > 0
      ? Math.min(parsedPageSize, AUDIT_LOG_MAX_PAGE_SIZE)
      : 10;

    const normalizedSortDirection = String(sortDirection || 'DESC').trim().toUpperCase() === 'ASC'
      ? 'ASC'
      : 'DESC';

    const normalizedEventType = typeof eventType === 'string' && eventType.trim()
      ? eventType.trim()
      : null;

    const normalizedActionKeyword = typeof actionKeyword === 'string' && actionKeyword.trim()
      ? `%${actionKeyword.trim()}%`
      : null;

    const normalizeDateInput = (rawValue, endOfDay = false) => {
      if (typeof rawValue !== 'string') {
        return null;
      }

      const trimmed = rawValue.trim();
      if (!trimmed) {
        return null;
      }

      const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
        ? `${trimmed}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
        : trimmed;

      const parsed = new Date(normalized);
      if (Number.isNaN(parsed.getTime())) {
        return null;
      }

      return parsed.toISOString();
    };

    const normalizedDateFrom = normalizeDateInput(dateFrom, false);
    const normalizedDateTo = normalizeDateInput(dateTo, true);

    if (typeof dateFrom === 'string' && dateFrom.trim() && !normalizedDateFrom) {
      throwGraphQLError(res)
        .message('dateFrom must be a valid ISO date/date-time string.')
        .status(400)
        .throw();
    }

    if (typeof dateTo === 'string' && dateTo.trim() && !normalizedDateTo) {
      throwGraphQLError(res)
        .message('dateTo must be a valid ISO date/date-time string.')
        .status(400)
        .throw();
    }

    if (normalizedDateFrom && normalizedDateTo && new Date(normalizedDateFrom) > new Date(normalizedDateTo)) {
      throwGraphQLError(res)
        .message('dateFrom cannot be later than dateTo.')
        .status(400)
        .throw();
    }

    const offset = (normalizedPage - 1) * normalizedPageSize;

    try {
      const medicalRecord = await getMedicalPersonnelRecordById(normalizedMedicalId);
      if (!medicalRecord) {
        throwGraphQLError(res)
          .message(`No medical personnel record exists for medicalId ${normalizedMedicalId}.`)
          .status(404)
          .throw();
      }

      const queryParams = [
        normalizedMedicalId,
        normalizedEventType,
        normalizedActionKeyword,
        normalizedDateFrom,
        normalizedDateTo,
      ];

      const countResult = await db.query(
        `WITH staff_events AS (
           SELECT "createdAt", action::text AS action, event_type::text AS event_type,
                  "actorId", "changedBy"::text AS "changedBy", "targetId", details
           FROM "SystemAuditLog"
           WHERE "actorId"::text = $1 AND "changedBy"::text = 'Medical'
             AND UPPER(COALESCE(event_type::text, '')) <> 'AUDIT_LOG_ACCESS'
           UNION ALL
           SELECT attempted_at, CASE WHEN was_successful THEN 'LOGIN_SUCCESS' ELSE 'LOGIN_FAILED' END,
                  'LOGIN', user_id, 'Medical', NULL, NULL
           FROM "UserLoginAttempt" WHERE user_id::text = $1 AND type = 'Medical'
         )
         SELECT COUNT(*)::int AS total_count
         FROM staff_events sal
         WHERE sal."actorId"::text = $1
           AND sal."changedBy"::text = 'Medical'
           AND UPPER(COALESCE(sal."event_type"::text, '')) <> 'AUDIT_LOG_ACCESS'
           AND ($2::text IS NULL OR ($2 = '__NON_LOGIN__' AND COALESCE(sal."event_type", '') <> 'LOGIN') OR ($2 <> '__NON_LOGIN__' AND LOWER(COALESCE(sal."event_type"::text, '')) = LOWER($2)))
           AND ($3::text IS NULL OR sal."action"::text ILIKE $3)
           AND ($4::timestamptz IS NULL OR sal."createdAt" >= $4::timestamptz)
           AND ($5::timestamptz IS NULL OR sal."createdAt" <= $5::timestamptz)`,
        queryParams
      );

      const result = await db.query(
        `WITH staff_events AS (
           SELECT "createdAt", action::text AS action, event_type::text AS event_type,
                  "actorId", "changedBy"::text AS "changedBy", "targetId", details
           FROM "SystemAuditLog"
           WHERE "actorId"::text = $1 AND "changedBy"::text = 'Medical'
             AND UPPER(COALESCE(event_type::text, '')) <> 'AUDIT_LOG_ACCESS'
           UNION ALL
           SELECT attempted_at, CASE WHEN was_successful THEN 'LOGIN_SUCCESS' ELSE 'LOGIN_FAILED' END,
                  'LOGIN', user_id, 'Medical', NULL, NULL
           FROM "UserLoginAttempt" WHERE user_id::text = $1 AND type = 'Medical'
         )
         SELECT
           sal."createdAt" AS created_at,
           sal."action" AS action,
           sal."event_type" AS event_type,
           sal."actorId"::text AS actor_id,
           sal."changedBy"::text AS changed_by,
           sal."targetId"::text AS target_id,
           sal."details" AS payload,
           up.first_name AS target_first_name,
           up.middle_name AS target_middle_name,
           up.last_name AS target_last_name
         FROM staff_events sal
         LEFT JOIN "UsersPersonal" up ON up.id::text = sal."targetId"::text
         WHERE sal."actorId"::text = $1
           AND sal."changedBy"::text = 'Medical'
           AND UPPER(COALESCE(sal."event_type"::text, '')) <> 'AUDIT_LOG_ACCESS'
           AND ($2::text IS NULL OR ($2 = '__NON_LOGIN__' AND COALESCE(sal."event_type", '') <> 'LOGIN') OR ($2 <> '__NON_LOGIN__' AND LOWER(COALESCE(sal."event_type"::text, '')) = LOWER($2)))
           AND ($3::text IS NULL OR sal."action"::text ILIKE $3)
           AND ($4::timestamptz IS NULL OR sal."createdAt" >= $4::timestamptz)
           AND ($5::timestamptz IS NULL OR sal."createdAt" <= $5::timestamptz)
         ORDER BY sal."createdAt" ${normalizedSortDirection}
         OFFSET $6
         LIMIT $7`,
        [...queryParams, offset, normalizedPageSize]
      );

      const auditEntries = result.rows.map((row) => ({
        timestamp: row.created_at
          ? new Date(row.created_at).toISOString()
          : new Date(0).toISOString(),
        action: row.action || 'UNKNOWN_ACTION',
        event_type: row.event_type || 'UNKNOWN_EVENT',
        target_initials: buildTargetInitials({
          targetId: row.target_id,
          firstName: row.target_first_name,
          middleName: row.target_middle_name,
          lastName: row.target_last_name,
        }),
        target_id: row.target_id || null,
        payload: row.event_type === 'CONSULTATION_MANAGEMENT' ? null : toAuditPayloadString(row.payload),
        actorId: String(row.actor_id || normalizedMedicalId),
        changedBy: row.changed_by || 'Medical',
      }));

      const totalCount = Number(countResult.rows?.[0]?.total_count) || 0;

      await db.setSystemAuditLog({
        eventType: 'AUDIT_LOG_ACCESS',
        actorId: user.id,
        actorType: 'Staff',
        targetId: normalizedMedicalId,
        action: 'VIEW_STAFF_ACTIVITY_LOG',
        details: JSON.stringify({
          page: normalizedPage,
          pageSize: normalizedPageSize,
          eventType: normalizedEventType,
          actionKeyword: actionKeyword?.trim() || null,
          dateFrom: normalizedDateFrom,
          dateTo: normalizedDateTo,
          returnedCount: auditEntries.length,
        }),
        changedBy: 'Medical',
      });

      logger.info('System audit log fetched for medical personnel', {
        requestorId: String(user?.id || ''),
        medicalId: normalizedMedicalId,
        entryCount: auditEntries.length,
        totalCount,
        page: normalizedPage,
        pageSize: normalizedPageSize,
        sortDirection: normalizedSortDirection,
        filters: {
          eventType: normalizedEventType,
          actionKeyword: normalizedActionKeyword,
          dateFrom: normalizedDateFrom,
          dateTo: normalizedDateTo,
        },
      });

      return {
        entries: auditEntries,
        totalCount,
        page: normalizedPage,
        pageSize: normalizedPageSize,
      };
    } catch (error) {
      if (error?.name === 'GraphQLError') {
        throw error;
      }

      logger.error('Failed to fetch system audit log for medical personnel', {
        requestorId: String(user?.id || ''),
        medicalId: normalizedMedicalId,
        error: error.message,
      });

      throwGraphQLError(res)
        .message('Failed to fetch system audit log entries.')
        .status(500)
        .throw();
    }
  },

  _getStaffPermissions: async (_, { userId }, { user, res }) => {
    return await getStaffPermissions(userId);
  },

  _getStaffModulePermissions: async (_, { userId }, { user, res }) => {
    return await getStaffModulePermissions(userId);
  },

  _listUsers: async (_, { offset = 0, limit, search, branch, type, status, includeUnverified = false }, { user, res }) => {
    if (offset < 0) {
      throwGraphQLError(res).message('offset must be >= 0').status(400).throw();
    }

    if (limit < 1 || limit > 500) {
      throwGraphQLError(res).message('limit must be between 1 and 500').status(400).throw();
    }

    const normalizeOptionalFilter = (value) => {
      if (typeof value !== 'string') {
        return null;
      }

      const normalized = value.trim();
      if (!normalized || normalized.toLowerCase() === 'all') {
        return null;
      }

      return normalized;
    };

    const normalizeAllowedFilter = (value, allowedValues) => {
      const normalized = normalizeOptionalFilter(value);
      if (!normalized) {
        return null;
      }

      const resolved = allowedValues.find(
        (allowedValue) => allowedValue.toLowerCase() === normalized.toLowerCase()
      );

      return resolved || null;
    };

    const normalizedBranch = normalizeAllowedFilter(branch, USER_LIST_BRANCH_VALUES);
    const normalizedType = normalizeAllowedFilter(type, USER_LIST_IDENTITY_VALUES);
    const normalizedStatus = normalizeAllowedFilter(status, USER_LIST_STATUS_VALUES);
    const normalizedSearch = normalizeOptionalFilter(search);
    const shouldIncludeUnverified = Boolean(includeUnverified);
    const searchPattern = normalizedSearch ? `%${normalizedSearch}%` : null;

    const listResult = await db.query(
      `SELECT
         uc.id::text AS id,
         uc.email,
         COALESCE(uc.identity::text, 'Unknown') AS type,
         CASE
           WHEN COALESCE(uc.identity::text, '') = 'Medical' OR mp.id IS NOT NULL THEN 'medical'
           ELSE 'patient'
         END AS user_type,
         COALESCE(uc.credentials_status::text, 'Unknown') AS status,
         up.branch::text AS branch,
         NULLIF(
           TRIM(CONCAT_WS(
             ' ',
             up.first_name,
             CASE
               WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
               ELSE NULL
             END,
             up.last_name,
             up.suffix
           )),
           ''
         ) AS name,
         inactive_ticket.expires_at AS inactive_expires_at,
         lla.last_login
       FROM "UserCredentials" uc
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       LEFT JOIN LATERAL (
         SELECT
           pul.created_at,
           pul.created_at + INTERVAL '7 days' AS expires_at
         FROM "patientUpdateLog" pul
         WHERE pul."patientId" = uc.id
           AND pul.status IN ('InProgress', 'Pending', 'Revision', 'RevisionSubmitted')
         ORDER BY pul.created_at DESC
         LIMIT 1
       ) inactive_ticket ON true
       LEFT JOIN LATERAL (
         SELECT MAX(ula.attempted_at) AS last_login
         FROM "UserLoginAttempt" ula
         WHERE ula.user_id = uc.id
           AND ula.was_successful = true
           AND ula.type = (
             CASE
               WHEN COALESCE(uc.identity::text, '') = 'Medical' OR mp.id IS NOT NULL THEN 'Medical'
               ELSE 'Patient'
             END
           )::"userType"
       ) lla ON true
       WHERE
         ($3::text IS NULL OR LOWER(COALESCE(up.branch::text, '')) = LOWER($3))
         AND ($4::text IS NULL OR LOWER(COALESCE(uc.identity::text, '')) = LOWER($4))
         AND ($5::text IS NULL OR LOWER(COALESCE(uc.credentials_status::text, '')) = LOWER($5))
         AND (
           $7::boolean = true
           OR LOWER(COALESCE(uc.credentials_status::text, '')) <> 'unverified'
           OR LOWER(COALESCE($5::text, '')) = 'unverified'
         )
         AND (
           $6::text IS NULL
           OR uc.email ILIKE $6
           OR uc.id::text ILIKE $6
           OR TRIM(CONCAT_WS(
             ' ',
             up.first_name,
             CASE
               WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
               ELSE NULL
             END,
             up.last_name,
             up.suffix
           )) ILIKE $6
         )
       ORDER BY uc.id DESC
       OFFSET $1
       LIMIT $2`,
      [offset, limit, normalizedBranch, normalizedType, normalizedStatus, searchPattern, shouldIncludeUnverified]
    );

    const countResult = await db.query(
      `SELECT COUNT(*)::int AS total_count
       FROM "UserCredentials" uc
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       WHERE
         ($1::text IS NULL OR LOWER(COALESCE(up.branch::text, '')) = LOWER($1))
         AND ($2::text IS NULL OR LOWER(COALESCE(uc.identity::text, '')) = LOWER($2))
         AND ($3::text IS NULL OR LOWER(COALESCE(uc.credentials_status::text, '')) = LOWER($3))
         AND (
           $5::boolean = true
           OR LOWER(COALESCE(uc.credentials_status::text, '')) <> 'unverified'
           OR LOWER(COALESCE($3::text, '')) = 'unverified'
         )
         AND (
           $4::text IS NULL
           OR uc.email ILIKE $4
           OR uc.id::text ILIKE $4
           OR TRIM(CONCAT_WS(
             ' ',
             up.first_name,
             CASE
               WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
               ELSE NULL
             END,
             up.last_name,
             up.suffix
           )) ILIKE $4
         )`,
      [normalizedBranch, normalizedType, normalizedStatus, searchPattern, shouldIncludeUnverified]
    );

    const users = listResult.rows.map((row) => {
      const resolvedStatus = String(row.status || 'Unknown');
      const resolvedName = String(row.name || '').trim();
      const isUnverified = resolvedStatus.toLowerCase() === 'unverified' || !resolvedName;

      return {
        id: String(row.id),
        // Name is sourced from UsersPersonal only. Unverified users use a fixed placeholder.
        name: isUnverified ? 'Unverified User' : resolvedName,
        // Email is sourced from UserCredentials.email.
        email: row.email || '--',
        // Branch is sourced from UsersPersonal.branch only.
        branch: row.branch || '--',
        type: row.type || 'Unknown',
        userType: row.user_type || 'patient',
        status: resolvedStatus,
        inactiveExpiresAt: resolvedStatus.toLowerCase() === 'inactive' && row.inactive_expires_at
          ? new Date(row.inactive_expires_at).toISOString()
          : null,
        // Last login is sourced from UserLoginAttempt successful attempts only.
        lastLogin: row.last_login ? new Date(row.last_login).toISOString() : null,
      };
    });

    return {
      users,
      totalCount: Number(countResult.rows?.[0]?.total_count) || 0,
    };
  },

  _previewSemestralInactivation: async (_, { branch, department, identities }, { user, res }) => {
    const { normalizedBranch, normalizedDepartment } = validateSemestralScope(branch, department, res);
    const targetIdentities = resolveSemestralIdentities(identities, res);

    const { scopedCount, willUpdateCount } = await getSemestralScopeSummary({
      identities: targetIdentities,
      normalizedBranch,
      normalizedDepartment,
    });

    return {
      ok: true,
      message: scopedCount === 0
        ? `No ${targetIdentities.join(' or ')} accounts matched the selected scope.`
        : `${willUpdateCount} of ${scopedCount} account(s) will be set to Inactive.`,
      scopedCount,
      willUpdateCount,
    };
  },

  _searchPatientDeletionCandidates: async (_, { search, offset = 0, limit = 50 }, { user, res }) => {
    if (!Number.isInteger(offset) || offset < 0) {
      throwGraphQLError(res).message('offset must be >= 0').status(400).throw();
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > PATIENT_DELETION_MAX_LIMIT) {
      throwGraphQLError(res)
        .message(`limit must be between 1 and ${PATIENT_DELETION_MAX_LIMIT}`)
        .status(400)
        .throw();
    }

    const normalizedSearch = typeof search === 'string' ? search.trim() : '';
    const searchPattern = normalizedSearch ? `%${normalizedSearch}%` : null;
    const currentUserId = String(user?.id || '').trim();
    const { permitted: isCurrentUserAdminPermission } = currentUserId
      ? await isMedicalPermitted(currentUserId, permissions.is_admin)
      : { permitted: false };
    const currentUserRoleForGuard = resolveDeleteGuardRole(user?.role, Boolean(isCurrentUserAdminPermission));

    const listResult = await db.query(
      `WITH deletion_candidates AS (
         SELECT
           uc.id::text AS id,
           COALESCE(NULLIF(
             TRIM(CONCAT_WS(
               ' ',
               up.first_name,
               CASE
                 WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
                 ELSE NULL
               END,
               up.last_name,
               up.suffix
             )),
             ''
           ), 'Unverified User') AS name,
           COALESCE(uc.email, '--') AS email,
           COALESCE(up.branch::text, '--') AS branch,
           COALESCE(uc.identity::text, 'Unknown') AS type,
           COALESCE(uc.credentials_status::text, 'Unknown') AS status,
           COALESCE(uc.updated_at, NOW()) AS updated_at,
           CASE
             WHEN uc.credentials_status = 'Inactive'::"CredentialStatus"
               THEN COALESCE(uc.updated_at, NOW()) + INTERVAL '1 year'
             ELSE NULL
           END AS eligible_after,
           CASE
             WHEN mp.id IS NOT NULL THEN true
             ELSE false
           END AS is_medical_personnel,
           CASE
             WHEN mp.id IS NOT NULL THEN 'soft'
             ELSE 'hard'
           END AS deletion_mode,
           CASE
             WHEN $5::text = 'admin' AND uc.id::text = $4::text THEN true
             ELSE false
           END AS blocked,
           CASE
             WHEN $5::text = 'admin' AND uc.id::text = $4::text
               THEN 'Administrators cannot delete their own accounts.'
             ELSE NULL
           END AS blocked_reason
         FROM "UserCredentials" uc
         LEFT JOIN "Patients" p ON p.id = uc.id
         LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
         LEFT JOIN "UsersPersonal" up ON up.id = uc.id
         WHERE (
           p.id IS NOT NULL
           OR mp.id IS NOT NULL
         )
           AND (
             (
               uc.credentials_status = 'Inactive'::"CredentialStatus"
               AND COALESCE(uc.updated_at, NOW()) + INTERVAL '1 year' < NOW()
             )
             OR (
               $3::text IS NOT NULL
               AND uc.credentials_status = 'Locked'::"CredentialStatus"
             )
           )
           AND (
             $3::text IS NULL
             OR uc.email ILIKE $3
             OR uc.id::text ILIKE $3
             OR TRIM(CONCAT_WS(
               ' ',
               up.first_name,
               CASE
                 WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
                 ELSE NULL
               END,
               up.last_name,
               up.suffix
             )) ILIKE $3
           )
       )
       SELECT
         id,
         name,
         email,
         branch,
         type,
         status,
         updated_at,
         eligible_after,
         is_medical_personnel,
         deletion_mode,
         blocked,
         blocked_reason,
         CASE
           WHEN blocked = true THEN false
           ELSE true
         END AS eligible
       FROM deletion_candidates
       ORDER BY
         CASE
           WHEN status = 'Inactive' THEN 0
           WHEN status = 'Locked' THEN 1
           ELSE 2
         END,
         eligible_after ASC NULLS LAST,
         updated_at DESC,
         id DESC
       OFFSET $1
       LIMIT $2`,
      [offset, limit, searchPattern, currentUserId || null, currentUserRoleForGuard]
    );

    const countResult = await db.query(
      `SELECT COUNT(*)::int AS total_count
       FROM "UserCredentials" uc
       LEFT JOIN "Patients" p ON p.id = uc.id
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       LEFT JOIN "UsersPersonal" up ON up.id = uc.id
       WHERE (
         p.id IS NOT NULL
         OR mp.id IS NOT NULL
       )
         AND (
           (
             uc.credentials_status = 'Inactive'::"CredentialStatus"
             AND COALESCE(uc.updated_at, NOW()) + INTERVAL '1 year' < NOW()
           )
           OR ($1::text IS NOT NULL AND uc.credentials_status = 'Locked'::"CredentialStatus")
         )
         AND (
           $1::text IS NULL
           OR uc.email ILIKE $1
           OR uc.id::text ILIKE $1
           OR TRIM(CONCAT_WS(
             ' ',
             up.first_name,
             CASE
               WHEN up.middle_name IS NOT NULL AND up.middle_name <> '' THEN LEFT(up.middle_name, 1) || '.'
               ELSE NULL
             END,
             up.last_name,
             up.suffix
           )) ILIKE $1
         )`,
      [searchPattern]
    );

    return {
      patients: (listResult.rows || []).map((row) => ({
        id: String(row.id),
        name: row.name || 'Unverified User',
        email: row.email || '--',
        branch: row.branch || '--',
        type: row.type || 'Unknown',
        status: row.status || 'Unknown',
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
        eligibleAfter: row.eligible_after ? new Date(row.eligible_after).toISOString() : null,
        eligible: Boolean(row.eligible),
        isMedicalPersonnel: Boolean(row.is_medical_personnel),
        deletionMode: row.deletion_mode || 'hard',
        blocked: Boolean(row.blocked),
        blockedReason: row.blocked_reason || null,
      })),
      totalCount: Number(countResult.rows?.[0]?.total_count) || 0,
    };
  },

  _listStaffSessions: async (_, { userId }, { user, res }) => {
    if (!isValidUserId(userId)) {
      throwGraphQLError(res).message('Invalid staff ID').status(400).throw();
    }
    const [records, anchor] = await Promise.all([listUserSessionsWithMeta(String(userId)), getStaffAnchor(String(userId))]);
    const sessions = records.map(record => record.session).filter(session => session?.role === 'medical' && session.deviceId);
    const formattedSessions = await Promise.all(sessions.map(async session => {
      const isSignedIn = Boolean(anchor && session.sessionId === anchor &&
        session.status !== 'revoked' && getSessionExpirationMs(session) > Date.now());
      const tokens = isSignedIn ? getLiveAccessTokens(session) : [];
      const signals = await Promise.all(tokens.map(({ tokenId }) => getKey(staffPresenceKey(userId, tokenId))));
      return {
        deviceId: session.deviceId || 'unknown',
        status: isSignedIn ? 'Signed in' : 'Ended',
        presence: signals.includes('Active') ? 'Active' : signals.includes('Away') ? 'Away' : 'No recent signal',
        createdAt: new Date(session.createdAt).toISOString(),
        updatedAt: session.updatedAt ? new Date(session.updatedAt).toISOString() : null,
        expiresAt: session.exp ? new Date(session.exp).toISOString() : null,
        isCurrent: String(user.id) === String(userId) && tokens.some(({ tokenId }) => tokenId === user.jti),
      };
    }));

    return {
      sessions: formattedSessions,
      count: formattedSessions.length,
    };
  },

  _countActiveRefreshTokens: async (_, __, { user, res }) => {
    const activeSessions = await getActiveRefreshSessionsAcrossUsers();
    return activeSessions.length;
  },

  _countActiveUsersInDays: async (_, { days }, { user, res }) => {
    const normalizedDays = Number(days);

    if (!Number.isInteger(normalizedDays) || normalizedDays < 1 || normalizedDays > 365) {
      throwGraphQLError(res).message('days must be an integer between 1 and 365').status(400).throw();
    }

    const cutoffMs = Date.now() - normalizedDays * 24 * 60 * 60 * 1000;
    const activeSessions = await getActiveRefreshSessionsAcrossUsers();
    const activeUserIds = new Set();

    for (const session of activeSessions) {
      const activityMs = getSessionActivityMs(session);
      if (Number.isFinite(activityMs) && activityMs >= cutoffMs) {
        activeUserIds.add(String(session.userId));
      }
    }

    return activeUserIds.size;
  },

  _countMaxActiveUsersInHours: async (_, { hours }, { user, res }) => {
    const normalizedHours = Number(hours);

    if (!Number.isInteger(normalizedHours) || normalizedHours < 6 || normalizedHours > 72) {
      throwGraphQLError(res).message('hours must be an integer between 6 and 72').status(400).throw();
    }

    const nowMs = Date.now();
    const windowEndMs = nowMs + normalizedHours * 60 * 60 * 1000;
    const activeSessions = await getActiveRefreshSessionsAcrossUsers();
    const activeUserIds = new Set();

    for (const session of activeSessions) {
      const expMs = Number(session?.expMs);
      if (Number.isFinite(expMs) && expMs > nowMs && expMs <= windowEndMs) {
        activeUserIds.add(String(session.userId));
      }
    }

    return activeUserIds.size;
  },

  _listAllSessions: async (_, { offset = 0, limit }, { user, res }) => {
    if (offset < 0) {
      throwGraphQLError(res).message('offset must be >= 0').status(400).throw();
    }
    if (limit < 1 || limit > 100) {
      throwGraphQLError(res).message('limit must be between 1 and 100').status(400).throw();
    }

    const activeSessions = await getActiveRefreshSessionsAcrossUsers({ includeEmails: true });

    const groupedByUser = new Map();

    for (const session of activeSessions) {
      const userId = String(session.userId || 'unknown');
      const existing = groupedByUser.get(userId);

      if (!existing) {
        groupedByUser.set(userId, {
          userId,
          email: session.email || 'unknown',
          role: session.role || 'unknown',
          numberOfSessions: 1,
          latestSession: session,
        });
        continue;
      }

      existing.numberOfSessions += 1;
      if (!existing.email || existing.email === 'unknown') {
        existing.email = session.email || existing.email;
      }
      if (!existing.role || existing.role === 'unknown') {
        existing.role = session.role || existing.role;
      }

      if (isSessionMoreRecent(session, existing.latestSession)) {
        existing.latestSession = session;
      }
    }

    const sortedUsers = Array.from(groupedByUser.values()).sort((left, right) => {
      return compareSessionsByRecencyDesc(left.latestSession, right.latestSession);
    });

    const totalCount = sortedUsers.length;

    const sessions = sortedUsers
      .slice(offset, offset + limit)
      .map((entry) => {
        const latest = entry.latestSession;

        return {
          sessionId: latest.sessionId,
          userId: entry.userId,
          device: latest.deviceId,
          accessTokenExpired: latest.accessTokenExpired,
          ttlSeconds: Number(latest.ttlSeconds) || 0,
          numberOfSessions: Number(entry.numberOfSessions) || 0,
          lastActive: latest.lastActiveMs,
          status: latest.status,
          email: entry.email || 'unknown',
          role: entry.role || 'unknown',
          exp: latest.expMs,
        };
      });

    return {
      sessions,
      totalCount,
    };
  },

  _listUserSessions: async (_, { userId, offset = 0, limit = 10 }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    if (offset < 0) {
      throwGraphQLError(res).message('offset must be >= 0').status(400).throw();
    }

    if (limit < 1 || limit > 100) {
      throwGraphQLError(res).message('limit must be between 1 and 100').status(400).throw();
    }

    const normalizedUserId = String(userId);
    const sessionRecords = await listUserSessionsWithMeta(normalizedUserId);
    const nowMs = Date.now();

    const dedupedSessions = new Map();

    for (const record of sessionRecords) {
      const rawSession = record?.session;
      if (!rawSession || typeof rawSession !== 'object' || rawSession.role === 'medical') {
        continue;
      }

      const key = String(record.key || '');
      const keyParts = key.split(':');
      const keyUserId = keyParts[1];
      const keyDeviceId = keyParts[2];

      const resolvedUserId = String(rawSession.userId ?? keyUserId ?? '');
      if (!resolvedUserId || resolvedUserId !== normalizedUserId) {
        continue;
      }

      const status = String(rawSession.status || 'active').toLowerCase();
      if (!['active', 'revoked'].includes(status)) {
        continue;
      }

      const ttlSeconds = Number(record.ttlSeconds) || 0;
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
        continue;
      }

      const deviceId = String(rawSession.deviceId || keyDeviceId || 'unknown');
      const refreshToken = typeof rawSession.refreshToken === 'string'
        ? rawSession.refreshToken.trim()
        : '';

      if (!refreshToken) {
        continue;
      }

      const createdAtMs = toTimestampMs(rawSession.createdAt);
      const updatedAtMs = toTimestampMs(rawSession.updatedAt);
      const expMs = getSessionExpirationMs(rawSession) || (nowMs + ttlSeconds * 1000);
      const sortMs = updatedAtMs || createdAtMs || expMs || 0;

      const mappedSession = {
        deviceId,
        accessTokenExpired: isAccessTokenExpired(rawSession, nowMs),
        status,
        createdAt: createdAtMs ? new Date(createdAtMs).toISOString() : null,
        updatedAt: updatedAtMs ? new Date(updatedAtMs).toISOString() : null,
        ttlSeconds,
        expiresAt: Number.isFinite(expMs) && expMs > 0 ? new Date(expMs).toISOString() : null,
        _sortMs: sortMs,
      };

      const dedupeKey = `${deviceId}:${refreshToken}`;
      const existing = dedupedSessions.get(dedupeKey);

      if (!existing || sortMs > (existing._sortMs || 0)) {
        dedupedSessions.set(dedupeKey, mappedSession);
      }
    }

    const sessions = Array.from(dedupedSessions.values())
      .sort((left, right) => (right._sortMs || 0) - (left._sortMs || 0))
      .map(({ _sortMs, ...session }) => session);

    return sessions.slice(offset, offset + limit);
  },

  _patientActivityTimeline: async (_, { userId, offset, limit, from, before }, { user, res }) => {
    const start = from ? new Date(from) : null;
    const end = before ? new Date(before) : null;
    if (!userId || offset < 0 || limit < 1 || limit > 100 || (start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) || (start && end && start >= end)) {
      throwGraphQLError(res).message('Invalid timeline parameters').status(400).throw();
    }
    const result = await db.query(
      `SELECT timestamp, kind, label FROM (
         SELECT attempted_at AS timestamp, 'login' AS kind,
                CASE WHEN was_successful THEN 'Successful login' ELSE 'Failed login' END AS label
         FROM "UserLoginAttempt" WHERE user_id::text = $1 AND type = 'Patient'
         UNION ALL
         SELECT "createdAt" AS timestamp, 'activity' AS kind, action::text AS label
         FROM "SystemAuditLog" WHERE "actorId"::text = $1 AND "changedBy"::text = 'Patient'
       ) events
       WHERE ($4::timestamptz IS NULL OR timestamp >= $4::timestamptz)
         AND ($5::timestamptz IS NULL OR timestamp < $5::timestamptz)
       ORDER BY timestamp DESC, kind, label OFFSET $2 LIMIT $3`,
      [String(userId), offset, limit, start, end]
    );
    await db.setSystemAuditLog({ eventType: 'AUDIT_LOG_ACCESS', actorId: user.id, actorType: 'Staff', targetId: userId, action: 'VIEW_PATIENT_ACTIVITY_LOG', details: JSON.stringify({ offset, limit, from: start, before: end, returnedCount: result.rows.length }), changedBy: 'Medical' });
    return result.rows.map((row) => ({ timestamp: new Date(row.timestamp).toISOString(), kind: row.kind, label: row.label || 'UNKNOWN_ACTION' }));
  },

  _listUserLoginAttempts: async (_, { userId, offset = 0, limit = 10, from, before }, { user, res }) => {
    if (!userId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    if (offset < 0) {
      throwGraphQLError(res).message('offset must be >= 0').status(400).throw();
    }

    if (limit < 1 || limit > 100) {
      throwGraphQLError(res).message('limit must be between 1 and 100').status(400).throw();
    }

    const start = from ? new Date(from) : null;
    const end = before ? new Date(before) : null;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) || (start && end && start >= end)) {
      throwGraphQLError(res).message('Invalid login history date range').status(400).throw();
    }

    const result = await db.query(
      `SELECT
         attempted_at,
         was_successful,
         ip_address,
         user_agent
       FROM "UserLoginAttempt" ula
       WHERE ula.user_id = $1
         AND ula.type = 'Patient'
         AND ($4::timestamptz IS NULL OR attempted_at >= $4::timestamptz)
         AND ($5::timestamptz IS NULL OR attempted_at < $5::timestamptz)
       ORDER BY attempted_at DESC
       OFFSET $2
       LIMIT $3`,
      [userId, offset, limit, start, end]
    );

    return result.rows.map((row) => ({
      timestamp: row.attempted_at ? new Date(row.attempted_at).toISOString() : new Date(0).toISOString(),
      ip: row.ip_address || 'N/A',
      device: row.user_agent || 'Unknown Device',
      status: row.was_successful ? 'Success' : 'Failed',
    }));
  },

  _listPermissionTemplates: async (_, __, { user, res }) => {
    return await listPermissionTemplates();
  },

  _roleTemplates: async (_, __, { user, res }) => {
    const result = await listPermissionTemplates();
    return result?.templates || [];
  },

  _getPermissionTemplate: async (_, { templateId }, { user, res }) => {
    return await getPermissionTemplate(templateId);
  },
};

// ─── MUTATIONS ────────────────────────────────────────────────────────────────

const Mutation = {
  _createMedicalPersonnel: async (_, { input }, { user, res }) => {
    const { userId, title, role, designation, templateId } = input;

    // Validate required fields
    if (!userId || !title || !role || !designation) {
      throwGraphQLError(res).message('userId, title, role, and designation are required.').status(400).throw();
    }

    // Validate designation
    const validDesignations = ['Manila', 'QuezonCity', 'Both'];
    if (!validDesignations.includes(designation)) {
      throwGraphQLError(res).message('designation must be Manila, QuezonCity, or Both.').status(400).throw();
    }

    // Role is now a free-form string - no validation needed
    // It can match a template label or be any custom role name

    // ⚠️ SECURITY: Block direct Admin role assignment - only transfers allowed
    if (role === 'Admin') {
      throwGraphQLError(res)
        .message('Cannot directly assign Admin role. Admin privileges can only be granted through Admin Transfer.')
        .status(403)
        .throw();
    }

    // Validate that role matches an existing template label
    const templatesResult = await listPermissionTemplates();
    const matchingTemplate = templatesResult.templates.find(t => t.label === role);
    if (!matchingTemplate && !templateId) {
      throwGraphQLError(res)
        .message(`Role "${role}" does not match any existing Role Template. Only roles from Role Templates can be assigned.`)
        .status(400)
        .throw();
    }

    // If no templateId provided, auto-select the matching template
    const effectiveTemplateId = templateId || matchingTemplate?.id;

    // Use client for transaction
    const client = await db.db().connect();
    try {
      await client.query('BEGIN');

      // Verify user exists and has Employee identity
      const userResult = await client.query(
        `SELECT uc.id, md.id AS "medicalId", uc.identity FROM "UserCredentials" uc
        LEFT JOIN "MedicalPersonnel" md ON md.id = uc.id
        WHERE uc.id = $1
        LIMIT 1`,
        [userId]
      );

      if (userResult.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message('User not found.').status(404).throw();
      }

      const targetUser = userResult.rows[0];
      if (targetUser.identity !== 'Employee') {
        await client.query('ROLLBACK');
        throwGraphQLError(res)
          .message('Only Employee accounts can be elevated to Staff. Students and other identities are not eligible.')
          .status(409)
          .throw();
      }

      if (targetUser.medicalId) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message('MedicalPersonnel record already exists for this user.').status(409).throw();
      }

      // Insert MedicalPersonnel record
      const insertResult = await client.query(
        `INSERT INTO "MedicalPersonnel" (id, role, title, designation, is_active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING *`,
        [userId, role, title, designation]
      );

      const personnel = insertResult.rows[0];

      // Grant is_staff permission
      await setStaffPermissionsExtended({
        personnelId: String(userId),
        permissionsList: [{ key: 'is_staff', enabled: true }],
        assignedBy: String(user.id),
        defaultBranch: designation,
        client  // Pass client for transaction participation
      });

      // If template provided, apply permissions from template
      if (effectiveTemplateId) {
        await applyTemplateToStaff({
          personnelId: userId,
          templateId: effectiveTemplateId,
          assignedBy: user.id,
          staffBranch: designation,  // Staff's branch - all permissions inherit this
          client  // Pass client for transaction participation
        });
        logger.info(`Template ${effectiveTemplateId} applied to new medical personnel: userId=${userId}, staffBranch=${designation}`);
      }

      await client.query('COMMIT');

      logger.info(`MedicalPersonnel record created: userId=${userId}, role=${role}, by adminId=${user.id}`);

      return {
        ok: true,
        message: 'MedicalPersonnel record created successfully.',
        personnel: {
          id: personnel.id,
          role: personnel.role,
          title: personnel.title,
          designation: personnel.designation,
          isActive: personnel.is_active,
          user: null
        }
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error creating MedicalPersonnel: ${error.message}`);
      throwGraphQLError(res).message(error.message || 'Failed to create MedicalPersonnel record.').status(500).throw();
    } finally {
      client.release();
    }
  },

  _updateMedicalPersonnel: async (_, { userId, input }, { user, res }) => {
    const { title, role, designation, isActive, templateId } = input;
    if (isActive === false && (String(userId) === String(user.id) ||
      (await isMedicalPermitted(userId, permissions.is_admin)).permitted)) {
      throwGraphQLError(res).message('Cannot suspend this account.').status(403).throw();
    }

    // Validate at least one field provided
    if (title === undefined && role === undefined && designation === undefined && isActive === undefined && templateId === undefined) {
      throwGraphQLError(res)
        .message('At least one field (title, role, designation, isActive, templateId) must be provided.')
        .status(400)
        .throw();
    }

    // Validate designation if provided
    if (designation !== undefined) {
      const validDesignations = ['Manila', 'QuezonCity', 'Both'];
      if (!validDesignations.includes(designation)) {
        throwGraphQLError(res).message('designation must be Manila, QuezonCity, or Both.').status(400).throw();
      }
    }

    // If templateId provided, verify template exists
    if (templateId !== undefined) {
      const template = await getPermissionTemplate(templateId);
      if (!template) {
        throwGraphQLError(res).message('Permission template not found.').status(404).throw();
      }
    }

    // Verify MedicalPersonnel record exists
    const existingResult = await db.query(
      `SELECT id FROM "MedicalPersonnel" WHERE id = $1`,
      [userId]
    );

    if (existingResult.rows.length === 0) {
      throwGraphQLError(res).message('MedicalPersonnel record not found.').status(404).throw();
    }

    // Build dynamic UPDATE query
    const updates = [];
    const params = [];
    let paramIndex = 1;

    if (title !== undefined) {
      updates.push(`title = $${paramIndex++}`);
      params.push(title);
    }
    if (role !== undefined) {
      updates.push(`role = $${paramIndex++}`);
      params.push(role);
    }
    if (designation !== undefined) {
      updates.push(`designation = $${paramIndex++}`);
      params.push(designation);
    }
    if (isActive !== undefined) {
      updates.push(`is_active = $${paramIndex++}`);
      params.push(isActive);
    }

    params.push(userId);

    const updateQuery = `
      UPDATE "MedicalPersonnel"
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const updateResult = await db.query(updateQuery, params);
    const personnel = updateResult.rows[0];
    if (isActive === false) await saveStaffAnchor(userId, generateUUID());

    // If designation changed, update branch in location-specific permissions
    // BUT: Don't override 'Both' permissions since they apply across all locations
    if (designation !== undefined) {
      await db.query(
        `UPDATE "rolesMap"
         SET branch = $1::"UserDesignation"
         WHERE "personnelId" = $2
           AND branch != 'Both'`,
        [designation, userId]
      );
      logger.info(`Updated branch to "${designation}" for location-specific permissions of userId=${userId} (preserved 'Both' permissions)`);
    }

    // If template provided, apply permissions from template
    if (templateId !== undefined) {
      try {
        await applyTemplateToStaff({
          personnelId: userId,
          templateId,
          assignedBy: user.id,
          staffBranch: personnel.designation  // Use the staff's branch - all permissions inherit this
        });
        logger.info(`Template ${templateId} applied to medical personnel: userId=${userId}, staffBranch=${personnel.designation}`);
      } catch (error) {
        logger.error(`Failed to apply template during update: ${error.message}`);
        // Continue - personnel updated but template not applied
      }
    }

    logger.info(`MedicalPersonnel record updated: userId=${userId}, by adminId=${user.id}`);

    return {
      ok: true,
      message: 'MedicalPersonnel record updated successfully.',
      personnel: {
        id: personnel.id,
        role: personnel.role,
        title: personnel.title,
        designation: personnel.designation,
        isActive: personnel.is_active,
        user: null
      }
    };
  },

  _deleteMedicalPersonnel: async (_, { userId, revertIdentity = true }, { user, res }) => {
    const client = await db.db().connect();
    try {
      await client.query('BEGIN');

      // Verify MedicalPersonnel record exists
      const existingResult = await client.query(
        `SELECT id FROM "MedicalPersonnel" WHERE id = $1`,
        [userId]
      );

      if (existingResult.rows.length === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message('MedicalPersonnel record not found.').status(404).throw();
      }

      // Delete all permissions (rolesMap entries) for this staff
      await clearMedicalPermits(String(userId), client);

      // Delete MedicalPersonnel record
      await client.query(
        `DELETE FROM "MedicalPersonnel" WHERE id = $1`,
        [userId]
      );

      // Revert identity to Employee
      if (revertIdentity) {
        await client.query(
          `UPDATE "UserCredentials" SET identity = 'Employee' WHERE id = $1`,
          [userId]
        );
      }

      await client.query('COMMIT');

      logger.info(`MedicalPersonnel record deleted: userId=${userId}, identityReverted=${revertIdentity}, by adminId=${user.id}`);

      return {
        ok: true,
        message: 'MedicalPersonnel record deleted successfully.',
        identityReverted: revertIdentity
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error deleting MedicalPersonnel: ${error.message}`);
      throwGraphQLError(res).message(error.message || 'Failed to delete MedicalPersonnel record.').status(500).throw();
    } finally {
      client.release();
    }
  },

  _deleteMedicalStaff: async (_, { medicalId }, { user, res }) => {
    const normalizedMedicalId = String(medicalId || '').trim();
    if (!normalizedMedicalId) {
      throwGraphQLError(res).message('medicalId is required.').status(400).throw();
    }

    const client = await db.db().connect();
    try {
      await client.query('BEGIN');

      const medicalRecord = await getMedicalPersonnelRecordById(normalizedMedicalId, client);
      if (!medicalRecord) {
        throwGraphQLError(res)
          .message(`No medical personnel record exists for medicalId ${normalizedMedicalId}.`)
          .status(404)
          .throw();
      }

      await clearMedicalPermits(normalizedMedicalId, client);

      const deleteResult = await client.query(
        `DELETE FROM "MedicalPersonnel"
         WHERE id::text = $1
         RETURNING id::text AS id`,
        [normalizedMedicalId]
      );

      if (!deleteResult.rowCount) {
        throwGraphQLError(res)
          .message(`No medical personnel record exists for medicalId ${normalizedMedicalId}.`)
          .status(404)
          .throw();
      }

      await db.setSystemAuditLog({
        client,
        eventType: 'DELETE_MEDICAL_STAFF',
        actorId: normalizedMedicalId,
        actorType: 'Staff',
        targetId: normalizedMedicalId,
        action: 'DELETE_MEDICAL_STAFF',
        details: JSON.stringify({
          medicalId: normalizedMedicalId,
          deletedBy: String(user?.id || ''),
          timestamp: new Date().toISOString(),
        }),
        changedBy: 'Medical',
      });

      await client.query('COMMIT');

      logger.info('Medical staff record deleted', {
        medicalId: normalizedMedicalId,
        deletedBy: String(user?.id || ''),
      });

      return {
        ok: true,
        message: 'Medical staff record deleted successfully.',
        identityReverted: false,
      };
    } catch (error) {
      await client.query('ROLLBACK');

      if (error?.name === 'GraphQLError') {
        throw error;
      }

      logger.error('Failed to delete medical staff record', {
        medicalId: normalizedMedicalId,
        deletedBy: String(user?.id || ''),
        error: error.message,
      });

      throwGraphQLError(res)
        .message(error.message || 'Failed to delete medical staff record.')
        .status(500)
        .throw();
    } finally {
      client.release();
    }
  },

  _setStaffPermissionsStandard: async (_, { userId, permissions: permissionsList, branch }, { user, res }) => {
    // Validate branch (required for standard)
    const validBranches = ['Manila', 'QuezonCity', 'Both'];
    if (!validBranches.includes(branch)) {
      throwGraphQLError(res).message('branch must be Manila, QuezonCity, or Both.').status(400).throw();
    }

    // ⚠️ SECURITY: Block IS_ADMIN assignment - only transfers allowed
    for (const perm of permissionsList) {
      if (perm.key === 'is_admin' && perm.enabled) {
        throwGraphQLError(res)
          .message('Cannot directly assign IS_ADMIN permission. Admin privileges can only be granted through Admin Transfer.')
          .status(403)
          .throw();
      }
    }

    await applyPermissionChangeWithAudit({
      actorId: user.id, userId, action: 'SET_STAFF_PERMISSIONS_STANDARD',
      details: { userId: String(userId), branch, permissions: permissionsList },
      apply: client => setStaffPermissionsStandard({ personnelId: String(userId), permissionsList, assignedBy: String(user.id), branch, client }),
    });

    logger.info(`Staff permissions set (standard): userId=${userId}, branch=${branch}, by adminId=${user.id}`);

    return {
      ok: true,
      message: 'Staff permissions updated successfully.',
    };
  },

  _setStaffPermissionsExtended: async (_, { userId, permissions: permissionsList, defaultBranch = 'Both' }, { user, res }) => {
    // Validate defaultBranch
    const validBranches = ['Manila', 'QuezonCity', 'Both'];
    if (defaultBranch && !validBranches.includes(defaultBranch)) {
      throwGraphQLError(res).message('defaultBranch must be Manila, QuezonCity, or Both.').status(400).throw();
    }

    // Validate each permission's branch if provided
    for (const perm of permissionsList) {
      // ⚠️ SECURITY: Block IS_ADMIN assignment - only transfers allowed
      if (perm.key === 'is_admin' && perm.enabled) {
        throwGraphQLError(res)
          .message('Cannot directly assign IS_ADMIN permission. Admin privileges can only be granted through Admin Transfer.')
          .status(403)
          .throw();
      }

      if (perm.branch && !validBranches.includes(perm.branch)) {
        throwGraphQLError(res)
          .message(`Invalid branch "${perm.branch}" for permission "${perm.key}". Must be Manila, QuezonCity, or Both.`)
          .status(400)
          .throw();
      }
    }

    await applyPermissionChangeWithAudit({
      actorId: user.id, userId, action: 'SET_STAFF_PERMISSIONS_EXTENDED',
      details: { userId: String(userId), defaultBranch, permissions: permissionsList },
      apply: client => setStaffPermissionsExtended({ personnelId: String(userId), permissionsList, assignedBy: String(user.id), defaultBranch, client }),
    });

    logger.info(`Staff permissions set (extended): userId=${userId}, by adminId=${user.id}`);

    return {
      ok: true,
      message: 'Staff permissions updated successfully.',
    };
  },

  _setStaffModulePermissions: async (_, { userId, modules, branch }, { user, res }) => {
    // Validate branch
    const validBranches = ['Manila', 'QuezonCity', 'Both'];
    if (!validBranches.includes(branch)) {
      throwGraphQLError(res).message('branch must be Manila, QuezonCity, or Both.').status(400).throw();
    }

    // Validate module IDs
    for (const mod of modules) {
      if (!MODULE_PERMISSION_MAP.hasOwnProperty(mod.moduleId)) {
        throwGraphQLError(res)
          .message(`Invalid module ID: "${mod.moduleId}".`)
          .status(400)
          .throw();
      }
    }

    // ⚠️ SECURITY: Block roleManagement module assignment - only transfers allowed
    const rmModule = modules.find(m => m.moduleId === 'roleManagement');
    if (rmModule && rmModule.enabled) {
      throwGraphQLError(res)
        .message('Cannot directly assign Admin/roleManagement privileges. Admin privileges can only be granted through Admin Transfer.')
        .status(403)
        .throw();
    }

    try {
      await applyPermissionChangeWithAudit({
        actorId: user.id, userId, action: 'SET_STAFF_MODULE_PERMISSIONS',
        details: { userId: String(userId), branch, modules },
        apply: client => setStaffModulePermissions({ personnelId: String(userId), modules, assignedBy: String(user.id), branch, client }),
      });

      logger.info(`Staff module permissions set: userId=${userId}, branch=${branch}, by adminId=${user.id}`);

      return {
        ok: true,
        message: 'Staff module permissions updated successfully.',
      };
    } catch (error) {
      logger.error(`Failed to set module permissions: ${error.message}`);
      throwGraphQLError(res)
        .message(`Failed to set module permissions: ${error.message}`)
        .status(500)
        .throw();
    }
  },

  /**
   * Combined update for module permissions and/or account status.
   * - modules: optional array of module toggles (auto-detects branch from MedicalPersonnel.designation)
   * - status: optional Active/Suspended toggle
   * This replaces the REST PUT /admin/staff/accounts/:id endpoint.
   */
  _updateStaffAccount: async (_, { userId, status, role, templateId, designation }, { user, res }) => {
    if (!status && !role && !designation) {
      throwGraphQLError(res)
        .message('At least one of status, role, or designation must be provided.')
        .status(400)
        .throw();
    }

    // Verify target user exists and is medical staff
    const userResult = await db.query(
      `SELECT uc.id, mp.designation, mp.is_active, mp.role
       FROM "UserCredentials" uc
       JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       WHERE uc.id = $1`,
      [userId]
    );

    if (userResult.rows.length === 0) {
      throwGraphQLError(res).message('Staff account not found.').status(404).throw();
    }

    const targetUser = userResult.rows[0];
    const branch = targetUser.designation || 'Both';
    const previousRole = targetUser.role || null;
    const previousBranch = branch;

    // Perform all validations BEFORE starting transaction

    // Handle role change validations
    if (role) {
      // Admin accounts cannot have their role changed (only via admin transfer)
      const { permitted } = await isMedicalPermitted(userId, permissions.is_admin);
      if (permitted) {
        throwGraphQLError(res)
          .message('Admin role cannot be changed directly. Use Admin Transfer instead.')
          .status(403)
          .throw();
      }

      // ⚠️ SECURITY: Block direct Admin role assignment - only transfers allowed
      if (role === 'Admin') {
        throwGraphQLError(res)
          .message('Cannot directly assign Admin role. Admin privileges can only be granted through Admin Transfer.')
          .status(403)
          .throw();
      }

      // Validate that the role matches an existing template label
      const templatesResult = await listPermissionTemplates();
      const matchingTemplate = templatesResult.templates.find(t => t.label === role);
      if (!matchingTemplate && !templateId) {
        throwGraphQLError(res)
          .message(`Role "${role}" does not match any existing Role Template. Only roles from Role Templates can be assigned.`)
          .status(400)
          .throw();
      }
    }

    // Handle status change validations
    if (status) {
      // Admin accounts cannot be deactivated — only admin transfer can change admin control
      const { permitted } = await isMedicalPermitted(userId, permissions.is_admin);
      if (permitted && status === 'Suspended') {
        throwGraphQLError(res)
          .message('Admin account cannot be deactivated. Use Admin Transfer to change admin control.')
          .status(403)
          .throw();
      }

      const validStatuses = ['Active', 'Suspended'];
      if (!validStatuses.includes(status)) {
        throwGraphQLError(res)
          .message(`Invalid status: "${status}". Must be Active or Suspended.`)
          .status(400)
          .throw();
      }
    }

    // Handle designation validation
    if (designation) {
      const validDesignations = ['Manila', 'QuezonCity', 'Both'];
      if (!validDesignations.includes(designation)) {
        throwGraphQLError(res)
          .message('designation must be Manila, QuezonCity, or Both.')
          .status(400)
          .throw();
      }
    }

    // START TRANSACTION FOR ALL DATABASE UPDATES
    const client = await db.db().connect();
    try {
      await client.query('BEGIN');

      // Handle role change
      if (role) {
        // Update MedicalPersonnel.role
        await client.query(
          `UPDATE "MedicalPersonnel" SET role = $1 WHERE id = $2`,
          [role, userId]
        );

        // Clear existing permissions (clean slate for new role)
        await clearMedicalPermits(String(userId), client);

        // Apply template permissions
        const effectiveTemplateId = templateId || (await listPermissionTemplates()).templates.find(t => t.label === role)?.id;
        if (effectiveTemplateId) {
          await applyTemplateToStaff({
            personnelId: userId,
            templateId: effectiveTemplateId,
            assignedBy: user.id,
            staffBranch: branch,  // Use staff's current branch - all permissions inherit this
            client  // Pass client for transaction participation
          });
        }

        // Always ensure is_staff permission is set
        await setStaffPermissionsExtended({
          personnelId: String(userId),
          permissionsList: [{ key: 'is_staff', enabled: true }],
          assignedBy: String(user.id),
          defaultBranch: branch,
          client  // Pass client for transaction participation
        });

        logger.info(`Staff role changed to "${role}" for userId=${userId} by adminId=${user.id}`);
      }

      // Handle status change (Active ↔ Suspended)
      if (status) {
        if (status === 'Active' && !targetUser.is_active) {
          await client.query(
            `UPDATE "MedicalPersonnel" SET is_active = true WHERE id = $1`,
            [userId]
          );
          logger.info(`Staff account activated: userId=${userId} by adminId=${user.id}`);
        } else if (status === 'Suspended' && targetUser.is_active) {
          await client.query(
            `UPDATE "MedicalPersonnel" SET is_active = false WHERE id = $1`,
            [userId]
          );

          // Save new anchor in Redis AFTER transaction commits (non-critical)
          // Will be done in finally or after COMMIT
          logger.info(`Staff account suspended: userId=${userId} by adminId=${user.id}`);
        }
      }

      // Handle designation (branch) change
      if (designation) {
        await client.query(
          `UPDATE "MedicalPersonnel" SET designation = $1 WHERE id = $2`,
          [designation, userId]
        );

        // Update branch in location-specific permissions only (preserve 'Both')
        await client.query(
          `UPDATE "rolesMap"
           SET branch = $1::"UserDesignation"
           WHERE "personnelId" = $2`,
          [designation, userId]
        );

        logger.info(`Staff branch changed to "${designation}" for userId=${userId} by adminId=${user.id}`);
      }

      await client.query('COMMIT');

      // If status was Suspended, save new anchor AFTER successful transaction
      if (status === 'Suspended' && targetUser.is_active) {
        await saveStaffAnchor(userId, generateUUID());
      }

      logger.info(`Staff account updated: userId=${userId}, by adminId=${user.id}`);

      // Fetch and return the updated staff account to avoid a round-trip on the frontend
      const updatedStaff = await Query._getStaffAccount(_, { userId }, { user, res });

      // Notify the affected staff account only when role or branch changed.
      // Emission is user-scoped via the user:{id} socket room.
      const updatedRole = updatedStaff?.role ?? role ?? previousRole;
      const updatedBranch = updatedStaff?.branch ?? designation ?? previousBranch;
      const updatedStatus = updatedStaff?.status ?? status ?? (targetUser.is_active ? 'Active' : 'Suspended');

      const roleChanged = String(updatedRole ?? '') !== String(previousRole ?? '');
      const branchChanged = String(updatedBranch ?? '') !== String(previousBranch ?? '');
      const statusChanged = String(updatedStatus) !== (targetUser.is_active ? 'Active' : 'Suspended');

      if (roleChanged || branchChanged || statusChanged) {
        const reason = roleChanged
          ? 'roleChanged'
          : branchChanged
            ? 'branchChanged'
            : statusChanged
              ? 'statusChanged'
              : 'accountUpdated';

        const payload = {
          userId: String(userId),
          newRole: updatedRole,
          newBranch: updatedBranch,
          newStatus: updatedStatus,
          reason,
          timestamp: new Date().toISOString(),
        };

        emitToUser(payload.userId, 'accountUpdated', payload);
        logger.info(
          `accountUpdated emitted to userId=${payload.userId} (roleChanged=${roleChanged}, branchChanged=${branchChanged}, statusChanged=${statusChanged})`
        );
      }

      return {
        ok: true,
        message: 'Staff account updated successfully.',
        staff: updatedStaff,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error updating staff account: ${error.message}`);
      throwGraphQLError(res).message(error.message || 'Failed to update staff account.').status(500).throw();
    } finally {
      client.release();
    }
  },

  _rotateStaffAnchor: async (_, { userId }, { user, res }) => {
    if (String(userId) === String(user.id) ||
      (await isMedicalPermitted(userId, permissions.is_admin)).permitted) {
      throwGraphQLError(res).message('Cannot end sessions for this account here.').status(403).throw();
    }
    // Verify target user exists and is Medical staff
    const targetResult = await db.query(
      `SELECT uc.id, uc.identity, uc.credentials_status, mp.id AS "medicalId"
       FROM "UserCredentials" uc
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       WHERE uc.id = $1`,
      [userId]
    );

    if (targetResult.rows.length === 0) {
      throwGraphQLError(res).message('User not found.').status(404).throw();
    }

    const targetUser = targetResult.rows[0];

    if (targetUser.medicalId === null) {
      throwGraphQLError(res)
        .message('Can only rotate anchor for Medical staff accounts.')
        .status(403)
        .throw();
    }

    try {
      const records = await listUserSessionsWithMeta(userId);
      const sessions = records.map(record => record.session).filter(session => session?.role === 'medical' && session.deviceId);
      await saveStaffAnchor(userId, generateUUID());
      await Promise.all(sessions.map(session => revokeRefreshSession(userId, session.deviceId, null, true)));
      logger.warn(`Staff anchor rotated: userId=${userId}, sessionsInvalidated=${sessions.length}, by adminId=${user.id}`);

      return {
        ok: true,
        message: 'Staff anchor rotated successfully. All devices have been logged out.',
        sessionsInvalidated: sessions.length,
      };
    } catch (error) {
      logger.error(`Error rotating staff anchor: ${error.message}`);
      throwGraphQLError(res).message(error.message || 'Failed to rotate staff anchor.').status(500).throw();
    }
  },

  _setUserSessionRevoked: async (_, { userId, deviceId, revoked }, { user, res }) => {
    const normalizedUserId = String(userId || '').trim();
    const normalizedDeviceId = String(deviceId || '').trim();
    const shouldRevoke = Boolean(revoked);

    if (!normalizedUserId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    if (!normalizedDeviceId) {
      throwGraphQLError(res).message('deviceId is required').status(400).throw();
    }

    if (!shouldRevoke) {
      return {
        ok: false,
        message: 'Unrevoking sessions is not allowed.',
        results: [],
      };
    }

    const sessionRecords = await listUserSessionsWithMeta(normalizedUserId);
    const mutableRecords = sessionRecords
      .map((record) => normalizeMutableUserSessionRecord(record, normalizedUserId))
      .filter(Boolean);

    const matchedRecord = mutableRecords.find((record) => record.deviceId === normalizedDeviceId);

    if (!matchedRecord) {
      return {
        ok: true,
        message: 'Session not found or already expired.',
        results: [],
      };
    }

    const blacklistEntries = await revokeRefreshSession(normalizedUserId, normalizedDeviceId);

    logger.info('User refresh session status toggled by admin', {
      adminId: String(user?.id || ''),
      userId: normalizedUserId,
      deviceId: normalizedDeviceId,
      revoked: shouldRevoke,
    });

    return {
      ok: true,
      message: matchedRecord.status === 'revoked' ? 'Session already revoked.' : 'Session revoked successfully.',
      results: blacklistEntries,
    };
  },

  _setAllUserSessionsRevoked: async (_, { userId, revoked }, { user, res }) => {
    const normalizedUserId = String(userId || '').trim();
    const shouldRevoke = Boolean(revoked);

    if (!normalizedUserId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    if (!shouldRevoke) {
      return {
        ok: false,
        message: 'Unrevoking sessions is not allowed.',
        results: [],
      };
    }

    const sessionRecords = await listUserSessionsWithMeta(normalizedUserId);
    const mutableRecords = sessionRecords
      .map((record) => normalizeMutableUserSessionRecord(record, normalizedUserId))
      .filter(Boolean);

    if (mutableRecords.length === 0) {
      return {
        ok: true,
        message: 'No active sessions found for this user.',
        results: [],
      };
    }

    const blacklistResults = [];
    for (const record of mutableRecords) {
      blacklistResults.push(...await revokeRefreshSession(normalizedUserId, record.deviceId));
    }
    const recordsToUpdate = mutableRecords.filter(record => record.status !== 'revoked');

    logger.info('All user refresh sessions status toggled by admin', {
      adminId: String(user?.id || ''),
      userId: normalizedUserId,
      revoked: shouldRevoke,
      totalSessions: mutableRecords.length,
      updatedSessions: recordsToUpdate.length,
    });

    const message = recordsToUpdate.length === 0
      ? 'All sessions are already revoked.'
      : `${recordsToUpdate.length} session(s) revoked successfully.`;

    return {
      ok: true,
      message,
      results: blacklistResults,
    };
  },

  _revokeUserSession: async (_, { userId, deviceId }, { user, res }) => {
    return Mutation._setUserSessionRevoked(_, { userId, deviceId, revoked: true }, { user, res });
  },

  _setUserAccountLocked: async (_, { userId, locked }, { user, res }) => {
    const normalizedUserId = String(userId || '').trim();
    const shouldLock = Boolean(locked);

    if (!normalizedUserId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    const existingResult = await db.query(
      `SELECT id
       FROM "UserCredentials"
       WHERE id = $1
       LIMIT 1`,
      [normalizedUserId]
    );

    if (existingResult.rows.length === 0) {
      throwGraphQLError(res).message('User not found').status(404).throw();
    }

    const nextStatus = shouldLock ? 'Locked' : 'Active';
    await db.query(
      `UPDATE "UserCredentials"
       SET credentials_status = $1::"CredentialStatus"
       WHERE id = $2`,
      [nextStatus, normalizedUserId]
    );

    if (shouldLock) {
      await Mutation._setAllUserSessionsRevoked(_, { userId: normalizedUserId, revoked: true }, { user, res });
      const io = getIO();
      if (io) io.in(`user:${normalizedUserId}`).disconnectSockets(true);
    }

    logger.info('User account lock status updated by admin', {
      adminId: String(user?.id || ''),
      userId: normalizedUserId,
      locked: shouldLock,
    });

    return {
      ok: true,
      message: shouldLock ? 'Account locked successfully.' : 'Account unlocked successfully.',
    };
  },

  _setUserSuperior: async (_, { userId }, { user, res }) => {
    return Mutation._setUserSuperiorStatus(_, { userId, superior: true }, { user, res });
  },

  _setUserSuperiorStatus: async (_, { userId, superior }, { user, res }) => {
    const normalizedUserId = String(userId || '').trim();
    const shouldBeSuperior = Boolean(superior);

    if (!normalizedUserId) {
      throwGraphQLError(res).message('userId is required').status(400).throw();
    }

    try {
      await ensureUserIdentityEnumValues();
    } catch (error) {
      throwGraphQLError(res)
        .message(error.message || 'Failed to validate userIdentity enum values.')
        .status(500)
        .throw();
    }

    const client = await db.db().connect();
    try {
      await client.query('BEGIN');

      const existingResult = await client.query(
        `SELECT id, identity
         FROM "UserCredentials"
         WHERE id = $1
         FOR UPDATE`,
        [normalizedUserId]
      );

      if (existingResult.rows.length === 0) {
        throwGraphQLError(res).message('User not found').status(404).throw();
      }

      const currentIdentity = String(existingResult.rows[0].identity || '').trim();
      const currentIdentityLower = currentIdentity.toLowerCase();

      if (!['student', 'employee', 'superior'].includes(currentIdentityLower)) {
        throwGraphQLError(res)
          .message('Only Student, Employee, and Superior identities are eligible for Superior role toggling.')
          .status(409)
          .throw();
      }

      let nextIdentity = currentIdentity;
      if (shouldBeSuperior) {
        nextIdentity = 'Superior';
      } else if (currentIdentityLower === 'superior') {
        nextIdentity = 'Employee';
      }

      const hasIdentityChanged = String(nextIdentity).toLowerCase() !== currentIdentityLower;

      if (hasIdentityChanged) {
        await client.query(
          `UPDATE "Patients"
           SET profile = $1
           WHERE id = $2`,
          [nextIdentity, normalizedUserId]
        );
      }

      await client.query('COMMIT');

      logger.info('User superior status toggled by admin', {
        adminId: String(user?.id || ''),
        userId: normalizedUserId,
        superior: shouldBeSuperior,
        previousIdentity: currentIdentity,
        nextIdentity,
      });

      if (!hasIdentityChanged) {
        return {
          ok: true,
          message: shouldBeSuperior ? 'User is already Superior.' : 'User is already not Superior.',
        };
      }

      return {
        ok: true,
        message: shouldBeSuperior
          ? 'User set as Superior successfully.'
          : 'Superior role removed successfully.',
      };
    } catch (error) {
      await client.query('ROLLBACK');
      if (error?.name === 'GraphQLError') {
        throw error;
      }
      throwGraphQLError(res).message(error.message || 'Failed to toggle Superior identity.').status(500).throw();
    } finally {
      client.release();
    }
  },

  _applySemestralInactivation: async (_, { branch, department, identities }, { user, res }) => {
    const { normalizedBranch, normalizedDepartment } = validateSemestralScope(branch, department, res);
    const targetIdentities = resolveSemestralIdentities(identities, res);

    const summaryResult = await db.query(
      `WITH scoped_users AS (
         SELECT uc.id
         FROM "UserCredentials" uc
         LEFT JOIN "UsersPersonal" up ON up.id = uc.id
         LEFT JOIN LATERAL (
           SELECT COALESCE(ed.label, ep.department) AS department
           FROM "patientUpdateLog" pul
           JOIN "profileRecord" pr ON pr.id = pul.id
           JOIN "employee_profile" ep ON ep."profileId" = pr.id
         LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
           WHERE pul."patientId" = uc.id
             AND pr.profile_type = 'Employee'
           ORDER BY pul.created_at DESC
           LIMIT 1
         ) latest_employee ON true
         WHERE uc.identity::text = ANY($1::text[])
           AND ($2::text IS NULL OR LOWER(COALESCE(up.branch::text, '')) = LOWER($2))
           AND ($3::text IS NULL OR LOWER(COALESCE(latest_employee.department, '')) = LOWER($3))
       ),
       updated_users AS (
         UPDATE "UserCredentials" uc
         SET credentials_status = 'Inactive'::"CredentialStatus"
         FROM scoped_users su
         WHERE uc.id = su.id
           AND COALESCE(uc.credentials_status::text, '') <> 'Inactive'
         RETURNING uc.id
       )
       SELECT
         (SELECT COUNT(*)::int FROM scoped_users) AS scoped_count,
         (SELECT COUNT(*)::int FROM updated_users) AS updated_count`,
      [targetIdentities, normalizedBranch, normalizedDepartment]
    );

    const scopedCount = Number(summaryResult.rows?.[0]?.scoped_count) || 0;
    const updatedCount = Number(summaryResult.rows?.[0]?.updated_count) || 0;

    if (scopedCount === 0) {
      return {
        ok: true,
        message: `No ${targetIdentities.join(' or ')} accounts matched the selected scope.`,
      };
    }

    logger.info('Semestral inactivation applied by admin', {
      adminId: String(user?.id || ''),
      branch: normalizedBranch,
      department: normalizedDepartment,
      identities: targetIdentities,
      scopedCount,
      updatedCount,
    });

    return {
      ok: true,
      message: `${updatedCount} of ${scopedCount} account(s) set to Inactive.`,
    };
  },

  _deletePatients: async (_, { ids }, { user, res }) => {
    const normalizedIds = normalizeDeletionIds(ids, res);
    const nowMs = Date.now();
    const currentUserId = String(user?.id || '').trim();
    const { permitted: isCurrentUserAdminPermission } = currentUserId
      ? await isMedicalPermitted(currentUserId, permissions.is_admin)
      : { permitted: false };
    const currentUserRoleForGuard = resolveDeleteGuardRole(user?.role, Boolean(isCurrentUserAdminPermission));

    const client = await db.db().connect();
    try {
      await client.query('BEGIN');
      await client.query('SET CONSTRAINTS ALL DEFERRED');

      const eligibilityResult = await client.query(
        `SELECT
           uc.id::text AS id,
           COALESCE(uc.email, '--') AS email,
           COALESCE(uc.identity::text, 'Unknown') AS identity,
           COALESCE(uc.credentials_status::text, 'Unknown') AS status,
           COALESCE(uc.updated_at, NOW()) AS updated_at,
           COALESCE(uc.updated_at, NOW()) + INTERVAL '1 year' AS inactive_eligible_after,
           EXISTS (
             SELECT 1
             FROM "Patients" p
             WHERE p.id = uc.id
           ) AS is_patient,
           EXISTS (
             SELECT 1
             FROM "MedicalPersonnel" mp
             WHERE mp.id = uc.id
           ) AS is_medical
         FROM "UserCredentials" uc
         WHERE uc.id::text = ANY($1::text[])
         FOR UPDATE OF uc`,
        [normalizedIds]
      );

      const rows = eligibilityResult.rows || [];
      const foundIds = new Set(rows.map((row) => String(row.id)));
      const missingIds = normalizedIds.filter((id) => !foundIds.has(id));
      const failures = [];
      const softDeleteIds = [];
      const hardDeleteIds = [];
      const softDeleteRows = [];
      const hardDeleteRows = [];

      if (missingIds.length > 0) {
        failures.push(`Missing ids: ${missingIds.join(', ')}`);
      }

      for (const row of rows) {
        const rowReasons = [];
        const identity = String(row.identity || '');
        const status = String(row.status || '');
        const normalizedStatus = status.toLowerCase();
        const isPatient = Boolean(row.is_patient) || PATIENT_IDENTITY_VALUES.includes(identity);
        const isMedicalPersonnel = Boolean(row.is_medical);
        const eligibleAfterMs = row.inactive_eligible_after ? new Date(row.inactive_eligible_after).getTime() : Number.NaN;
        const intervalElapsed = Number.isFinite(eligibleAfterMs) && eligibleAfterMs < nowMs;
        const isLocked = normalizedStatus === 'locked';
        const isInactiveAndOld = normalizedStatus === 'inactive' && intervalElapsed;

        if (!isCurrentUserAdminPermission && (isMedicalPersonnel || String(row.id) === currentUserId)) {
          rowReasons.push('delegated deletion is limited to patient accounts');
        }
        if (isAdminSelfDeleteAttempt(row.id, currentUserId, currentUserRoleForGuard)) {
          rowReasons.push('administrators cannot delete their own accounts');
        }

        if (!isLocked && !isInactiveAndOld) {
          if (normalizedStatus === 'inactive' && !intervalElapsed) {
            rowReasons.push('inactive account is not older than 1 year');
          } else if (!['inactive', 'locked'].includes(normalizedStatus)) {
            rowReasons.push(`status is ${status}`);
          } else {
            rowReasons.push('account does not satisfy deletion rules');
          }
        }

        if (!isMedicalPersonnel && !isPatient) {
          rowReasons.push('not a deletable patient or medical personnel account');
        }

        if (rowReasons.length === 0) {
          if (isMedicalPersonnel) {
            softDeleteIds.push(String(row.id));
            softDeleteRows.push(row);
          } else {
            hardDeleteIds.push(String(row.id));
            hardDeleteRows.push(row);
          }
        }

        if (rowReasons.length > 0) {
          failures.push(`${row.id}: ${rowReasons.join(', ')}`);
        }
      }

      if (failures.length > 0) {
        throwGraphQLError(res)
          .message(`Deletion preconditions failed. Transaction rolled back. ${failures.slice(0, 10).join(' | ')}`)
          .status(409)
          .throw();
      }

      let deletedRelatedRows = 0;
      let deletedPatientRows = 0;
      let deletedPersonalRows = 0;
      let deletedCredentialCount = 0;
      let softDeletedCredentialCount = 0;

      if (softDeleteIds.length > 0) {
        const softDeletePersonnelResult = await client.query(
          `UPDATE "MedicalPersonnel"
           SET is_active = false,
               deleted_at = COALESCE(deleted_at, NOW())
           WHERE id::text = ANY($1::text[])`,
          [softDeleteIds]
        );

        const softDeleteCredentialsResult = await client.query(
          `UPDATE "UserCredentials"
           SET credentials_status = 'Inactive'::"CredentialStatus",
               locked_until = NULL,
               updated_at = NOW()
           WHERE id::text = ANY($1::text[])`,
          [softDeleteIds]
        );

        const softDeletedPersonnelCount = Number(softDeletePersonnelResult.rowCount) || 0;
        softDeletedCredentialCount = Number(softDeleteCredentialsResult.rowCount) || 0;

        if (softDeletedPersonnelCount !== softDeleteIds.length || softDeletedCredentialCount !== softDeleteIds.length) {
          throwGraphQLError(res)
            .message('Failed to soft delete all selected medical personnel accounts. Transaction rolled back.')
            .status(409)
            .throw();
        }
      }

      if (hardDeleteIds.length > 0) {
        const hardDeletionIds = hardDeleteIds;

        const patientUpdateLogIds = await selectColumnValuesByFilter(client, {
          tableName: 'patientUpdateLog',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const consultationIds = await selectColumnValuesByFilter(client, {
          tableName: 'Consultation',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const consultationOutcomeIds = await selectColumnValuesByFilter(client, {
          tableName: 'ConsultationOutcome',
          selectColumn: 'id',
          filterColumn: 'consultationId',
          filterValues: consultationIds,
        });

        const healthChatIds = await selectColumnValuesByFilter(client, {
          tableName: 'HealthChat',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const medicineRequestLogIds = await selectColumnValuesByFilter(client, {
          tableName: 'MedicineRequestLog',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const medicineTransactionLogIds = await selectColumnValuesByFilter(client, {
          tableName: 'MedicineTransactionLog',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const supplyTransactionLogIds = await selectColumnValuesByFilter(client, {
          tableName: 'SupplyTransactionLog',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const patientDocumentIds = await selectColumnValuesByFilter(client, {
          tableName: 'PatientDocuments',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const patientSlotIds = await selectColumnValuesByFilter(client, {
          tableName: 'patientSlot',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const dentalRecordIds = await selectColumnValuesByFilter(client, {
          tableName: 'DentalRecord',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const vitalSignsIds = await selectColumnValuesByFilter(client, {
          tableName: 'VitalSigns',
          selectColumn: 'id',
          filterColumn: 'patientId',
          filterValues: hardDeletionIds,
        });

        const patientUpdateNestedParents = [
          'profileRecord',
          'MedicalHistory',
          'Hospitalization',
          'Operation',
          'Immunization',
          'Allergy',
          'OralAppliance',
          'DentalProcedure',
          'VisualAcuity',
        ];

        for (const tableName of patientUpdateNestedParents) {
          deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, [tableName], patientUpdateLogIds);
        }

        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['ConsultationOutcome'], consultationOutcomeIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['MedicineRequestLog'], medicineRequestLogIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['MedicineTransactionLog'], medicineTransactionLogIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['SupplyTransactionLog'], supplyTransactionLogIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['HealthChat'], healthChatIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['PatientDocuments'], patientDocumentIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['patientSlot'], patientSlotIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['DentalRecord'], dentalRecordIds);
        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(client, ['patientUpdateLog'], patientUpdateLogIds);

        const targetedIdDeletes = [
          { table: 'ConsultationOutcome', ids: consultationOutcomeIds },
          { table: 'Consultation', ids: consultationIds },
          { table: 'HealthChat', ids: healthChatIds },
          { table: 'MedicineRequestLog', ids: medicineRequestLogIds },
          { table: 'MedicineTransactionLog', ids: medicineTransactionLogIds },
          { table: 'SupplyTransactionLog', ids: supplyTransactionLogIds },
          { table: 'PatientDocuments', ids: patientDocumentIds },
          { table: 'patientSlot', ids: patientSlotIds },
          { table: 'patientUpdateLog', ids: patientUpdateLogIds },
          { table: 'VitalSigns', ids: vitalSignsIds },
          { table: 'DentalRecord', ids: dentalRecordIds },
        ];

        for (const target of targetedIdDeletes) {
          deletedRelatedRows += await deleteRowsByIdColumnIfExists(client, target.table, 'id', target.ids);
        }

        const preCleanupTargets = [
          { table: 'UsersPreferences', column: 'id' },
          { table: 'UsersPersonalLog', column: 'user_id' },
          { table: 'UserLoginAttempt', column: 'user_id' },
          { table: 'patientRawDocument', column: 'patientId' },
          { table: 'schedulerWhitelist', column: 'patientId' },
        ];

        for (const target of preCleanupTargets) {
          deletedRelatedRows += await deleteRowsByIdColumnIfExists(
            client,
            target.table,
            target.column,
            hardDeletionIds
          );
        }

        deletedRelatedRows += await deleteNonCascadeChildrenByRootIds(
          client,
          ['UserCredentials', 'UsersPersonal', 'Patients'],
          hardDeletionIds
        );

        const deletedPatients = await client.query(
          `DELETE FROM "Patients" WHERE id::text = ANY($1::text[])`,
          [hardDeletionIds]
        );

        const deletedPersonal = await client.query(
          `DELETE FROM "UsersPersonal" WHERE id::text = ANY($1::text[])`,
          [hardDeletionIds]
        );

        const deletedCredentials = await client.query(
          `DELETE FROM "UserCredentials" WHERE id::text = ANY($1::text[])`,
          [hardDeletionIds]
        );

        deletedPatientRows = Number(deletedPatients.rowCount) || 0;
        deletedPersonalRows = Number(deletedPersonal.rowCount) || 0;
        deletedCredentialCount = Number(deletedCredentials.rowCount) || 0;

        if (deletedCredentialCount !== hardDeletionIds.length) {
          throwGraphQLError(res)
            .message('Failed to delete all selected patient accounts. Transaction rolled back.')
            .status(409)
            .throw();
        }
      }

      for (const row of softDeleteRows) {
        await appendAccountDeleteAuditLog({
          client,
          actorId: currentUserId,
          actorRole: currentUserRoleForGuard,
          targetUserId: String(row.id),
          targetIdentity: row.identity,
          previousStatus: row.status,
          deleteMode: 'soft',
          actionType: 'SOFT_DELETE',
        });
      }

      for (const row of hardDeleteRows) {
        await appendAccountDeleteAuditLog({
          client,
          actorId: currentUserId,
          actorRole: currentUserRoleForGuard,
          targetUserId: String(row.id),
          targetIdentity: row.identity,
          previousStatus: row.status,
          deleteMode: 'hard',
          actionType: 'HARD_DELETE',
        });
      }

      await client.query('COMMIT');

      logger.info('Patient account deletion completed by admin', {
        adminId: currentUserId,
        requestedIds: normalizedIds,
        hardDeletedIds: hardDeleteIds,
        softDeletedIds: softDeleteIds,
        deletedCredentialCount,
        softDeletedCredentialCount,
        deletedPatientRows,
        deletedPersonalRows,
        deletedRelatedRows,
      });

      const messageParts = [];
      if (deletedCredentialCount > 0) {
        messageParts.push(`Hard deleted ${deletedCredentialCount} patient account(s)`);
      }
      if (softDeletedCredentialCount > 0) {
        messageParts.push(`Soft deleted ${softDeletedCredentialCount} medical personnel account(s)`);
      }
      messageParts.push(`Removed ${deletedRelatedRows} related record(s)`);

      return {
        ok: true,
        message: `${messageParts.join('. ')}.`,
      };
    } catch (error) {
      await client.query('ROLLBACK');

      if (error?.name === 'GraphQLError') {
        throw error;
      }

      logger.error(`Patient account deletion failed. Transaction rolled back: ${error.message}`);
      throwGraphQLError(res)
        .message(`Patient deletion failed. Transaction rolled back. ${error.message || ''}`.trim())
        .status(500)
        .throw();
    } finally {
      client.release();
    }
  },

  _createPermissionTemplate: async (_, { input }, { user, res }) => {
    const {
      label,
      permissions: permissionsList = [],
      permissionGroups = [],
      defaultBranch = 'Both',
    } = input;

    const hasPermissionPayload =
      (Array.isArray(permissionsList) && permissionsList.length > 0)
      || (Array.isArray(permissionGroups) && permissionGroups.length > 0);

    // Validate required fields
    if (!label || !hasPermissionPayload) {
      throwGraphQLError(res)
        .message('label and at least one permission payload are required.')
        .status(400)
        .throw();
    }
    if (label === 'Admin') {
      throwGraphQLError(res).message('The Admin role name is reserved.').status(403).throw();
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      // Reuse shared template tiering normalization (flat + grouped input).
      const normalizedPermissionsList = normalizeTemplatePermissionsInput({
        permissionsList,
        permissionGroups,
        defaultBranch,
      });

      const template = await createPermissionTemplate({
        label,
        permissionsList: normalizedPermissionsList,
        createdBy: user.id,
        defaultBranch,
        auditActorId: user.id,
        client,
      });

      const documentChangeSummary = summarizeDocumentPermissionChanges([], template.permissions);
      await logTemplateDocumentPermissionChange({
        client,
        eventType: 'DOCUMENT_PERMISSION_TEMPLATE_CREATED',
        action: 'CREATE_PERMISSION_TEMPLATE',
        actorId: user.id,
        templateId: template.id,
        templateLabel: template.label,
        changeSummary: documentChangeSummary,
      });

      await client.query('COMMIT');

      logger.info(`Permission template created: templateId=${template.id}, by adminId=${user.id}`);

      return {
        ok: true,
        message: 'Permission template created successfully.',
        template
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Failed to create permission template: ${error.message}`);
      throwGraphQLError(res)
        .message(`Failed to create template: ${error.message}`)
        .status(500)
        .throw();
    } finally {
      client.release();
    }
  },

  _updatePermissionTemplate: async (_, { templateId, input }, { user, res }) => {
    const {
      label,
      permissions: permissionsList = [],
      permissionGroups = [],
      defaultBranch = 'Both',
    } = input;

    const hasPermissionPayload =
      (Array.isArray(permissionsList) && permissionsList.length > 0)
      || (Array.isArray(permissionGroups) && permissionGroups.length > 0);

    // Validate at least one field provided
    if (label === undefined && !hasPermissionPayload) {
      throwGraphQLError(res)
        .message('At least one field (label, permissions, permissionGroups) must be provided.')
        .status(400)
        .throw();
    }
    if (label === 'Admin') {
      throwGraphQLError(res).message('The Admin role name is reserved.').status(403).throw();
    }

    const client = await db.connect();
    let template;
    let affectedStaffCount = 0;
    let affectedStaffForReload = [];

    try {
      await client.query('BEGIN');

      const existingTemplate = await getPermissionTemplate(templateId, client, { forUpdate: true });
      if (!existingTemplate) {
        throwGraphQLError(res).message('Permission template not found.').status(404).throw();
      }
      if (existingTemplate.label === 'Admin') {
        throwGraphQLError(res)
          .message('The Admin template is protected and cannot be modified.')
          .status(403)
          .throw();
      }

      // Reuse shared template tiering normalization (flat + grouped input).
      const normalizedPermissionsList = hasPermissionPayload
        ? normalizeTemplatePermissionsInput({
          permissionsList,
          permissionGroups,
          defaultBranch,
        })
        : undefined;

      template = await updatePermissionTemplate({
        templateId,
        label,
        previousLabel: existingTemplate.label,
        permissionsList: normalizedPermissionsList,
        defaultBranch,
        auditActorId: user.id,
        client,
      });

      const finalRoleLabel = template.label;
      const labelChanged = finalRoleLabel !== existingTemplate.label;

      // If label changed, update MedicalPersonnel.role for all linked staff first
      if (labelChanged) {
        await client.query(
          `UPDATE "MedicalPersonnel" SET role = $1 WHERE role = $2`,
          [finalRoleLabel, existingTemplate.label]
        );
        logger.info(`Staff roles renamed from "${existingTemplate.label}" to "${finalRoleLabel}"`);
      }

      // If permissions changed, propagate to all staff with this role
      if (hasPermissionPayload) {
        const propagation = await propagateTemplatePermissions({
          template,
          assignedBy: user.id,
          client,
        });
        affectedStaffCount = propagation.affectedCount;
        affectedStaffForReload = propagation.affectedStaff;
      } else if (labelChanged) {
        // Label-only updates still change the staff-visible role and must trigger reloads.
        const affectedStaffResult = await client.query(
          `SELECT id, designation AS branch, is_active
             FROM "MedicalPersonnel"
            WHERE role = $1`,
          [finalRoleLabel]
        );

        affectedStaffForReload = affectedStaffResult.rows.map((row) => ({
          userId: String(row.id),
          branch: row.branch || 'Both',
          status: row.is_active ? 'Active' : 'Suspended',
        }));
        affectedStaffCount = affectedStaffForReload.length;
      }

      await db.setSystemAuditLog({
        client,
        eventType: 'ROLE_MANAGEMENT',
        actorId: user.id,
        actorType: 'Staff',
        targetId: null,
        action: 'UPDATE_PERMISSION_TEMPLATE',
        details: JSON.stringify({
          templateId: Number(templateId),
          previousLabel: existingTemplate.label,
          label: finalRoleLabel,
          changedPermissionKeys: normalizedPermissionsList?.map(({ key }) => key) || [],
          affectedStaffCount,
        }),
        changedBy: 'Medical',
      });

      const documentChangeSummary = summarizeDocumentPermissionChanges(
        existingTemplate.permissions,
        template.permissions,
      );
      await logTemplateDocumentPermissionChange({
        client,
        eventType: 'DOCUMENT_PERMISSION_TEMPLATE_UPDATED',
        action: 'UPDATE_PERMISSION_TEMPLATE',
        actorId: user.id,
        templateId,
        templateLabel: template.label,
        changeSummary: documentChangeSummary,
      });

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (error?.name === 'GraphQLError') throw error;
      logger.error(`Failed to update permission template: ${error.message}`);
      throwGraphQLError(res)
        .message(`Failed to update template: ${error.message}`)
        .status(500)
        .throw();
    } finally {
      client.release();
    }

    const timestamp = new Date().toISOString();
    for (const staff of affectedStaffForReload) {
      const payload = {
        userId: String(staff.userId),
        newRole: template.label,
        newBranch: staff.branch || 'Both',
        newStatus: staff.status || 'Active',
        reason: 'templatePermissionsChanged',
        timestamp,
      };
      try {
        emitToUser(payload.userId, 'accountUpdated', payload);
      } catch (error) {
        logger.error(`Failed to notify staff of template update: templateId=${templateId}, staffId=${payload.userId}, error=${error.message}`);
      }
    }

    logger.info(`Permission template updated: templateId=${templateId}, by adminId=${user.id}, affectedStaff=${affectedStaffCount}`);

    return {
      ok: true,
      message: affectedStaffCount > 0
        ? `Permission template updated successfully. Permissions propagated to ${affectedStaffCount} staff member(s).`
        : 'Permission template updated successfully.',
      template,
    };
  },

  _deletePermissionTemplate: async (_, { templateId }, { user, res }) => {
    // Verify template exists
    const existingTemplate = await getPermissionTemplate(templateId);
    if (!existingTemplate) {
      throwGraphQLError(res)
        .message('Permission template not found.')
        .status(404)
        .throw();
    }

    try {
      const deleted = await deletePermissionTemplate(templateId, { auditActorId: user.id });

      logger.info(`Permission template deleted: templateId=${templateId}, by adminId=${user.id}`);

      return {
        ok: deleted,
        message: deleted
          ? 'Permission template deleted successfully.'
          : 'Permission template not found.'
      };
    } catch (error) {
      logger.error(`Failed to delete permission template: ${error.message}`);
      throwGraphQLError(res)
        .message(`Failed to delete template: ${error.message}`)
        .status(500)
        .throw();
    }
  },

  _applyTemplateToStaff: async (_, { userId, templateId }, { user, res }) => {
    // Verify user exists and is Medical staff - also get their branch designation
    const userResult = await db.query(
      `SELECT uc.id, uc.identity, mp.id AS "medicalId", mp.designation AS branch, mp.role, mp.is_active
       FROM "UserCredentials" uc
       LEFT JOIN "MedicalPersonnel" mp ON mp.id = uc.id
       WHERE uc.id = $1
       `,
      [userId]
    );

    if (userResult.rows.length === 0) {
      throwGraphQLError(res).message('User not found.').status(404).throw();
    }

    const targetUser = userResult.rows[0];
    if (targetUser.medicalId === null) {
      throwGraphQLError(res)
        .message('Template can only be applied to Medical staff accounts.')
        .status(403)
        .throw();
    }

    // Verify template exists
    const template = await getPermissionTemplate(templateId);
    if (!template) {
      throwGraphQLError(res)
        .message('Permission template not found.')
        .status(404)
        .throw();
    }

    try {
      let result;
      await applyPermissionChangeWithAudit({
        actorId: user.id, userId, action: 'APPLY_PERMISSION_TEMPLATE',
        details: { userId: String(userId), templateId: String(templateId) },
        apply: async client => {
          result = await applyTemplateToStaff({ personnelId: userId, templateId, assignedBy: user.id, staffBranch: targetUser.branch, client });
        },
      });

      emitToUser(String(userId), 'accountUpdated', {
        userId: String(userId),
        newRole: targetUser.role || null,
        newBranch: targetUser.branch || 'Both',
        newStatus: targetUser.is_active ? 'Active' : 'Suspended',
        reason: 'templatePermissionsChanged',
        timestamp: new Date().toISOString(),
      });

      logger.info(`Template applied to staff: userId=${userId}, templateId=${templateId}, staffBranch=${targetUser.branch}, by adminId=${user.id}`);

      return {
        ok: true,
        message: `Successfully applied template "${template.label}" to staff. ${result.appliedCount} permissions were set.`
      };
    } catch (error) {
      logger.error(`Failed to apply template to staff: ${error.message}`);
      throwGraphQLError(res)
        .message(`Failed to apply template: ${error.message}`)
        .status(500)
        .throw();
    }
  },

  _initiateAdminTransfer: async (_, { newAdminUserId, password }, { user, res }) => {
    if (!password) {
      throwGraphQLError(res)
        .message('Password is required to initiate admin transfer.')
        .status(400)
        .throw();
    }

    const oldAdminId = user.id;

    // 🔍 DEBUG: Log argument types at entry
    logger.warn(`[ADMIN_TRANSFER_DEBUG] Entry: oldAdminId=${oldAdminId} (${typeof oldAdminId}), newAdminUserId=${newAdminUserId} (${typeof newAdminUserId}), password type=${typeof password}`);

    try {
      // ✅ RATE LIMIT 1: Check if admin is locked out from password failures
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 1: isAdminTransferPasswordLocked');
      const { locked: pwLocked, ttl: pwLockTTL } = await isAdminTransferPasswordLocked(oldAdminId);
      if (pwLocked) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Admin locked out - too many password failures',
            lockoutRemainingSeconds: pwLockTTL,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        logger.warn(`Admin ${oldAdminId} attempted transfer while password-locked (TTL: ${pwLockTTL}s)`);

        throwGraphQLError(res)
          .message(`Too many password failures. Try again in ${pwLockTTL} seconds.`)
          .status(429)
          .throw();
      }

      // ✅ RATE LIMIT 2: Check initiation cooldown (5-minute minimum between transfers)
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 2: recordAdminTransferAttempt');
      const { allowed: canInitiate, retryAfterSeconds } = await recordAdminTransferAttempt(oldAdminId);
      if (!canInitiate) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Transfer initiation cooldown active',
            retryAfterSeconds,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        logger.info(`Admin ${oldAdminId} on transfer initiation cooldown (${retryAfterSeconds}s remaining)`);

        throwGraphQLError(res)
          .message(`Transfer already initiated. Try again in ${retryAfterSeconds} seconds.`)
          .status(429)
          .throw();
      }

      // ✅ RATE LIMIT 3: Check for active pending transfer
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 3: getAdminActivePendingTransfer');
      const { hasPending } = await getAdminActivePendingTransfer(oldAdminId);
      if (hasPending) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Duplicate transfer attempt - transfer already pending',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        logger.warn(`Admin ${oldAdminId} attempted to initiate a transfer while one was pending`);

        throwGraphQLError(res)
          .message('You already have a pending admin transfer. Complete or cancel it first.')
          .status(409)
          .throw();
      }

      // Get current admin's user record for password verification
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 4: findEmailByUserId');
      const oldAdminEmail = await db.findEmailByUserId(oldAdminId);
      if (!oldAdminEmail) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Current admin email not found',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Unable to verify your credentials.')
          .status(500)
          .throw();
      }

      // Fetch admin credentials to verify password
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 5: findUserByEmail');
      const adminCredentials = await db.findUserByEmail(oldAdminEmail);

      if (!adminCredentials || !adminCredentials.password_hash) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Current admin credentials not found',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Unable to verify your credentials.')
          .status(500)
          .throw();
      }

      // ✅ CRITICAL: Verify password
      logger.warn(`[ADMIN_TRANSFER_DEBUG] Step 6: verifyPassword, passwordType=${typeof password}, hashType=${typeof adminCredentials.password_hash}, hashLength=${adminCredentials.password_hash?.length}`);
      const passwordValid = await verifyPassword(password, adminCredentials.password_hash);
      if (!passwordValid) {
        // Record the failed attempt and get updated failure count and lockout status
        const { failures, locked, lockoutTTL } = await recordAdminTransferPasswordFailure(oldAdminId);

        const baseDelayMs = failures * 1000;
        await delayRandom(Math.max(100, baseDelayMs - 100), baseDelayMs + 100);

        // Log failed password attempt
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Invalid password provided',
            passwordFailureCount: failures,
            isLocked: locked,
            lockoutTTL: locked ? lockoutTTL : null,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        logger.warn(`Admin ${oldAdminId} invalid password (attempt ${failures}/${3}${locked ? ' - LOCKED' : ''})`);

        if (locked) {
          throwGraphQLError(res)
            .message(`Too many invalid passwords. Locked for ${lockoutTTL} seconds.`)
            .status(429)
            .throw();
        }

        throwGraphQLError(res)
          .message(`Invalid password. ${3 - failures} attempt(s) remaining before lockout.`)
          .status(403)
          .throw();
      }

      // ✅ Password valid - clear failure counter
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 7: clearAdminTransferPasswordFailures');
      await clearAdminTransferPasswordFailures(oldAdminId);

      // Validate that new admin user exists and is different from current admin
      // PostgreSQL treats numeric IDs such as "0012" and 12 as the same account.
      if (Number.isSafeInteger(Number(oldAdminId)) && Number(oldAdminId) === Number(newAdminUserId)) {
        // Log failed attempt
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Cannot transfer to self',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Cannot transfer admin privileges to yourself.')
          .status(400)
          .throw();
      }

      // Check if new admin is an active medical personnel
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 8: isActiveMedicalPersonnel');
      const isActive = await db.isActiveMedicalPersonnel(newAdminUserId);
      if (!isActive) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Target not active medical personnel',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Target user is not an active medical personnel.')
          .status(400)
          .throw();
      }

      // Check if new admin is validated
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 9: isUserValidated');
      const isValidated = await db.isUserValidated(newAdminUserId);
      if (!isValidated) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Target user not validated',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Target user has not been validated.')
          .status(400)
          .throw();
      }

      // Check if new admin has 2FA enabled
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 10: findEmailByUserId(newAdminUserId)');
      const newAdminUser = await db.findEmailByUserId(newAdminUserId);
      if (!newAdminUser) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Target user not found',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Target user not found.')
          .status(404)
          .throw();
      }

      const allowBootstrapAdmin = process.env.ALLOW_BOOTSTRAP_ADMIN === 'true';

      const newAdminData = await db.getUserConsentStateByEmail(newAdminUser);
      if (!newAdminData?.totp_enabled) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Incoming admin has not enabled an authenticator app',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('The incoming admin must enable an authenticator app in Settings before the transfer.')
          .status(400)
          .throw();
      }

      // Check if current admin has 2FA enabled (bypass in bootstrap mode)
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 12: getUserConsentStateByEmail(oldAdminEmail)');
      const oldAdminData = await db.getUserConsentStateByEmail(oldAdminEmail);

      if (!oldAdminData?.allow_email_2fa && !oldAdminData?.totp_enabled) {
        // Allow bypass if ALLOW_BOOTSTRAP_ADMIN is enabled (for initial admin bootstrap)
        if (allowBootstrapAdmin) {
          logger.warn(`[BOOTSTRAP_BYPASS] Admin 2FA check bypassed for adminId=${oldAdminId} (ALLOW_BOOTSTRAP_ADMIN=true)`);
          await db.setSystemAuditLog({
            eventType: 'ADMIN_TRANSFER_BOOTSTRAP_BYPASS',
            actorId: oldAdminId,
            actorType: 'Staff',
            targetId: newAdminUserId,
            action: 'INITIATE_ADMIN_TRANSFER',
            details: JSON.stringify({
              reason: 'Bootstrap admin 2FA check bypassed (ALLOW_BOOTSTRAP_ADMIN=true)',
              timestamp: new Date().toISOString(),
            }),
            changedBy: 'Medical',
          });
        } else {
          await db.setSystemAuditLog({
            eventType: 'ADMIN_TRANSFER_FAILED',
            actorId: oldAdminId,
            actorType: 'Staff',
            targetId: newAdminUserId,
            action: 'INITIATE_ADMIN_TRANSFER',
            details: JSON.stringify({
              reason: 'Current admin has no 2FA enabled (email 2FA or authenticator app required)',
              timestamp: new Date().toISOString(),
            }),
            changedBy: 'Medical',
          });

          logger.warn(`Admin ${oldAdminId} attempted transfer without 2FA enabled`);
          throwGraphQLError(res)
            .message('Current admin must have 2FA enabled (email 2FA or authenticator app) to transfer privileges.')
            .status(400)
            .throw();
        }
      }

      // Generate verification token (or use bootstrap marker if enabled)
      let verificationToken;
      const isBootstrapMode = process.env.ALLOW_BOOTSTRAP_ADMIN === 'true';

      const requiresTotp = !isBootstrapMode && Boolean(oldAdminData?.totp_enabled);

      if (requiresTotp && !isTotpAvailable()) {
        throwGraphQLError(res).message('Authenticator verification is unavailable.').status(503).throw();
      }

      if (isBootstrapMode) {
        logger.warn(`[BOOTSTRAP_MODE] Skipping OTP generation for adminId=${oldAdminId}, newAdminId=${newAdminUserId}`);
        verificationToken = 'BOOTSTRAP_ADMIN_TRANSFER';
      } else if (requiresTotp) {
        verificationToken = crypto.randomBytes(32).toString('hex');
      } else {
        logger.warn('[ADMIN_TRANSFER_DEBUG] Step 13: generateOTP');
        verificationToken = generateOTP(8);
      }

      // Store transfer session in Redis
      logger.warn('[ADMIN_TRANSFER_DEBUG] Step 14: createAdminTransferSession');
      const createdTransferToken = await createAdminTransferSession(oldAdminId, newAdminUserId, verificationToken);
      if (!createdTransferToken) {
        throwGraphQLError(res)
          .message('A transfer is already pending. Complete it or wait for it to expire before starting another.')
          .status(409)
          .throw();
      }

      if (!isBootstrapMode && !requiresTotp) {
        try {
          await enqueueAdminTransferEmail(oldAdminEmail, verificationToken, newAdminUser);
        } catch (error) {
          await deleteAdminTransferSession(verificationToken);
          throw error;
        }
      }

      // Log successful initiation
      await db.setSystemAuditLog({
        eventType: isBootstrapMode ? 'ADMIN_TRANSFER_INITIATED_BOOTSTRAP' : 'ADMIN_TRANSFER_INITIATED',
        actorId: oldAdminId,
        actorType: 'Staff',
        targetId: newAdminUserId,
        action: 'INITIATE_ADMIN_TRANSFER',
        details: JSON.stringify({
            oldAdminEmail,
            newAdminEmail: newAdminUser,
          bootstrapMode: isBootstrapMode,
          timestamp: new Date().toISOString(),
        }),
        changedBy: 'Medical',
      });

      logger.info(`Admin transfer initiated: oldAdminId=${oldAdminId}, newAdminId=${newAdminUserId}, bootstrapMode=${isBootstrapMode}`);

      return {
        ok: true,
        message: isBootstrapMode
          ? 'Bootstrap mode: Admin transfer ready to confirm (no email required).'
          : requiresTotp
            ? 'Enter a code from your authenticator app to confirm the transfer.'
            : 'Verification email sent. Please check your email and use the token to confirm the transfer.',
        verificationRequired: !isBootstrapMode,
        transferKey: requiresTotp ? verificationToken : null,
        bootstrapMode: isBootstrapMode,
      };
    } catch (error) {
      // 🔍 DEBUG: Full error with stack trace
      logger.error(`[ADMIN_TRANSFER_DEBUG] CAUGHT ERROR: ${error.message}`);
      logger.error(`[ADMIN_TRANSFER_DEBUG] STACK: ${error.stack}`);
      // If error wasn't already logged (non-GraphQL errors)
      if (!error.extensions) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminUserId,
          action: 'INITIATE_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: error.message,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });
      }
      throw error;
    }
  },

  _confirmAdminTransfer: async (_, { verificationToken, totpCode }, { user, res }) => {
    const currentUserId = user.id;
    const isBootstrapMode = process.env.ALLOW_BOOTSTRAP_ADMIN === 'true';
    const isBootstrapToken = verificationToken === 'BOOTSTRAP_ADMIN_TRANSFER';
    const isTotpTransfer = typeof verificationToken === 'string' && /^[a-f0-9]{64}$/.test(verificationToken);
    const validConfirmation = isBootstrapToken ? isBootstrapMode :
      isTotpTransfer ? typeof totpCode === 'string' && /^\d{6}$/.test(totpCode) :
        typeof verificationToken === 'string' && /^\d{8}$/.test(verificationToken);
    if (!validConfirmation) {
      throwGraphQLError(res)
        .message('Invalid or expired verification token.')
        .status(400)
        .throw();
    }

    if (await rateLimitIP(String(currentUserId), 'admin-transfer-confirm', 8, 300)) {
      throwGraphQLError(res).message('Too many confirmation attempts. Try again in a few minutes.').status(429).throw();
    }

    const client = await db.connect();
    try {
      // Retrieve transfer session from Redis
      const transferSession = await getAdminTransferSession(verificationToken);

      if (!transferSession) {
        // Log failed verification attempt
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: currentUserId,
          actorType: 'Staff',
          targetId: null,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Invalid or expired verification token',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Invalid or expired verification token.')
          .status(400)
          .throw();
      }

      const { oldAdminId, newAdminId } = transferSession;

      if (isBootstrapMode && isBootstrapToken) {
        logger.warn(`[BOOTSTRAP_MODE] Admin transfer confirmation using bootstrap token for oldAdminId=${oldAdminId}, newAdminId=${newAdminId}`);
      }

      // Verify that the current user is the old admin
      if (String(currentUserId) !== String(oldAdminId)) {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: currentUserId,
          actorType: 'Staff',
          targetId: newAdminId,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Unauthorized confirmation attempt',
            expectedAdminId: oldAdminId,
            attemptedByUserId: currentUserId,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('You are not authorized to confirm this transfer.')
          .status(403)
          .throw();
      }

      // Verify that the old admin still has admin privileges
      const {permitted: isCurrentlyAdmin} = await isMedicalPermitted(
        oldAdminId,
        permissions.is_admin
      );

      if (!isCurrentlyAdmin) {
        await deleteAdminTransferSession(verificationToken);
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminId,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Old admin no longer has admin privileges',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('You no longer have admin privileges.')
          .status(403)
          .throw();
      }

      // Re-validate new admin (in case status changed during verification period)
      const isActive = await db.isActiveMedicalPersonnel(newAdminId);
      if (!isActive) {
        await deleteAdminTransferSession(verificationToken);
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminId,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Target user no longer active medical personnel',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Target user is no longer an active medical personnel.')
          .status(400)
          .throw();
      }

      const isValidated = await db.isUserValidated(newAdminId);
      if (!isValidated) {
        await deleteAdminTransferSession(verificationToken);
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: oldAdminId,
          actorType: 'Staff',
          targetId: newAdminId,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Target user no longer validated',
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });

        throwGraphQLError(res)
          .message('Target user is no longer validated.')
          .status(400)
          .throw();
      }

      const newAdminEmail = await db.findEmailByUserId(newAdminId);
      const oldAdminEmail = await db.findEmailByUserId(oldAdminId);

      // Perform atomic transfer using database transaction with raw SQL
      await client.query('BEGIN');

      // Serialize confirmations and recheck both accounts while their records
      // are locked so eligibility cannot change between validation and transfer.
      const lockedAccounts = await client.query(
        `SELECT mp.id, mp.is_active, uc.credentials_status, uc.allow_email_2fa, uc.totp_enabled, uc.totp_secret
           FROM "MedicalPersonnel" mp
           JOIN "UserCredentials" uc ON uc.id = mp.id
          WHERE mp.id = ANY($1::int[])
          ORDER BY mp.id
          FOR UPDATE OF mp, uc`,
        [[Number(oldAdminId), Number(newAdminId)]]
      );
      const lockedById = new Map(lockedAccounts.rows.map((account) => [String(account.id), account]));
      const lockedOldAdmin = lockedById.get(String(oldAdminId));
      const lockedNewAdmin = lockedById.get(String(newAdminId));
      const currentAdminPermission = await client.query(
        `SELECT 1 FROM "rolesMap" rm
           JOIN "rolesTable" rt ON rt.id = rm."rolesId"
          WHERE rm."personnelId" = $1 AND rt.label = $2
          FOR UPDATE OF rm`,
        [oldAdminId, permissions.is_admin]
      );

      if (!lockedOldAdmin || !lockedNewAdmin || !lockedNewAdmin.is_active ||
          lockedNewAdmin.credentials_status !== 'Active' || currentAdminPermission.rowCount === 0) {
        throwGraphQLError(res)
          .message('Admin transfer eligibility changed. Start a new transfer after reviewing both accounts.')
          .status(409)
          .throw();
      }

      if (!lockedNewAdmin.totp_enabled || !lockedNewAdmin.totp_secret) {
        throwGraphQLError(res)
          .message('The incoming admin must enable an authenticator app in Settings before the transfer.')
          .status(409)
          .throw();
      }

      if (!isBootstrapToken && (Boolean(lockedOldAdmin.totp_enabled) !== isTotpTransfer ||
          (!isTotpTransfer && !lockedOldAdmin.allow_email_2fa))) {
        throwGraphQLError(res).message('Your verification method changed. Start a new transfer.').status(409).throw();
      }
      if (isTotpTransfer) {
        if (!isTotpAvailable() || !lockedOldAdmin.totp_secret) {
          throwGraphQLError(res).message('Authenticator verification is unavailable.').status(503).throw();
        }
        const step = totpMatchStep(totpCode, decryptTotpSecret(lockedOldAdmin.totp_secret));
        if (step === null) {
          throwGraphQLError(res).message('Invalid authenticator code.').status(400).throw();
        }
        if (!(await claimAdminTransferTotpStep(oldAdminId, step))) {
          throwGraphQLError(res).message('That code was already used. Wait for the next code and try again.').status(400).throw();
        }
      }

      // Grant admin to new user - raw SQL
      await client.query(
        `INSERT INTO "rolesMap" ("personnelId", "rolesId", branch, "assignedBy")
         SELECT $1, r.id, 'Both'::"UserDesignation", $2
         FROM "rolesTable" r
         WHERE r.label = $3
         ON CONFLICT ("personnelId", "rolesId") DO UPDATE
           SET branch = EXCLUDED.branch,
               "assignedBy" = EXCLUDED."assignedBy"`,
        [newAdminId, oldAdminId, permissions.is_admin]
      );

      // Remove admin from old user - raw SQL
      await client.query(
        `DELETE FROM "rolesMap"
         WHERE "personnelId" = $1
         AND "rolesId" = (SELECT id FROM "rolesTable" WHERE label = $2)`,
        [oldAdminId, permissions.is_admin]
      );

      // Update designations: new admin gets Both, old admin defaults to Manila
      await client.query(
        `UPDATE "MedicalPersonnel" SET designation = 'Both'::"UserDesignation" WHERE id = $1`,
        [newAdminId]
      );
      await client.query(
        `UPDATE "MedicalPersonnel" SET designation = NULL WHERE id = $1`,
        [oldAdminId]
      );

      // Update roles: new admin gets Admin role, old admin reverts to their previous role (or Staff)
      await client.query(
        `UPDATE "MedicalPersonnel" SET role = 'Admin' WHERE id = $1`,
        [newAdminId]
      );

      // Keep the former admin as staff in the same transaction. Do not select
      // an arbitrary newest template, which could grant unrelated privileges.
      await setStaffPermissionsExtended({
        personnelId: String(oldAdminId),
        permissionsList: [{ key: 'is_staff', enabled: true }],
        assignedBy: String(newAdminId),
        defaultBranch: 'Both',
        client,
      });

      // Log audit trail within transaction
      await db.setSystemAuditLog({
        client: client,
        eventType: isBootstrapMode && isBootstrapToken ? 'ADMIN_TRANSFER_SUCCESS_BOOTSTRAP' : 'ADMIN_TRANSFER_SUCCESS',
        actorId: oldAdminId,
        actorType: 'Staff',
        targetId: newAdminId,
        action: 'TRANSFER_ADMIN_PRIVILEGES',
        details: JSON.stringify({
          oldAdminId,
          oldAdminEmail,
          newAdminId,
          newAdminEmail,
          bootstrapMode: isBootstrapMode && isBootstrapToken,
          timestamp: new Date().toISOString(),
        }),
        changedBy: 'Medical',
      });

      await client.query('COMMIT');

      // Row locks ensure concurrent confirmations serialize. Consume the code
      // only after commit so a database failure leaves the transfer retryable.
      try {
        const consumed = await consumeAdminTransferSession(verificationToken, oldAdminId, newAdminId);
        if (!consumed) {
          logger.warn(`Committed admin transfer ${oldAdminId} -> ${newAdminId} with an already-consumed transfer code`);
        }
      } catch (cleanupError) {
        logger.error(`Admin transfer committed, but Redis cleanup failed: ${cleanupError.message}`);
      }

      logger.info(`Admin transfer completed successfully: oldAdminId=${oldAdminId}, newAdminId=${newAdminId}, bootstrapMode=${isBootstrapMode && isBootstrapToken}`);

      return {
        ok: true,
        message: isBootstrapMode && isBootstrapToken
          ? 'Admin privileges transferred successfully (bootstrap mode).'
          : 'Admin privileges transferred successfully.',
        oldAdminId: oldAdminId.toString(),
        newAdminId: newAdminId.toString(),
        bootstrapMode: isBootstrapMode && isBootstrapToken,
      };
    } catch (error) {
      await client.query('ROLLBACK');

      // Log rollback failure
      try {
        await db.setSystemAuditLog({
          eventType: 'ADMIN_TRANSFER_FAILED',
          actorId: currentUserId,
          actorType: 'Staff',
          targetId: null,
          action: 'CONFIRM_ADMIN_TRANSFER',
          details: JSON.stringify({
            reason: 'Transaction failed and rolled back',
            error: error.message,
            timestamp: new Date().toISOString(),
          }),
          changedBy: 'Medical',
        });
      } catch (logError) {
        logger.error(`Failed to log admin transfer failure: ${logError.message}`);
      }

      logger.error(`Admin transfer failed: ${error.message}`);

      // Only throw GraphQL error if it's not already a GraphQL error
      if (!error.extensions) {
        throwGraphQLError(res)
          .message(`Admin transfer failed: ${error.message}`)
          .status(500)
          .throw();
      }
      throw error;
    } finally {
      client.release();
    }
  },
};

module.exports = { Query, Mutation };
