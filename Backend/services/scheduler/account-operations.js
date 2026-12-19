const { setSystemAuditLog } = require('../../config/query');
const { deletePatientRecords } = require('./patient-deletion');

const operations = {
  'semester-inactivation': 'Semester Inactivation',
  'account-deletion': 'Account Deletion',
};

function inputError(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function normalizeConfig(operation, input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw inputError('Enter a valid account operation.');
  if (operation === 'semester-inactivation') {
    const { branch, identities } = input;
    const department = typeof input.department === 'string' ? input.department.trim() : '';
    if (Boolean(branch) === Boolean(department) || (branch && !['Manila', 'QuezonCity', 'Both'].includes(branch)) || department.length > 255) {
      throw inputError('Choose a branch or enter an employee department.');
    }
    if (!Array.isArray(identities) || !identities.length || identities.some(identity => !['Student', 'Employee'].includes(identity))) {
      throw inputError('Choose Students, Employees, or both.');
    }
    return { branch: branch || null, department: department || null, identities: [...new Set(identities)] };
  }
  if (operation === 'account-deletion') {
    if ('inactiveMonths' in input || 'noLoginMonths' in input) {
      const { inactiveMonths, noLoginMonths } = input;
      if ('ids' in input || ![inactiveMonths, noLoginMonths].every(n => Number.isInteger(n) && n > 0 && n <= 1200))
        throw inputError('Set both periods between one month and 100 years.');
      return { inactiveMonths, noLoginMonths };
    }
    const { ids } = input;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500 || ids.some(id =>
      !['string', 'number'].includes(typeof id) || !/^[1-9]\d*$/.test(String(id)) || Number(id) > 2147483647
    )) throw inputError('Select between 1 and 500 eligible patient accounts.');
    return { ids: [...new Set(ids.map(Number))] };
  }
  throw inputError('Unknown account operation.');
}

function parseManilaDate(value, now = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw inputError('Enter a valid Manila date and time.');
  }
  const wall = new Date(value + ':00.000Z');
  if (!Number.isFinite(+wall) || wall.toISOString().slice(0, 16) !== value) {
    throw inputError('Enter a valid Manila date and time.');
  }
  const instant = new Date(+wall - 8 * 60 * 60 * 1000);
  if (+instant <= now) throw inputError('Choose a future Manila date and time.');
  return instant;
}

const semestralScope = `
  SELECT uc.id
  FROM "UserCredentials" uc
  LEFT JOIN "UsersPersonal" up ON up.id = uc.id
  LEFT JOIN LATERAL (
    SELECT COALESCE(ed.label, ep.department) AS department
    FROM "patientUpdateLog" pul
    JOIN "profileRecord" pr ON pr.id = pul.id
    JOIN employee_profile ep ON ep."profileId" = pr.id
    LEFT JOIN employee_departments ed ON ed.id = ep."departmentId"
    WHERE pul."patientId" = uc.id AND pr.profile_type = 'Employee'
    ORDER BY pul.created_at DESC, pul.id DESC LIMIT 1
  ) latest ON $3::text IS NOT NULL
  WHERE uc.identity::text = ANY($1::text[]) AND uc.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM "MedicalPersonnel" mp WHERE mp.id = uc.id)
    AND ($2::text IS NULL OR up.branch::text = $2 OR
      ($2 = 'Both' AND up.branch::text IN ('Manila', 'QuezonCity')))
    AND ($3::text IS NULL OR LOWER(latest.department) = LOWER($3))`;

const canInactivate = `(uc.credentials_status IS NULL OR uc.credentials_status NOT IN ('Inactive', 'Locked'))`;

async function previewInactivation(client, config) {
  const { rows: [counts] } = await client.query(`
    WITH scoped AS (${semestralScope})
    SELECT COUNT(*)::int AS "scopedCount",
      COUNT(*) FILTER (WHERE ${canInactivate})::int AS "willUpdateCount"
    FROM scoped JOIN "UserCredentials" uc USING (id)
  `, [config.identities, config.branch, config.department]);
  return counts;
}

const patientAccount = `uc.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM "MedicalPersonnel" mp WHERE mp.id = uc.id)
  AND (uc.identity::text IN ('Student', 'Employee', 'Superior')
    OR EXISTS (SELECT 1 FROM "Patients" p WHERE p.id = uc.id))`;
const eligibleInactive = `(NOT uc."staffDeactivated" AND uc.credentials_status = 'Inactive' AND uc.updated_at + INTERVAL '1 year' < NOW())`;
const eligiblePatient = `${patientAccount}
  AND (${eligibleInactive} OR uc.credentials_status = 'Locked')`;
const patientName = `COALESCE(NULLIF(TRIM(CONCAT_WS(' ', up.first_name, up.last_name, up.suffix)), ''), 'Unverified User')`;

async function searchCandidates(client, { search = '', offset = 0, limit = 20 }) {
  const { rows } = await client.query(`
    SELECT uc.id, ${patientName} AS name, uc.email, up.branch::text AS branch,
      uc.credentials_status AS status, COUNT(*) OVER()::int AS total
    FROM "UserCredentials" uc LEFT JOIN "UsersPersonal" up USING (id)
    WHERE ${eligiblePatient} AND ($1::text IS NOT NULL OR ${eligibleInactive})
      AND ($1::text IS NULL OR uc.email ILIKE $1 OR uc.id::text ILIKE $1 OR ${patientName} ILIKE $1)
    ORDER BY uc.credentials_status::text, uc.updated_at, uc.id
    LIMIT $2 OFFSET $3
  `, [search.trim() ? '%' + search.trim() + '%' : null, limit, offset]);
  return { patients: rows.map(({ total, ...row }) => row), total: rows[0]?.total ?? 0 };
}

