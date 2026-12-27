const router = require('express').Router();
const pool = require('../config/db');
const { jwtProtect } = require('../config/middleware/jwtProtect');
const { checkCredentialsStatus } = require('../config/middleware/activeCredential');
const permit = require('../services/authorization/permit');
const { recordStaffAction, withStaffAudit } = require('../services/staff-audit');
const { clinics, scan, performance } = require('../services/operations');
const rights = permit.permissions;

router.use(jwtProtect('medical'), checkCredentialsStatus, (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
function requireValue(ok, status = 400) {
  if (!ok) throw Object.assign(new Error(), { status });
}
function route(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req.user.id, req.method === 'GET' ? req.query : req.body || {}));
    } catch (error) {
      const status = [400, 403, 409].includes(error.status) ? error.status : 503;
      res
        .status(status)
        .json({
          error:
            status === 409 ? 'The record changed. Refresh and retry.' : 'Unable to complete this request.',
        });
    }
  };
}
async function locations(actor, ...keys) {
  const grants = await Promise.all(
    keys.map((key) => permit.getAuthorizedClinicLocations(actor, rights[key])),
  );
  return grants[0].filter((site) => grants.every((list) => list.includes(site)));
}
async function admin(actor, campus) {
  requireValue(await permit.isMedicalAdmin(actor), 403);
  const branch = await permit.getStaffBranch(actor, null);
  requireValue(Object.hasOwn(clinics, campus) && (branch === 'Both' || branch === campus), 403);
}

router.get(
  '/actions',
  route(async (actor) => {
    const visits = await locations(actor, 'appointment_allow_view_records', 'appointment_allow_attendance');
    const chat = await locations(actor, 'health_chat_allow_queue', 'health_chat_allow_triage');
    const campuses = Object.keys(clinics).filter((c) => clinics[c].some((site) => chat.includes(site)));
    const {
      rows: [counts],
    } = await pool.query(
      `SELECT
    (SELECT count(*)::int FROM clinic_queue WHERE clinic=ANY($1) AND state='Waiting'
      AND day=(now() AT TIME ZONE 'Asia/Manila')::date) AS waiting,
    (SELECT count(*)::int FROM engagement_task WHERE clinic=ANY($1) AND state='Open'
      AND due<=(now() AT TIME ZONE 'Asia/Manila')::date) AS due,
    (SELECT count(*)::int FROM "HealthChat" h JOIN "UsersPersonal" u ON u.id=h."patientId"
      WHERE u.branch::text=ANY($2) AND urgent AND status IN ('Open','Ongoing')
      AND "urgencyAcknowledgedAt" IS NULL) AS urgent`,
      [visits, campuses],
    );
    if (process.env.CLINIC_QUEUE_ENABLED === 'false') counts.waiting = 0;
    if (process.env.ENGAGEMENT_ENABLED === 'false') counts.due = 0;
    return counts;
  }),
);

router.get(
  '/timeline',
  route(async (actor, { patient }) => {
    requireValue(
      typeof patient === 'string' && /^[1-9]\d{0,9}$/.test(patient) && Number(patient) <= 2147483647,
    );
    const {
      rows: [person],
    } = await pool.query('SELECT branch FROM "UsersPersonal" WHERE id=$1', [patient]);
    const branch = await permit.getStaffBranch(actor, null);
    requireValue(person && (branch === 'Both' || branch === person.branch), 403);
    const allowed = async (...keys) => {
      for (const key of keys) {
        if (!(await permit.isMedicalPermittedPatientBased(actor, rights[key], Number(patient)))) return false;
      }
      return true;
    };
    const events = [];
    async function add(label, sql, params = [patient]) {
      const { rows } = await pool.query(sql + ' ORDER BY stamp DESC NULLS LAST LIMIT 20', params);
      for (const row of rows) if (row.stamp) events.push({ label, stamp: row.stamp });
    }
    if (await allowed('document_allow_view', 'document_allow_issued')) {
      await add('Document issued', 'SELECT created_at AS stamp FROM "PatientDocuments" WHERE "patientId"=$1');
    }
    if (await allowed('health_chat_allow_read', 'health_chat_allow_queue')) {
      await add(
        'Health Chat closed',
        'SELECT session_end AS stamp FROM "HealthChat" WHERE "patientId"=$1 AND session_end IS NOT NULL',
      );
      await add(
        'Priority review requested',
        'SELECT raised AS stamp FROM operations_urgency o JOIN "HealthChat" h ON h.id=o.chat WHERE h."patientId"=$1',
      );
    }
    if (await allowed('appointment_allow_view_records', 'appointment_allow_attendance')) {
      const sites = await locations(actor, 'appointment_allow_view_records', 'appointment_allow_attendance');
      if (process.env.ENGAGEMENT_ENABLED !== 'false')
        await add(
          'Follow-up task created',
          'SELECT created AS stamp FROM engagement_task WHERE patient=$1 AND clinic=ANY($2)',
          [patient, sites],
        );
      if (process.env.CLINIC_QUEUE_ENABLED !== 'false')
        await add(
          'Joined clinic queue',
          'SELECT entered AS stamp FROM clinic_queue WHERE patient=$1 AND clinic=ANY($2)',
          [patient, sites],
        );
    }
    await recordStaffAction(
      actor,
      'PATIENT_RECORD_ACCESS',
      'VIEW_TIMELINE',
      { count: events.length },
      undefined,
      Number(patient),
    );
    return { events };
  }),
);

