const express = require('express');
const pool = require('../config/db');
const { jwtProtect } = require('../config/middleware/jwtProtect');
const { checkCredentialsStatus } = require('../config/middleware/activeCredential');
const permit = require('../services/authorization/permit');
const { withPatientAudit } = require('../services/patient-audit');
const { withStaffAudit, recordStaffAction } = require('../services/staff-audit');
const logger = require('../utils/logger');

const today = "(now() AT TIME ZONE 'Asia/Manila')::date";
const rights = [permit.permissions.appointment_allow_view_records, permit.permissions.appointment_allow_attendance];
const kinds = ['Follow-up', 'Medical recall', 'Dental recall', 'Missed visit'];
const responses = ['Acknowledged', 'Contact requested', 'Declined'];
const topics = ['Overall', 'Waiting time', 'Communication', 'Facilities'];
const auditType = 'APPOINTMENT_MANAGEMENT';
const integer = n => Number.isInteger(n) && n > 0 && n <= 2147483647;
function setting(key, fallback, max) {
  const n = Number(process.env['ENGAGEMENT_' + key]);
  return integer(n) && n <= max ? n : fallback;
}
const windowDays = () => setting('REVIEW_DAYS', 30, 365);
const enabled = () => process.env.ENGAGEMENT_ENABLED !== 'false';

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function check(value, status = 400, message = 'Invalid engagement request.') {
  if (!value) throw new RequestError(status, message);
}
const conflict = 'This task changed or is no longer available. Refresh and try again.';

async function locations(actor) {
  const [read, write] = await Promise.all(rights.map(key => permit.getAuthorizedClinicLocations(actor, key)));
  return read.filter(clinic => write.includes(clinic));
}
async function authorize(actor, patient) {
  for (const key of rights) {
    check(await permit.isMedicalPermittedPatientBased(actor, key, patient), 403, 'Patient access denied.');
  }
}
function route(handler, scoped = false) {
  return async (req, res) => {
    try {
      const input = (req.method === 'GET' ? req.query : req.body) || {};
      if (scoped) check((await locations(req.user.id)).includes(input.clinic), 403, 'Clinic access denied.');
      res.json(await handler(req.user.id, input));
    } catch (err) {
      if (err instanceof RequestError) return res.status(err.status).json({ error: err.message });
      if (err.code === '23505') return res.status(409).json({ error: 'Already recorded. Refresh to see the latest state.' });
      logger.error('engagement.failed');
      res.status(503).json({ error: 'Patient engagement unavailable. Try again later.' });
    }
  };
}

const missedFrom = `FROM "patientSlot" p
  JOIN "ScheduleDateEntity" d ON d.id=p."slotEntityId"
  JOIN "slotScheduler" s ON s.id=d."slotId"
  WHERE s.location=$1 AND d."scheduledDate" BETWEEN ${today}-$2::int AND ${today}-1
  AND p.arrived_at IS NULL AND p.status IN ('NoShow','Scheduled')
  AND NOT EXISTS (SELECT FROM engagement_task t WHERE t.slot=p.id)`;

