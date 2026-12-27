const pool = require('../../config/db');
const { statfs } = require('node:fs/promises');

const rules = {
  followups: { title: 'Clinic follow-up', label: 'Days before due date', initial: 1, max: 30, module: 'appointments' },
  reminders: { title: 'Appointment reminder', label: 'Days before appointment', initial: 1, max: 14, module: 'appointments' },
  overdue: { title: 'Pending appointment requests', label: 'Hours waiting', initial: 24, max: 720, module: 'appointments' },
  lowStock: { title: 'Low stock', label: 'Units remaining or fewer', initial: 10, max: 10000, module: 'inventory' },
  expiry: { title: 'Medicine expiry', label: 'Days until expiry or fewer', initial: 30, max: 365, module: 'inventory' },
  diskAlert: { title: 'Media storage warning', label: 'Percent used', initial: 80, max: 100, module: 'general' },
  failures: { title: 'Scheduled task failure', label: 'Failed runs in the last hour', initial: 1, max: 100, module: 'general' },
};

function thresholdFor(job, value) {
  if (job === 'urgent-chat') {
    const minutes = value ?? 30;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new RangeError('Invalid urgent chat threshold');
    return minutes;
  }
  if (!Object.hasOwn(rules, job)) return null;
  const rule = rules[job];
  const n = value ?? rule.initial;
  if (!Number.isInteger(n) || n < 1 || n > rule.max) throw new RangeError('Invalid alert threshold');
  return n;
}

const today = "(now() AT TIME ZONE 'Asia/Manila')::date";
const stock = `FROM "MedicineBatch" b LEFT JOIN "MedicineEntity" e
  ON e."batchId"=b.id AND e."transactionId" IS NULL`;
const conditions = {
  overdue: `SELECT s.location FROM "patientSlot" p
    JOIN "ScheduleDateEntity" d ON d.id=p."slotEntityId"
    JOIN "slotScheduler" s ON s.id=d."slotId"
    WHERE p.status='Pending' AND d."scheduledDate">=${today}
      AND p.created_at <= now()-make_interval(hours => $1)`,
  lowStock: `SELECT b.location ${stock} WHERE b."expiryDate" IS NULL OR b."expiryDate">${today}
    GROUP BY b.location,b."medicalItemId" HAVING count(e.id)<=$1::int`,
  expiry: `SELECT DISTINCT b.location,b.id ${stock}
    WHERE e.id IS NOT NULL AND b."expiryDate"<=${today}+$1::int`,
  failures: `SELECT NULL::text AS location FROM schedule_run
    WHERE status='Failed' AND finished>now()-interval '1 hour' AND job<>'failures'
    HAVING count(*) >= $1::int`,
  diskAlert: 'SELECT NULL::text AS location WHERE $6::numeric >= $1::int',
};

const admins = `SELECT DISTINCT m.id, m.designation FROM "MedicalPersonnel" m
  JOIN "rolesMap" r ON r."personnelId"=m.id JOIN "rolesTable" t ON t.id=r."rolesId"
  WHERE m.is_active AND t.label='IS_ADMIN' AND m.designation IS NOT NULL`;

async function evaluate(job, value, preview = false) {
  const threshold = thresholdFor(job, value);
  if (!threshold) throw new RangeError('Unknown automation');
  const { title, module } = rules[job];
  const args = [threshold, job, title, module, preview];
  if (job === 'diskAlert') {
    const disk = await statfs(process.env.MEDIA_PATH);
    args.push(Math.floor(100 * (1 - disk.bavail / disk.blocks)));
  }
  // One patient reminder per slot/date. Staff receive a daily summary per rule.
  if (job === 'followups' && process.env.ENGAGEMENT_ENABLED === 'false') return { matches: 0, sent: 0 };
  const targets = job === 'followups' ? `
    SELECT t.patient AS uid, 'patient' AS portal, NULL::"UserDesignation" AS branch,
      t.id::text || ':' || t.due AS ref,
      'You have a clinic follow-up. Open Appointments to review it.' AS body
    FROM engagement_task t WHERE t.state='Open' AND t.response IS NULL
      AND t.due BETWEEN ${today} AND ${today}+$1::int` : job === 'reminders' ? `
    SELECT p."patientId" AS uid, 'patient' AS portal, NULL::"UserDesignation" AS branch,
      p.id::text || ':' || d."scheduledDate" AS ref,
      'Your appointment is scheduled for ' || to_char(d."scheduledDate",'Mon DD, YYYY') || '. Open Appointments for details.' AS body
    FROM "patientSlot" p JOIN "ScheduleDateEntity" d ON d.id=p."slotEntityId"
    WHERE p.status='Scheduled' AND p.arrived_at IS NULL AND d."scheduledDate"=${today}+$1::int` : `
    SELECT a.id AS uid, 'staff' AS portal, a.designation AS branch, ${today}::text AS ref,
      $3::text || ' (' || $1::int || ' - ${rules[job].label}). Review ' ||
      CASE WHEN $2 IN ('lowStock','expiry') THEN 'Inventory.' WHEN $2='overdue' THEN 'Appointments.' ELSE 'Service Management schedules.' END AS body
    FROM (${admins}) a WHERE EXISTS (
      SELECT 1 FROM (${conditions[job]}) c WHERE ${['diskAlert', 'failures'].includes(job) ? 'true' : 'false'} OR a.designation='Both'
        OR (a.designation='Manila' AND c.location IN ('Casal','Arlegui'))
        OR (a.designation='QuezonCity' AND c.location='QuezonCity'))`;
  const sql = `WITH targets AS (${targets}), eligible AS (
    SELECT t.*, 'automation:' || $2::text || ':' || ref AS key FROM targets t
    JOIN "UserCredentials" u ON u.id=t.uid AND u.credentials_status='Active'
    LEFT JOIN "UsersPreferences" p ON p.id=t.uid
    WHERE coalesce(p.notification->'moduleChannels'->($4::text)->>'web',
      p.notification->'channels'->>'web','true') <> 'false'
  ), fresh AS (
    SELECT * FROM eligible e WHERE NOT EXISTS (
      SELECT FROM "NotificationHistory" h WHERE h."userId"=e.uid AND h.portal=e.portal AND h."notificationId"=e.key)
  ), sent AS (
    INSERT INTO "NotificationHistory" ("userId",portal,branch,"notificationId","eventType",title,message)
    SELECT uid,portal,branch,key,'automation:' || $2::text,$3,body FROM fresh WHERE NOT $5::boolean
    ON CONFLICT DO NOTHING RETURNING id
  ) SELECT (SELECT count(*)::int FROM fresh) AS matches, count(*)::int AS sent FROM sent`;
  const { rows } = await pool.query(sql, args);
  return rows[0];
}

module.exports = { rules, thresholdFor, evaluate, admins };