router.get(
  '/performance',
  route(async (actor, { campus, days }) => {
    requireValue(['7', '30', '90'].includes(days));
    const sites = await locations(actor, 'analytics_allow_view');
    requireValue(
      Object.hasOwn(clinics, campus) && clinics[campus].every((site) => sites.includes(site)),
      403,
    );
    await recordStaffAction(actor, 'ANALYTICS_ACCESS', 'VIEW_SERVICE_PERFORMANCE', { campus, days });
    return performance(campus, Number(days));
  }),
);

const staffSql = `SELECT m.id,m.designation,m.is_active,
  (SELECT totp_enabled FROM "UserCredentials" WHERE id=m.id) AS authenticator,
  (SELECT max(attempted_at) FROM "UserLoginAttempt" WHERE user_id=m.id AND was_successful) AS last_login,
  coalesce((SELECT jsonb_agg(jsonb_build_array(t.label,r.branch) ORDER BY t.label,r.branch)
    FROM "rolesMap" r JOIN "rolesTable" t ON t.id=r."rolesId" WHERE r."personnelId"=m.id),'[]') AS grants,
  latest.reviewed,latest.decision,latest.grants AS previous
  FROM "MedicalPersonnel" m LEFT JOIN LATERAL
    (SELECT * FROM operations_review WHERE staff=m.id ORDER BY id DESC LIMIT 1) latest ON true
  WHERE m.deleted_at IS NULL AND (m.designation::text=$1 OR (m.designation='Both' AND $2))`;

router.get(
  '/management',
  route(async (actor, { campus, section, page = '0' }) => {
    await admin(actor, campus);
    if (section === 'quality') {
      requireValue(typeof page === 'string' && /^\d{1,6}$/.test(page));
      const { rows: findings } = await pool.query(
        `SELECT rule,source_id,detected,owner,owner=$2 AS mine
      FROM operations_finding WHERE campus=$1 AND resolved IS NULL ORDER BY detected,rule,source_id LIMIT 51 OFFSET $3`,
        [campus, actor, Number(page) * 50],
      );
      const { rows: history } = await pool.query(
        'SELECT scanned,total FROM operations_scan WHERE campus=$1 ORDER BY id DESC LIMIT 10',
        [campus],
      );
      return { findings: findings.slice(0, 50), more: findings.length > 50, history };
    }
    if (section === 'targets') {
      const { rows } = await pool.query('SELECT * FROM operations_target WHERE campus=$1', [campus]);
      return rows[0] || { revision: 0 };
    }
    if (section === 'reviews') {
      const both = (await permit.getStaffBranch(actor, null)) === 'Both';
      const { rows } = await pool.query(staffSql + ' ORDER BY m.id', [campus, both]);
      await recordStaffAction(actor, 'ROLE_MANAGEMENT', 'VIEW_ACCESS_REVIEWS', { campus });
      return rows.map((row) => ({ ...row, self: Number(actor) === row.id }));
    }
    if (section === 'integrations') {
      const {
        rows: [feed],
      } = await pool.query(`SELECT enabled,heartbeat,failures,delivered_at,expired,overwritten,missing,
      (SELECT count(*) FROM security_feed) AS pending FROM security_feed_control`);
      const {
        rows: [audit],
      } = await pool.query('SELECT max("createdAt") AS last_audit FROM "SystemAuditLog"');
      return { ...feed, ...audit };
    }
    if (section === 'recovery') {
      const { rows } = await pool.query(
        `SELECT action,"createdAt" AS recorded,details->>'occurred' AS occurred,
      details->>'result' AS result FROM "SystemAuditLog"
      WHERE event_type='RECOVERY_CHECK' AND details->>'campus'=$1 ORDER BY id DESC LIMIT 20`,
        [campus],
      );
      return rows;
    }
    requireValue(false);
  }),
);