async function work(actor, { clinic, filter = 'Open', page = '0' }) {
  const filters = {
    Open: "state='Open'", Mine: "state='Open' AND owner=$2",
    Overdue: `state='Open' AND due<${today}`, Closed: "state<>'Open'",
    Requests: "state='Open' AND response='Contact requested' AND contacted_at IS NULL", Missed: null,
  };
  check(typeof filter === 'string' && Object.hasOwn(filters, filter) && typeof page === 'string' && /^\d{1,5}$/.test(page));
  const size = setting('PAGE_SIZE', 20, 100);
  const offset = Number(page) * size;
  const list = filter === 'Missed'
    ? pool.query(`SELECT p.id AS slot, d."scheduledDate"::text AS due,p.status AS state ${missedFrom}
        ORDER BY d."scheduledDate" DESC,p.id DESC LIMIT $3 OFFSET $4`, [clinic, windowDays(), size+1, offset])
    : pool.query(`SELECT id,kind,due::text AS due,state,response,contacted_at,version,owner=$2 AS mine,
        owner IS NULL AS available, due<${today} AND state='Open' AS overdue
        FROM engagement_task WHERE clinic=$1 AND ${filters[filter]}
        ORDER BY ${filter === 'Closed' ? 'updated DESC' : 'due'},id LIMIT $3 OFFSET $4`, [clinic,actor,size+1,offset]);
  const [result, summary, feedback] = await Promise.all([list, pool.query(`
    SELECT count(*) FILTER (WHERE state='Open')::int AS open,
      count(*) FILTER (WHERE state='Open' AND due<${today})::int AS overdue,
      count(*) FILTER (WHERE state='Open' AND response='Contact requested' AND contacted_at IS NULL)::int AS requests,
      count(*) FILTER (WHERE state='Completed')::int AS completed,
      count(*) FILTER (WHERE state IN ('Completed','Declined'))::int AS resolved
    FROM engagement_task WHERE clinic=$1`, [clinic]), pool.query(`
    SELECT topic,count(*)::int AS count,round(avg(rating),1)::float AS score
    FROM engagement_feedback WHERE clinic=$1 AND created>=now()-make_interval(days=>$2)
    GROUP BY topic ORDER BY topic`, [clinic,windowDays()])]);
  return { rows: result.rows.slice(0,size), more: result.rows.length > size,
    stats: summary.rows[0], feedback: feedback.rows };
}

async function identify({ identifier, slot, id, clinic }) {
  check([identifier, slot, id].filter(n => n != null).length === 1);
  let result;
  if (slot != null) {
    check(integer(slot));
    result = await pool.query(`SELECT p."patientId" AS id ${missedFrom} AND p.id=$3`, [clinic, windowDays(), slot]);
  } else if (id != null) {
    check(integer(id));
    result = await pool.query('SELECT patient AS id FROM engagement_task WHERE clinic=$1 AND id=$2', [clinic,id]);
  } else {
    check(integer(identifier));
    result = await pool.query(`SELECT u.id FROM "UsersPersonal" u JOIN "Patients" p ON p.id=u.id
      JOIN "UserCredentials" c ON c.id=u.id WHERE u.identifier=$1 AND c.credentials_status='Active' LIMIT 2`, [identifier]);
  }
  check(result.rows.length === 1 && result.rows[0].id, 404, 'Patient or visit unavailable. Check the identifier and clinic.');
  return result.rows[0].id;
}

async function inspect(actor, input) {
  const patient = await identify(input);
  await authorize(actor, patient);
  const { rows: [profile] } = await pool.query(`SELECT concat_ws(' ',first_name,last_name) AS name,identifier
    FROM "UsersPersonal" WHERE id=$1`, [patient]);
  const timeline = input.id ? (await pool.query(`
    SELECT action,due::text AS due,created FROM engagement_event WHERE task=$1
    UNION ALL SELECT 'Reminder posted',NULL,created_at FROM "NotificationHistory"
      WHERE "userId"=$2 AND portal='patient' AND "eventType"='automation:followups'
      AND "notificationId" LIKE 'automation:followups:' || $1::int || ':%'
    ORDER BY created DESC LIMIT 50`, [input.id,patient])).rows : [];
  let consultations = [];
  if (!input.slot && await permit.isMedicalPermittedPatientBased(actor, permit.permissions.consultation_allow_view, patient)) {
    consultations = (await pool.query(`SELECT id,type,("createdAt" AT TIME ZONE 'Asia/Manila')::date::text AS day
      FROM "Consultation" WHERE "patientId"=$1 AND status IN ('Completed','Monitored','Referred')
      AND ($2::int IS NULL OR id=(SELECT consultation FROM engagement_task WHERE id=$2 AND patient=$1))
      ORDER BY "createdAt" DESC,id DESC LIMIT 10`, [patient,input.id ?? null])).rows;
  }
  await recordStaffAction(actor, 'PATIENT_RECORD_ACCESS', 'VIEW_ENGAGEMENT',
    { taskId: input.id || null, slot: input.slot || null, consultations: consultations.length }, undefined, patient);
  return { profile, patient, timeline, consultations };
}

