const { connect, setSystemAuditLog } = require('../../../config/query.js');
const { recordPatientAction } = require('../../../services/patient-audit');
const db = require('../../../config/db.js');
const { jwtProtect } = require('../../../config/middleware/jwtProtect.js');
const { checkCredentialsStatus } = require('../../../config/middleware/activeCredential.js');

const institutions = {
  programs: { table: 'student_programs', name: 'label', max: 100 },
  departments: { table: 'employee_departments', name: 'label', max: 50 },
  positions: { table: 'employee_positions', name: 'label', max: 50 },
};

function check(condition, message, status = 409) {
  if (!condition) throw Object.assign(new Error(message), { publicStatus: status });
}

function transaction(handler) {
  return async (req, res) => {
    let client;
    try {
      client = await connect();
      await client.query('BEGIN');
      const result = await handler(client, req);
      await client.query('COMMIT');
      return res.json({ success: true, ...result });
    } catch (error) {
      if (client) await client.query('ROLLBACK');
      if (error.publicStatus) return res.status(error.publicStatus).json({ message: error.message });
      if (error.code === '23505') return res.status(409).json({ message: 'Entry or request already exists. Refresh the catalog.' });
      return res.status(500).json({ message: 'Could not save the review. Refresh and try again.' });
    } finally { client?.release(); }
  };
}

function patientRoutes(router) {
  const auth = [jwtProtect('patient'), checkCredentialsStatus];
  router.get('/catalog-requests', ...auth, async (req, res) => {
    try {
      const { rows } = await db.query(`SELECT kind, source_name, state, target_name FROM catalog_review
        WHERE requested_by = $1 AND source_id IS NULL ORDER BY id DESC LIMIT 50`, [req.user.id]);
      return res.json({ requests: rows });
    } catch { return res.status(500).json({ message: 'Could not load requests.' }); }
  });
  router.post('/catalog-requests', ...auth, transaction(async (client, req) => {
    const { kind, name } = req.body || {};
    check(typeof kind === 'string' && Object.hasOwn(institutions, kind), 'Invalid catalog.', 400);
    const c = institutions[kind];
    const value = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
    check(value && value.length <= c.max && !/[\x00-\x1f\x7f]/.test(value), 'Enter a valid name.', 400);
    await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [req.user.id]);
    const pending = await client.query(`SELECT id FROM catalog_review WHERE requested_by=$1 AND source_id IS NULL AND state='pending'`, [req.user.id]);
    check(pending.rows.length < 10, 'Review your pending requests before adding another.');
    const existing = await client.query(`SELECT id FROM "${c.table}" WHERE lower(employee_catalog_label(label))=lower($1)`, [value]);
    check(!existing.rows.length, 'Already available. Select it from the catalog.');
    const { rows } = await client.query(`INSERT INTO catalog_review(kind,catalog,source_name,requested_by,reason)
      VALUES ($1,$2,$3,$4,'Missing entry') RETURNING id`, [kind,c.table,value,req.user.id]);
    await recordPatientAction(req.user.id, 'RECORD_REQUEST', 'REQUEST_CATALOG_ENTRY', { requestId: rows[0].id }, client);
  }));
}

// Only suggest formatting variants. Preserve digits, doses, signs, laterality and word order.
function spelling(name) {
  return String(name || '').toLowerCase().replace(/(?<=\p{L})[- ]+(?=\p{L})/gu, '').trim();
}
function compatible(a,b) {
  return a && b && a.id !== b.id && b.active === true && a.category === b.category
    && spelling(a.name) && spelling(a.name) === spelling(b.name);
}

async function catalogItems(c, kind, actor) {
  const active = c.extra === 'appliance' ? '"isActive"' : c.domain || c.extra ? '"isValid"' : 'NULL';
  const category = c.extra === 'allergen' ? 'type::text' : c.extra === 'appliance' ? 'archable::text' : 'NULL';
  const { rows } = await db.query(`SELECT e.id, ${Object.hasOwn(institutions, kind) ? 'false' : 'e.archived'} AS archived, e."${c.name}" AS name, ${active} AS active, ${category} AS category,
    COALESCE(u.total,0)::int AS "recordCount", r.id AS "reviewId", r.state, r.target_name AS "targetName",
    r.target_id AS "targetId", r.reason, r.requested_by=$2 AS mine,
    EXISTS(SELECT FROM catalog_review x WHERE x.catalog=$1 AND x.target_id=e.id AND x.state IN ('pending','approved')) AS locked
    FROM "${c.table}" e
    LEFT JOIN (SELECT entry_id, sum(uses) total FROM catalog_usage WHERE catalog=$1 GROUP BY entry_id) u ON u.entry_id=e.id
    LEFT JOIN catalog_review r ON r.catalog=$1 AND r.source_id=e.id AND r.state IN ('pending','approved')
    ${c.domain ? 'WHERE e.domain=$3' : ''} ORDER BY lower(e."${c.name}"), e.id`, c.domain ? [c.table,actor,c.domain] : [c.table,actor]);
  if (!Object.hasOwn(institutions, kind)) return rows;
  const pending = await db.query(`SELECT id AS "reviewId", source_name AS name, state FROM catalog_review
    WHERE kind=$1 AND source_id IS NULL AND state='pending' ORDER BY id`, [kind]);
  return rows.concat(pending.rows.map(row => ({ ...row, id: 'request-' + row.reviewId, request: true })));
}

