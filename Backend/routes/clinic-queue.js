const express = require('express');
const pool = require('../config/db');
const { setSystemAuditLog } = require('../config/query');
const { jwtProtect } = require('../config/middleware/jwtProtect');
const { checkCredentialsStatus } = require('../config/middleware/activeCredential');
const permit = require('../services/authorization/permit');
const logger = require('../utils/logger');

const today = "(now() AT TIME ZONE 'Asia/Manila')::date";
const open = "state NOT IN ('Completed','Cancelled')";
const lanes = ['Medical', 'Dental'];
const actions = {
  Waiting: ['Called', 'Skipped', 'Cancelled'],
  Called: ['Called', 'Triage', 'Consultation', 'Skipped', 'Cancelled'],
  Skipped: ['Called', 'Cancelled'],
  Triage: ['Consultation', 'Cancelled'],
  Consultation: ['Dispensing', 'Completed', 'Cancelled'],
  Dispensing: ['Completed', 'Cancelled'],
};
const attendance = permit.permissions.appointment_allow_attendance;
const view = permit.permissions.appointment_allow_view_records;
const integer = n => Number.isInteger(n) && n > 0 && n <= 2147483647;
const ticket = row => row.lane[0] + '-' + String(row.number).padStart(3, '0');

function setting(name, fallback, max) {
  const n = Number(process.env['CLINIC_QUEUE_' + name]);
  return integer(n) && n <= max ? n : fallback;
}

class QueueError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireThat(ok, status = 400, message = 'Invalid queue request.') {
  if (!ok) throw new QueueError(status, message);
}
function handle(fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      if (err instanceof QueueError) return res.status(err.status).json({ error: err.message });
      if (err.code === '23505') return res.status(409).json({ error: 'Patient or appointment already has a ticket.' });
      logger.error('clinic_queue.failed');
      res.status(503).json({ error: 'Clinic queue unavailable. Refresh and try again.' });
    }
  };
}

async function access(userId) {
  const [read, write] = await Promise.all([view, attendance].map(key =>
    permit.getAuthorizedClinicLocations(userId, key)));
  return read.filter(location => write.includes(location));
}