async function event(client, row, action) {
  check(row, 409, conflict);
  await client.query('INSERT INTO engagement_event(task,action,due) VALUES ($1,$2,$3)', [row.id,action,row.due]);
  return { result: { id: row.id, version: row.version }, details: { taskId: row.id, version: row.version, action } };
}

async function create(actor, input) {
  const { kind, due, clinic, slot = null, consultation = null } = input;
  check(input.id == null && kinds.includes(kind) && (kind === 'Missed visit') === (slot !== null));
  check(typeof due === 'string' && /^\d{4}-\d\d-\d\d$/.test(due) && Number.isFinite(Date.parse(due))
    && new Date(due).toISOString().slice(0,10) === due && !due.startsWith('0000'));
  const patient = await identify(input);
  check(patient === input.patient, 409, 'Verify the patient again.');
  await authorize(actor, patient);
  if (consultation !== null) {
    check(kind === 'Follow-up' && integer(consultation));
    check(await permit.isMedicalPermittedPatientBased(actor, permit.permissions.consultation_allow_view, patient), 403, 'Consultation access denied.');
  }
  return withStaffAudit(actor, auditType, 'CREATE_ENGAGEMENT', async client => {
    if (consultation !== null) {
      const linked = await client.query(`SELECT id FROM "Consultation" WHERE id=$1 AND "patientId"=$2
        AND status IN ('Completed','Monitored','Referred') FOR SHARE`, [consultation,patient]);
      check(linked.rows.length,409,'Consultation unavailable.');
    }
    if (slot !== null) {
      const visit = await client.query(`SELECT p.id ${missedFrom} AND p.id=$3 AND p."patientId"=$4 FOR UPDATE OF p`,
        [clinic,windowDays(),slot,patient]);
      check(visit.rows.length,409,conflict);
    }
    const { rows: [row] } = await client.query(`INSERT INTO engagement_task(patient,clinic,kind,due,slot,consultation,owner)
      SELECT id,$2,$3,$4::date,$5,$6,$7 FROM "UserCredentials" WHERE id=$1 AND credentials_status='Active'
        AND $4::date BETWEEN ${today} AND ${today}+$8::int RETURNING id,due::text,version`,
      [patient,clinic,kind,due,slot,consultation,actor,setting('MAX_DAYS',365,1825)]);
    check(row,400,'Check the active patient and allowed due date.');
    return event(client,row,'Created and assigned');
  }, patient);
}

async function update(actor, { clinic, id, version, action }) {
  const changes = {
    Claim: 'owner=$3', Release: 'owner=NULL', Complete: "state='Completed'", Cancel: "state='Cancelled'",
    'Contact attempted': 'contacted_at=NULL', 'Contact made': 'contacted_at=now()',
  };
  check(integer(id) && integer(version) && typeof action === 'string' && Object.hasOwn(changes, action));
  const patient = await identify({ clinic, id });
  await authorize(actor, patient);
  const admin = await permit.isMedicalAdmin(actor);
  return withStaffAudit(actor, auditType, 'UPDATE_ENGAGEMENT', async client => {
    const contactGuard = action.startsWith('Contact ')
      ? "AND response='Contact requested' AND contacted_at IS NULL" : '';
    const { rows: [row] } = await client.query(`UPDATE engagement_task SET ${changes[action]},updated=now(),version=version+1
      WHERE id=$1 AND version=$2 AND state='Open' ${contactGuard} AND ${action === 'Claim'
        ? '(owner IS NULL OR ($4 AND owner<>$3))' : '(owner=$3 OR $4) AND owner IS NOT NULL'}
      RETURNING id,due::text,version`, [id,version,actor,admin]);
    return event(client,row,action);
  },patient);
}

