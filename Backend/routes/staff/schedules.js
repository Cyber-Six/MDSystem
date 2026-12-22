const { recordStaffAction } = require('../../services/staff-audit');
const { rules, thresholdFor, evaluate } = require('../../services/scheduler/automations');
const router = require('express').Router();
const pool = require('../../config/db');
const { jwtProtect } = require('../../config/middleware/jwtProtect');
const { isMedicalAdmin, isMedicalPermitted, permissions } = require('../../services/authorization/permit');
const { catalog, nextRun } = require('../../services/scheduler/catalog');
const { policy, timingIssue } = require('../../services/scheduler/policy');
const { randomUUID } = require('node:crypto');
const { operations, parseManilaDate } = require('../../services/scheduler/account-operations');

router.use(jwtProtect('medical'), async (req, res, next) => {
  try {
    req.scheduleAdmin = await isMedicalAdmin(req.user.id);
    if (req.scheduleAdmin) return next();
    if (req.path === '/accounts' || req.path.startsWith('/accounts/')) return res.sendStatus(403);
    const action = req.method === 'GET' || req.path.endsWith('/preview') ? 'view'
      : req.path.endsWith('/run') ? 'run' : req.method === 'DELETE' ? 'delete' : 'edit';
    const grant = await isMedicalPermitted(req.user.id, permissions['schedules_allow_' + action]);
    if (grant.permitted && grant.branch === 'Both') return next();
    return res.sendStatus(403);
  } catch (err) { next(err); }
});
router.use('/accounts', require('./account-schedules'));

router.get('/', async (req, res, next) => {
  try {
    const { job, trigger, status, from, to, before, limit = '100' } = req.query;
    const validDate = value => {
      if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(value);
      return Number.isFinite(+date) && date.toISOString().startsWith(value);
    };
    if (!['10', '25', '50', '100'].includes(limit) ||
        (status !== undefined && !['Running', 'Succeeded', 'Failed'].includes(status)) ||
        (from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to)) ||
        (from && to && from > to) ||
        (before !== undefined && (typeof before !== 'string' || !/^[1-9]\d{0,18}$/.test(before) ||
          BigInt(before) > 9223372036854775807n))) return res.sendStatus(400);
    if (job !== undefined && typeof job !== 'string') return res.sendStatus(400);
    if (trigger !== undefined && !['manual', 'timer', 'event', 'recurring', 'once'].includes(trigger)) return res.sendStatus(400);
    const schedules = await pool.query(`SELECT s.job,s.pattern,s.enabled,s.next_run,s.requested_by,s.parent,
      s.triggered,s.version,s.threshold,s.after_failure,s.stock_event,s.account_operation,s.run_at,s.source_job,s.ends_at,s.operation_config IS NOT NULL AS configured,
      CASE WHEN s.account_operation='semester-inactivation' THEN s.operation_config END AS scope,
      s.operation_config->'inactiveMonths' AS inactive_months, s.operation_config->'noLoginMonths' AS no_login_months,
      CASE WHEN s.account_operation='account-deletion' THEN
        COALESCE(jsonb_array_length(s.operation_config->'ids'),(s.operation_config->>'count')::int)
      END AS selected_count, r.status,r.detail,r.started
      FROM service_schedule s LEFT JOIN LATERAL (
        SELECT latest.* FROM (
          SELECT s.job AS key UNION ALL SELECT job FROM service_schedule WHERE source_job=s.job
        ) jobs CROSS JOIN LATERAL (
          SELECT * FROM schedule_run WHERE job=jobs.key ORDER BY id DESC LIMIT 1
        ) latest ORDER BY latest.id DESC LIMIT 1
      ) r ON true WHERE NOT s.deleted
      AND (s.source_job IS NULL OR s.ends_at>now() OR (s.ends_at IS NULL AND r.status IS NULL))
      AND ($1::boolean OR s.account_operation IS NULL)
      ORDER BY s.run_at NULLS FIRST,s.job`, [req.scheduleAdmin]);
    const runs = await pool.query(`SELECT r.*,s.account_operation,s.source_job FROM schedule_run r
      LEFT JOIN service_schedule s ON s.job=r.job
      WHERE ($1::text IS NULL OR r.job=$1 OR s.account_operation=$1 OR s.source_job=$1)
      AND ($3::boolean OR s.account_operation IS NULL)
      AND ($2::text IS NULL OR
        ($2='manual' AND source='Manual') OR
        ($2='timer' AND source='Timer') OR
        ($2='recurring' AND source='Timer' AND s.source_job IS NULL AND r.job<>'maintenance') OR
        ($2='once' AND (source='Manual' OR (source='Timer' AND (s.source_job IS NOT NULL OR r.job='maintenance')))) OR
        ($2='event' AND (source='Stock change' OR source LIKE 'After %')))
      AND ($4::text IS NULL OR r.status=$4)
      AND ($5::date IS NULL OR r.started >= ($5::date::timestamp AT TIME ZONE 'Asia/Manila'))
      AND ($6::date IS NULL OR r.started < (($6::date + 1)::timestamp AT TIME ZONE 'Asia/Manila'))
      AND ($7::bigint IS NULL OR r.id < $7)
      ORDER BY r.id DESC LIMIT $8`, [job || null, trigger ?? null, req.scheduleAdmin,
      status ?? null, from ?? null, to ?? null, before ?? null, Number(limit) + 1]);
    const health = await pool.query('SELECT seen FROM scheduler_health');
    const accountOperations = req.scheduleAdmin ? operations : {};
    const actions = { ...catalog, maintenance: 'Downtime Maintenance' };
    const classifications = Object.fromEntries(Object.keys({ ...actions, ...accountOperations }).map(key => [key, policy[key]]));
    const rows = schedules.rows.map(row => {
      const key = row.account_operation || row.source_job || row.job;
      const recurring = !row.source_job && key !== 'maintenance';
      const blocked = (row.pattern || row.run_at || row.enabled)
        ? timingIssue(key, recurring, row.selected_count != null) : null;
      return { ...row, blocked };
    });
    res.json({ catalog: actions, classifications, rules, accountOperations, schedules: rows,
      runs: runs.rows.slice(0, Number(limit)), hasMore: runs.rows.length > Number(limit), seen: health.rows[0]?.seen });
  } catch (err) { next(err); }
});