async function transaction(actorId, operation, change) {
  const client = await pool.connect();
  let row;
  try {
    await client.query('BEGIN');
    row = await change(client);
    await setSystemAuditLog({
      client, eventType: 'APPOINTMENT_MANAGEMENT', actorId, actorType: 'Staff',
      targetId: row.patient, action: 'CLINIC_QUEUE_' + operation, changedBy: 'Medical',
      details: JSON.stringify({ ticketId: row.id, clinic: row.clinic, lane: row.lane,
        slot: row.slot, state: row.state, version: row.version, priority: row.priority,
        ...(row.appointmentCompleted ? { previousAppointmentStatus: 'InProgress', appointmentStatus: 'Completed' } : {}) }),
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
  // Invalidation only. All clients must re-read through the authenticated endpoint.
  try {
    const io = require('../config/sockets').getIO();
    io.to('user:' + row.patient).to('branch:' + row.clinic + ':appointments').emit('clinic-queue:changed', {});
  } catch { logger.warn('clinic_queue.refresh_delayed'); }
  if (row.appointmentCompleted) {
    try {
      const { notifyUser } = require('../config/sockets/socket-emitter');
      await notifyUser(row.patient, 'appointment:responded', { slotId: row.slot, status: 'Completed' },
        { title: 'Visit completed', message: 'Your clinic visit was completed.' });
    } catch { logger.warn('clinic_queue.appointment_notification_failed'); }
  }
  return { ticket: ticket(row), state: row.state };
}

async function mine(userId, minutes) {
  const { rows: [row] } = await pool.query(`
    SELECT clinic, lane, number, state,
      (SELECT count(*)::int FROM clinic_queue w
       WHERE (w.clinic,w.lane,w.day)=(q.clinic,q.lane,q.day) AND w.state='Waiting'
       AND (w.priority > q.priority OR (w.priority=q.priority AND w.number < q.number))) AS ahead
    FROM clinic_queue q WHERE patient=$1 AND day=${today} AND ${open}`, [userId]);
  if (!row) return null;
  const ahead = row.state === 'Waiting' ? row.ahead : null;
  return { ticket: ticket(row), clinic: row.clinic, lane: row.lane, state: row.state,
    ahead, estimate: ahead === null ? null : ahead * minutes };
}

async function board({ clinic, lane, day }) {
  requireThat(day === undefined || (typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day)
    && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day));
  const { rows } = await pool.query(`
    SELECT id,number,lane,state,priority,version,entered,called,updated,slot IS NOT NULL AS booked,
      day=${today} AS current, ROUND(EXTRACT(EPOCH FROM (called-entered))/60)::int AS wait
    FROM clinic_queue WHERE clinic=$1 AND lane=$2 AND day=COALESCE($3::date,${today})
    ORDER BY priority DESC, number`, [clinic, lane, day || null]);
  return rows.map(row => ({ ...row, ticket: ticket(row), actions: row.current ? actions[row.state] || [] : [] }));
}

async function authorizePatient(actor, patient) {
  for (const key of [view, attendance]) {
    requireThat(await permit.isMedicalPermittedPatientBased(actor, key, patient), 403, 'Patient access denied.');
  }
}

async function issue(actor, { identifier, clinic, lane, priority = false, slot = null }) {
  requireThat(typeof priority === 'boolean' && (slot === null ? integer(identifier)
    : integer(slot) && (identifier == null || integer(identifier))));
  let patient;
  if (slot !== null) {
    // A booking has a unique owner even when the student/employee ID is shared.
    const { rows: [owner] } = await pool.query(`SELECT ps."patientId" AS id, u.identifier FROM "patientSlot" ps
      LEFT JOIN "UsersPersonal" u ON u.id=ps."patientId"
      JOIN "ScheduleDateEntity" d ON d.id=ps."slotEntityId"
      JOIN "slotScheduler" s ON s.id=d."slotId"
      WHERE ps.id=$1 AND s.location=$2`, [slot, clinic]);
    requireThat(owner && owner.identifier === (identifier ?? null), 409,
      'Booking details changed. Reopen the appointment and verify the patient and clinic.');
    patient = owner.id;
  } else {
    const { rows } = await pool.query(`SELECT p.id FROM "Patients" p JOIN "UsersPersonal" u ON u.id=p.id
      JOIN "UserCredentials" c ON c.id=p.id WHERE u.identifier=$1 AND c.credentials_status='Active' LIMIT 2`, [identifier]);
    requireThat(rows.length === 1, 404, 'No unique active patient found. Verify the ID in Patient Lookup.');
    patient = rows[0].id;
  }
  await authorizePatient(actor, patient);
  return transaction(actor, 'ISSUE', async client => {
    if (slot !== null) {
      const linked = await client.query(`SELECT c.credentials_status AS status FROM "patientSlot" ps
        JOIN "UserCredentials" c ON c.id=ps."patientId"
        JOIN "ScheduleDateEntity" d ON d.id=ps."slotEntityId"
        JOIN "slotScheduler" s ON s.id=d."slotId"
        WHERE ps.id=$1 AND ps."patientId"=$2 AND ps.status='InProgress' AND ps.arrived_at IS NOT NULL
          AND d."scheduledDate"=${today} AND s.location=$3 FOR UPDATE OF ps FOR SHARE OF c`, [slot, patient, clinic]);
      requireThat(linked.rows.length, 409, 'Record attendance first and check today’s clinic and booking ID.');
      requireThat(linked.rows[0].status === 'Active', 409,
        'This booking requires an active patient account. Check the account before issuing a ticket.');
    }
    const { rows: [counter] } = await client.query(`INSERT INTO clinic_queue_counter AS c (clinic,lane,day,number)
      VALUES ($1,$2,${today},1) ON CONFLICT (clinic,lane,day)
      DO UPDATE SET number=c.number+1 RETURNING number`, [clinic, lane]);
    requireThat(counter.number <= setting('DAILY_LIMIT', 500, 5000), 409, 'Daily queue limit reached.');
    const result = await client.query(`INSERT INTO clinic_queue (clinic,lane,number,patient,slot,priority)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [clinic, lane, counter.number, patient, slot, priority]);
    return result.rows[0];
  });
}

async function transition(actor, { id, version, clinic, lane, state }) {
  requireThat(integer(id) && integer(version) && typeof state === 'string');
  const { rows: [row] } = await pool.query(`SELECT patient,state,slot FROM clinic_queue
    WHERE id=$1 AND version=$2 AND clinic=$3 AND lane=$4 AND day=${today}`, [id, version, clinic, lane]);
  const conflict = 'Ticket changed. Refresh the board before trying again.';
  requireThat(row && actions[row.state]?.includes(state), 409, conflict);
  await authorizePatient(actor, row.patient);
  return transaction(actor, 'UPDATE', async client => {
    const completesAppointment = state === 'Completed' && row.slot != null;
    if (completesAppointment) {
      // Appointment changes also lock the booking before the ticket via the closure trigger.
      const booking = await client.query(`SELECT id FROM "patientSlot"
        WHERE id=$1 AND "patientId"=$2 AND status='InProgress' AND arrived_at IS NOT NULL
        FOR UPDATE`, [row.slot, row.patient]);
      requireThat(booking.rows.length, 409, 'The linked appointment is no longer checked in. Refresh the board.');
    }
    const result = await client.query(`UPDATE clinic_queue SET state=$3, version=version+1, updated=now(),
        called=CASE WHEN $3='Called' THEN COALESCE(called,now()) ELSE called END
        WHERE id=$1 AND version=$2 AND day=${today} RETURNING *`, [id, version, state]);
    requireThat(result.rows.length, 409, conflict);
    if (completesAppointment) {
      await client.query(`UPDATE "patientSlot" SET status='Completed', "approvedBy"=$2, updated_at=now()
        WHERE id=$1`, [row.slot, actor]);
    }
    return { ...result.rows[0], appointmentCompleted: completesAppointment };
  });
}

module.exports = role => {
  const router = express.Router();
  router.use(jwtProtect(role), (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  const refreshMs = Math.max(5, setting('REFRESH_SECONDS', 20, 300)) * 1000;
  const enabled = process.env.CLINIC_QUEUE_ENABLED !== 'false';
  if (role === 'patient') {
    router.get('/mine', checkCredentialsStatus, handle(async req => ({
      enabled, refreshMs, visit: enabled ? await mine(req.user.id, setting('MINUTES_PER_TICKET', 10, 120)) : null,
    })));
  } else {
    router.get('/config', handle(async req => ({
      clinics: enabled ? await access(req.user.id) : [], lanes, refreshMs, enabled,
    })));
    const scoped = fn => handle(async req => {
      const input = req.method === 'GET' ? req.query : req.body;
      requireThat(enabled && input && lanes.includes(input.lane));
      requireThat((await access(req.user.id)).includes(input.clinic), 403, 'Clinic access denied.');
      return fn(req.user.id, input);
    });
    router.get('/', scoped((_, input) => board(input)));
    router.post('/issue', scoped(issue));
    router.post('/transition', scoped(transition));
  }
  return router;
};