const visits = `SELECT 'slot' AS source,p.id,s.location::text AS clinic,d."scheduledDate" AS day
    FROM "patientSlot" p JOIN "ScheduleDateEntity" d ON d.id=p."slotEntityId"
    JOIN "slotScheduler" s ON s.id=d."slotId" WHERE p."patientId"=$1 AND p.status='Completed'
    AND NOT EXISTS (SELECT FROM engagement_feedback f WHERE f.slot=p.id)
  UNION ALL SELECT 'ticket',q.id,q.clinic,q.day FROM clinic_queue q
    WHERE q.patient=$1 AND q.state='Completed' AND q.slot IS NULL
    AND NOT EXISTS (SELECT FROM engagement_feedback f WHERE f.ticket=q.id)`;
const eligible = `FROM (${visits}) v WHERE day BETWEEN ${today}-$2::int AND ${today}`;

async function mine(patient) {
  const tasks = await pool.query(`SELECT id,clinic,kind,due::text AS due,version,response,contacted_at FROM engagement_task
    WHERE patient=$1 AND state='Open' ORDER BY due,id`, [patient]);
  const recent = await pool.query(`SELECT source,id,clinic,day::text AS day ${eligible} ORDER BY v.day DESC,id DESC LIMIT 5`,
    [patient,windowDays()]);
  return { tasks: tasks.rows, visits: recent.rows, topics, responses };
}

async function respond(patient, { id, version, response }) {
  check(integer(id) && integer(version) && responses.includes(response));
  return withPatientAudit(patient,auditType,'RESPOND_ENGAGEMENT',async client => {
    const { rows: [row] } = await client.query(`UPDATE engagement_task SET response=$3,contacted_at=NULL,
      state=CASE WHEN $3='Declined' THEN 'Declined' ELSE state END,updated=now(),version=version+1
      WHERE patient=$1 AND id=$2 AND version=$4 AND state='Open'
        AND (response IS DISTINCT FROM $3 OR contacted_at IS NOT NULL)
      RETURNING id,due::text,version`, [patient,id,response,version]);
    return event(client,row,response);
  });
}

async function rate(patient, { source, id, rating, topic }) {
  check(['ticket','slot'].includes(source) && integer(id) && integer(rating) && rating<=5 && topics.includes(topic));
  return withPatientAudit(patient,auditType,'SUBMIT_VISIT_RATING',async client => {
    const { rows: [row] } = await client.query(`INSERT INTO engagement_feedback(patient,clinic,${source},rating,topic)
      SELECT $1,clinic,id,$5,$6 ${eligible} AND source=$3 AND id=$4 RETURNING id`,
      [patient,windowDays(),source,id,rating,topic]);
    check(row,409,'Visit unavailable or already rated.');
    return { result: { saved:true }, details: { feedbackId: row.id } };
  });
}

module.exports = role => {
  const router = express.Router();
  router.use(jwtProtect(role), (_req,res,next) => {
    res.set('Cache-Control','private, no-store');
    if (!enabled()) return res.status(404).json({ error: 'Patient engagement disabled.' });
    next();
  });
  if (role === 'patient') {
    router.use(checkCredentialsStatus);
    router.get('/mine',route(mine));
    router.post('/respond',route(respond));
    router.post('/feedback',route(rate));
  } else {
    router.get('/config',route(async actor => {
      const days = setting('MAX_DAYS',365,1825);
      const { rows: [dates] } = await pool.query(`SELECT ${today}::text AS today,(${today}+$1::int)::text AS latest`,[days]);
      return { clinics: await locations(actor), admin: await permit.isMedicalAdmin(actor), kinds, ...dates, reviewDays: windowDays() };
    }));
    router.get('/',route(work,true));
    router.post('/inspect',route(inspect,true));
    router.post('/tasks',route(create,true));
    router.post('/update',route(update,true));
  }
  return router;
};