async function propose(client, c, kind, actor, body) {
  const { sourceId, targetId, reason } = body;
  check(['Spelling variation','Spacing or punctuation','Capitalization'].includes(reason), 'Select a reason.', 400);
  const category = c.extra === 'allergen' ? 'type::text' : c.extra === 'appliance' ? 'archable::text' : 'NULL';
  const { rows } = await client.query(`SELECT id, "${c.name}" AS name, ${category} AS category,
    ${c.extra === 'appliance' ? '"isActive"' : '"isValid"'} AS active FROM "${c.table}"
    WHERE NOT archived AND id=ANY($1::int[]) ${c.domain ? 'AND domain=$2' : ''} ORDER BY id FOR UPDATE`,
    c.domain ? [[sourceId,targetId],c.domain] : [[sourceId,targetId]]);
  const a = rows.find(row => row.id === sourceId);
  const b = rows.find(row => row.id === targetId);
  check(compatible(a,b), 'Choose a validated formatting variant in the same category.');
  const conflicts = await client.query(`SELECT id FROM catalog_review WHERE catalog=$1 AND state IN ('approved','pending')
    AND (source_id IN ($2,$3) OR target_id=$2)`, [c.table,sourceId,targetId]);
  check(!conflicts.rows.length, 'An entry is already mapped or under review.');
  const result = await client.query(`INSERT INTO catalog_review(kind,catalog,source_id,source_name,target_id,target_name,requested_by,reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [kind,c.table,a.id,a.name,b.id,b.name,actor,reason]);
  return result.rows[0].id;
}

async function decide(client, c, kind, actor, body) {
  const { reviewId, action, targetId } = body;
  const { rows: [r] } = await client.query('SELECT * FROM catalog_review WHERE id=$1 AND kind=$2 FOR UPDATE', [reviewId,kind]);
  check(r && r.state === (action === 'reverse' ? 'approved' : 'pending'), 'Review no longer available.');
  if (r.source_id) {
    check(['approve','reject','reverse'].includes(action), 'Invalid decision.', 400);
    check(action === 'reverse' || Number(r.requested_by) !== Number(actor), 'A different reviewer must decide.', 403);
    if (action === 'reverse') {
      await client.query(`UPDATE catalog_review SET state='reversed',reversed_by=$2,reversed_at=now() WHERE id=$1`, [reviewId,actor]);
      return reviewId;
    }
  } else {
    check(['create','associate','reject'].includes(action), 'Invalid decision.', 400);
    if (action === 'create') {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [c.table]);
      const result = await client.query(`INSERT INTO "${c.table}" (label)
        SELECT $1::text WHERE NOT EXISTS (SELECT FROM "${c.table}" WHERE lower(employee_catalog_label(label))=lower($1))
        RETURNING id,label`,[r.source_name]);
      check(result.rows.length, 'Entry already exists. Associate it instead.');
      r.target_id = result.rows[0].id;
      r.target_name = result.rows[0].label;
    }
    if (action === 'associate') {
      const result = await client.query(`SELECT id,label FROM "${c.table}" WHERE id=$1 FOR SHARE`,[targetId]);
      check(result.rows.length, 'Choose an existing entry.');
      r.target_id = result.rows[0].id;
      r.target_name = result.rows[0].label;
    }
  }
  await client.query(`UPDATE catalog_review SET state=$2,reviewed_by=$3,reviewed_at=now(),target_id=$4,target_name=$5 WHERE id=$1`,
    [reviewId,action === 'reject' ? 'rejected' : 'approved',actor,r.target_id,r.target_name]);
  return reviewId;
}

function staffRoutes(router, catalogs, canMaintain) {
  router.post('/service-catalogs/:kind/reviews', jwtProtect('medical'), transaction(async (client, req) => {
    const { kind } = req.params;
    const actor = Number(req.user.id);
    const body = req.body || {};
    const { action } = body;
    check(Object.hasOwn(catalogs,kind), 'Unknown catalog.', 400);
    const institutional = Object.hasOwn(institutions,kind);
    const permission = institutional ? (kind === 'programs' ? 'programs_allow_edit' : 'emr_allow_edit_catalogs')
      : action === 'propose' ? 'catalogs_allow_transfer' : 'catalogs_allow_status';
    check(await canMaintain(actor,permission), 'Review permission required.', 403);
    const valid = id => Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
    check(action === 'propose' ? !institutional && valid(body.sourceId) && valid(body.targetId)
      : valid(body.reviewId) && (action !== 'associate' || valid(body.targetId)), 'Invalid selection.', 400);
    const reviewId = await (action === 'propose' ? propose : decide)(client,catalogs[kind],kind,actor,body);
    await setSystemAuditLog({ client, eventType: 'DOCUMENT_MANAGEMENT', actorId: actor, actorType: 'Staff',
      action: 'CATALOG_REVIEW', details: JSON.stringify({ kind, reviewId, action }), changedBy: 'Medical' });
    return { reviewId };
  }));
}
module.exports = { institutions, patientRoutes, staffRoutes, catalogItems, compatible };