async function selectedCandidates(client, ids) {
  const { rows } = await client.query(`
    SELECT uc.id, ${patientName} AS name, uc.email, up.branch::text AS branch,
      uc.credentials_status AS status, (${eligiblePatient}) IS TRUE AS eligible
    FROM "UserCredentials" uc LEFT JOIN "UsersPersonal" up USING (id)
    WHERE uc.id = ANY($1::int[]) AND ${patientAccount}
    ORDER BY uc.id
  `, [ids]);
  return rows;
}

async function eligibleSelection(client, ids) {
  const { rows } = await client.query(`
    SELECT uc.id, uc.identity, uc.credentials_status AS status FROM "UserCredentials" uc
    WHERE uc.id = ANY($1::int[]) AND ${eligiblePatient}
    ORDER BY uc.id FOR UPDATE OF uc
  `, [ids]);
  return rows;
}

async function retentionMatches(client, config, lock = false) {
  const { rows } = await client.query(`
    SELECT ${lock ? 'uc.id, uc.identity, uc.credentials_status AS status' : 'COUNT(*)::int AS eligible'}
    FROM "UserCredentials" uc
    WHERE ${patientAccount} AND uc.credentials_status='Inactive' AND NOT uc."staffDeactivated"
      AND uc.inactive_since + make_interval(months => $1) < now()
      AND uc.created_at + make_interval(months => $2) <= now()
      AND NOT EXISTS (
        SELECT 1 FROM "UserLoginAttempt" a WHERE a.user_id=uc.id
          AND a.was_successful AND a.type='Patient'
          AND (a.attempted_at IS NULL OR a.attempted_at + make_interval(months => $2) > now())
      )
    ${lock ? 'ORDER BY uc.id FOR UPDATE OF uc' : ''}
  `, [config.inactiveMonths, config.noLoginMonths]);
  return lock ? rows : rows[0];
}

async function auditOperation(client, task, eventType, action, details) {
  await setSystemAuditLog({
    client, eventType, action, actorId: task.authorized_by, actorType: 'Staff',
    targetId: null, changedBy: 'Medical', details: JSON.stringify({ scheduleId: task.job, ...details }),
  });
}

async function executeAccountOperation(client, task) {
  const { rowCount } = await client.query(`
    SELECT mp.id FROM "MedicalPersonnel" mp
    JOIN "UserCredentials" uc ON uc.id = mp.id
    JOIN "rolesMap" rm ON rm."personnelId" = mp.id
    JOIN "rolesTable" rt ON rt.id = rm."rolesId"
    WHERE mp.id = $1 AND mp.is_active AND mp.deleted_at IS NULL
      AND uc.deleted_at IS NULL AND uc.credentials_status IS DISTINCT FROM 'Locked'
      AND rt.label = 'IS_ADMIN'
    FOR SHARE OF mp, uc, rm, rt
  `, [task.authorized_by]);
  if (!rowCount) throw Object.assign(new Error('Schedule author is no longer an active administrator'), { code: 'SCHEDULE_ACCESS_REVOKED' });

  const config = normalizeConfig(task.account_operation, task.operation_config);
  if (task.account_operation === 'semester-inactivation') {
    const { rows: [counts] } = await client.query(`
      WITH scoped AS (${semestralScope}), updated AS (
        UPDATE "UserCredentials" uc SET credentials_status = 'Inactive'
        FROM scoped WHERE uc.id = scoped.id AND ${canInactivate} RETURNING uc.id
      )
      SELECT (SELECT COUNT(*)::int FROM scoped) AS scoped, (SELECT COUNT(*)::int FROM updated) AS updated
    `, [config.identities, config.branch, config.department]);
    await auditOperation(client, task, 'SEMESTER_INACTIVATION', 'SEMESTER_INACTIVATION', { ...config, ...counts });
    return `${counts.updated} of ${counts.scoped} accounts set to Inactive`;
  }

  await client.query('SET CONSTRAINTS ALL DEFERRED');
  const eligible = config.ids ? await eligibleSelection(client, config.ids) : await retentionMatches(client, config, true);
  if (eligible.length) await deletePatientRecords(client, eligible.map(row => String(row.id)));
  for (const row of eligible) {
    await auditOperation(client, task, 'ACCOUNT_HARD_DELETE', 'HARD_DELETE_ACCOUNT', {
      targetUserId: String(row.id), targetIdentity: row.identity, previousStatus: row.status, deleteMode: 'hard',
      actorRole: 'admin', actionType: 'HARD_DELETE',
    });
  }
  if (!config.ids) return `${eligible.length} inactive patients deleted`;
  return `${eligible.length} deleted, ${config.ids.length - eligible.length} skipped`;
}

module.exports = {
  operations, normalizeConfig, parseManilaDate, previewInactivation, searchCandidates,
  selectedCandidates, eligibleSelection, retentionMatches, executeAccountOperation,
};