router.post(
  '/compare',
  route(async (actor, { campus, identifiers }) => {
    await admin(actor, campus);
    requireValue(
      Array.isArray(identifiers) &&
        identifiers.length > 0 &&
        identifiers.length <= 500 &&
        identifiers.every((id) => Number.isInteger(id) && id > 0 && id <= 2147483647),
    );
    const unique = [...new Set(identifiers)];
    const {
      rows: [counts],
    } = await pool.query(
      `SELECT count(*) FILTER(WHERE matches=1)::int AS matched,
    count(*) FILTER(WHERE matches>1)::int AS ambiguous, count(*) FILTER(WHERE matches=0)::int AS missing
    FROM (SELECT source.id,count(u.id) AS matches FROM unnest($1::int[]) AS source(id)
      LEFT JOIN "UsersPersonal" u ON u.identifier=source.id AND u.branch::text=$2 GROUP BY source.id) compared`,
      [unique, campus],
    );
    await recordStaffAction(actor, 'ACCOUNT_SETTINGS', 'COMPARE_DIRECTORY', {
      campus,
      total: identifiers.length,
    });
    return { ...counts, duplicates: identifiers.length - unique.length };
  }),
);

router.post(
  '/management',
  route(async (actor, input) => {
    const { campus, action } = input;
    await admin(actor, campus);
    if (action === 'scan') {
      await scan(campus, actor);
      return { ok: true };
    }
    return withStaffAudit(actor, 'ACCOUNT_SETTINGS', 'OPERATIONS_CHANGE', async (client) => {
      const details = { campus, action };
      if (action === 'claim' || action === 'release') {
        requireValue(['Inventory', 'Document', 'Visit'].includes(input.rule) && /^\d+$/.test(input.id));
        const result = await client.query(
          `UPDATE operations_finding SET owner=CASE WHEN $4 THEN $5::int ELSE NULL END
        WHERE campus=$1 AND rule=$2 AND source_id=$3 AND resolved IS NULL
          AND (($4 AND owner IS NULL) OR (NOT $4 AND owner=$5))`,
          [campus, input.rule, input.id, action === 'claim', actor],
        );
        requireValue(result.rowCount, 409);
        Object.assign(details, { rule: input.rule, id: input.id });
      } else if (action === 'targets') {
        requireValue(
          [input.wait, input.chat].every((n) => Number.isInteger(n) && n > 0 && n <= 1440) &&
            Number.isInteger(input.revision),
        );
        const result = await client.query(
          `INSERT INTO operations_target(campus,wait_minutes,chat_minutes)
        SELECT $1,$2,$3 WHERE $4::int=0 OR EXISTS(SELECT FROM operations_target WHERE campus=$1)
        ON CONFLICT(campus) DO UPDATE SET wait_minutes=$2,chat_minutes=$3,revision=operations_target.revision+1
        WHERE operations_target.revision=$4`,
          [campus, input.wait, input.chat, input.revision],
        );
        requireValue(result.rowCount, 409);
        Object.assign(details, { wait: input.wait, chat: input.chat });
      } else if (action === 'review') {
        requireValue(
          Number.isInteger(input.staff) &&
            input.staff !== Number(actor) &&
            ['Confirmed', 'Review required'].includes(input.decision),
        );
        const {
          rows: [staff],
        } = await client.query(staffSql + ' AND m.id=$3 FOR UPDATE OF m', [
          campus,
          (await permit.getStaffBranch(actor, null)) === 'Both',
          input.staff,
        ]);
        requireValue(staff && JSON.stringify(staff.grants) === JSON.stringify(input.grants), 409);
        await client.query(
          'INSERT INTO operations_review(staff,reviewer,decision,grants) VALUES ($1,$2,$3,$4)',
          [staff.id, actor, input.decision, JSON.stringify(staff.grants)],
        );
        Object.assign(details, { staff: staff.id, decision: input.decision });
      } else if (action === 'recovery') {
        const time = Date.parse(input.occurred);
        requireValue(
          Number.isFinite(time) &&
            time <= Date.now() &&
            ['Backup', 'Restore drill', 'Integrity check'].includes(input.kind) &&
            ['Passed', 'Failed'].includes(input.result),
        );
        await recordStaffAction(
          actor,
          'RECOVERY_CHECK',
          input.kind,
          { campus, occurred: new Date(time), result: input.result },
          client,
        );
      } else requireValue(false);
      return { result: { ok: true }, details };
    });
  }),
);
module.exports = router;