router.post('/:job/preview', async (req, res, next) => {
  const { job } = req.params;
  if (!Object.hasOwn(rules, job)) return res.sendStatus(400);
  let threshold;
  try { threshold = thresholdFor(job, req.body?.threshold); }
  catch { return res.sendStatus(400); }
  try { res.json(await evaluate(job, threshold, true)); }
  catch (err) { next(err); }
});

router.delete('/:job', change);

async function change(req, res, next) {
  const { job } = req.params;
  const { pattern, enabled, version, runAt, endsAt, immediate } = req.body || {};
  const action = req.method === 'DELETE' ? 'delete' : req.method === 'PUT' ? 'edit' : req.path.endsWith('/run') ? 'run' : 'toggle';
  const maintenance = job === 'maintenance' || job.startsWith('maintenance:');
  const cleanup = job === 'expired-documents';
  if ((maintenance || cleanup) && !req.scheduleAdmin) return res.sendStatus(403);
  if (action === 'delete' && (job === 'maintenance' || Object.hasOwn(catalog, job))) return res.sendStatus(405);
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const { rows: [current] } = await client.query(
      'SELECT * FROM service_schedule WHERE job=$1 AND NOT deleted AND account_operation IS NULL FOR UPDATE', [job]);
    const reject = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
    if (!current || String(current.version) !== String(version))
      reject('Schedule changed. Refresh and try again.', 409);
    if (cleanup && (action === 'edit' || (action === 'toggle' && enabled))) {
      const years = action === 'edit' ? req.body.threshold : current.threshold;
      if (!Number.isInteger(years) || years < 1 || years > 100) reject('Set retention to 1 to 100 whole years.');
    }
    let target = job;
    if (action !== 'delete' && !(action === 'toggle' && enabled === false)) {
      const recurring = action !== 'run' && !maintenance && !current.source_job;
      const issue = timingIssue(current.source_job || job, recurring);
      if (issue) reject(issue);
      if (maintenance && pattern) reject('Maintenance requires a one-time window.');
      if (recurring && action === 'edit' && (runAt || immediate || endsAt)) reject('Choose a repeat schedule.');
    }
    if (current.source_job && !maintenance && (await client.query(
      'SELECT 1 FROM schedule_run WHERE job=$1 LIMIT 1', [job])).rowCount)
      reject('The worker already claimed this scheduled job.', 409);
    if (action === 'delete') {
      if (!current.source_job) reject('Permanent timers cannot be deleted.', 409);
      await client.query(`UPDATE service_schedule SET deleted=true,enabled=false,next_run=NULL,
        requested_by=NULL,version=version+1 WHERE job=$1`, [job]);
    } else if (action === 'toggle') {
      if (typeof enabled !== 'boolean') reject('Choose an enabled state.');
      if (enabled && !current.pattern && !(+new Date(maintenance ? current.ends_at : current.run_at) > Date.now()))
        reject('Set a future time first.');
      const due = current.pattern ? nextRun(current.pattern) : current.run_at;
      await client.query(`UPDATE service_schedule SET enabled=$2,next_run=$3,requested_by=NULL,
        triggered=false,version=version+1 WHERE job=$1`, [job, enabled, enabled ? due : null]);
    } else if (action === 'edit' && (current.source_job || (maintenance && +current.ends_at > Date.now()))) {
      if (pattern || immediate) reject('Choose a one-time date.');
      const active = maintenance && current.enabled && +current.run_at <= Date.now() && +current.ends_at > Date.now();
      const start = active ? current.run_at : parseManilaDate(runAt);
      const end = maintenance ? parseManilaDate(endsAt) : null;
      if (end && end <= start) reject('End time must follow the start.');
      let threshold;
      try { threshold = thresholdFor(current.source_job, req.body.threshold ?? current.threshold); }
      catch { reject('Check the threshold.'); }
      await client.query(`UPDATE service_schedule SET run_at=$2,ends_at=$3,threshold=$4,
        next_run=CASE WHEN enabled AND NOT $5::boolean THEN $2::timestamptz ELSE next_run END,
        requested_by=NULL,authorized_by=$6,version=version+1 WHERE job=$1`,
      [job, start, end, threshold, active, req.user.id]);
    } else {
      if (current.source_job || (!maintenance && !Object.hasOwn(catalog, job))) reject('Choose a base job.');
      if (action === 'run' || maintenance) {
        const start = immediate === true ? new Date() : parseManilaDate(runAt);
        const end = maintenance ? parseManilaDate(endsAt) : null;
        if (end && end <= start) reject('End time must follow the start.');
        if (action === 'run') {
          if (pattern) reject('Choose a one-time date.');
          let threshold = current.threshold;
          if (Object.hasOwn(rules, job)) {
            try { threshold = thresholdFor(job, req.body.threshold ?? current.threshold); }
            catch { reject('Check the threshold.'); }
          }
          target = job + ':' + randomUUID();
          await client.query(`INSERT INTO service_schedule
            (job,source_job,threshold,run_at,next_run,ends_at,authorized_by,requested_by)
            VALUES ($1,$2,$3,$4,$4,$5,$6,$7)`,
          [target, job, threshold, start, end, req.user.id, immediate === true ? req.user.id : null]);
        } else {
          await client.query(`UPDATE service_schedule SET run_at=$2,ends_at=$3,next_run=$2,
            enabled=true,authorized_by=$4,version=version+1 WHERE job=$1`, [job,start,end,req.user.id]);
        }
      } else {
        if (!pattern || typeof enabled !== 'boolean' || req.body.parent || req.body.stock_event || req.body.after_failure)
          reject('Choose a repeat schedule.');
        let due, threshold;
        try {
          due = nextRun(pattern);
          threshold = cleanup ? req.body.threshold : thresholdFor(job, req.body.threshold);
        } catch { reject('Check the interval and threshold.'); }
        await client.query(`UPDATE service_schedule SET pattern=$2,enabled=$3,next_run=$4,threshold=$5,
          requested_by=NULL,triggered=false,parent=NULL,stock_event=false,after_failure=false,
          version=version+1 WHERE job=$1`, [job,pattern,enabled,enabled ? due : null,threshold]);
      }
    }
    await client.query(`INSERT INTO schedule_change(actor,action,config)
      SELECT $1,$2,to_jsonb(s) FROM service_schedule s WHERE job=$3`, [req.user.id, action, target]);
    await recordStaffAction(req.user.id, 'SCHEDULE_MANAGEMENT', 'CHANGE_SCHEDULE', { job: target, operation: action }, client);
    await client.query('COMMIT');
    res.json({ job: target });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if ([400,409].includes(err.status)) return res.status(err.status).json({ message: err.message });
    next(err);
  } finally { client?.release(); }
}
router.post('/', (req, res) => res.sendStatus(400));
router.put('/:job', change);
router.post('/:job/run', change);
router.post('/:job/toggle', change);
module.exports = router;
