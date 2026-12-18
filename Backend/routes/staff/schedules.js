const { recordStaffAction } = require('../../services/staff-audit');
const { rules, thresholdFor, evaluate } = require('../../services/scheduler/automations');
const router = require('express').Router();
const pool = require('../../config/db');
const { jwtProtect } = require('../../config/middleware/jwtProtect');
const { isMedicalAdmin, isMedicalPermitted, permissions } = require('../../services/authorization/permit');
const { catalog, nextRun } = require('../../services/scheduler/catalog');
const { operations } = require('../../services/scheduler/account-operations');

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
    const { job, trigger } = req.query;
    if (job !== undefined && typeof job !== 'string') return res.sendStatus(400);
    if (trigger !== undefined && !['manual', 'timer', 'event'].includes(trigger)) return res.sendStatus(400);
    const schedules = await pool.query(`SELECT s.job,s.pattern,s.enabled,s.next_run,s.requested_by,s.parent,
      s.triggered,s.version,s.threshold,s.after_failure,s.stock_event,s.account_operation,s.run_at,
      CASE WHEN s.account_operation='semester-inactivation' THEN s.operation_config END AS scope,
      CASE WHEN s.account_operation='account-deletion' THEN
        COALESCE(jsonb_array_length(s.operation_config->'ids'),(s.operation_config->>'count')::int)
      END AS selected_count, r.status,r.detail,r.started
      FROM service_schedule s LEFT JOIN LATERAL (
        SELECT * FROM schedule_run WHERE job=s.job ORDER BY id DESC LIMIT 1
      ) r ON true WHERE NOT s.deleted AND ($1::boolean OR s.account_operation IS NULL)
      ORDER BY s.run_at NULLS FIRST,s.job`, [req.scheduleAdmin]);
    const runs = await pool.query(`SELECT r.*,s.account_operation FROM schedule_run r
      LEFT JOIN service_schedule s ON s.job=r.job
      WHERE ($1::text IS NULL OR r.job=$1 OR s.account_operation=$1)
      AND ($3::boolean OR s.account_operation IS NULL)
      AND ($2::text IS NULL OR
        ($2='manual' AND source='Manual') OR
        ($2='timer' AND source='Timer') OR
        ($2='event' AND (source='Stock change' OR source LIKE 'After %')))
      ORDER BY r.id DESC LIMIT 100`, [job || null, trigger ?? null, req.scheduleAdmin]);
    const health = await pool.query('SELECT seen FROM scheduler_health');
    res.json({ catalog, rules, accountOperations: req.scheduleAdmin ? operations : {}, schedules: schedules.rows, runs: runs.rows, seen: health.rows[0]?.seen });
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

async function change(req, res, next) {
  const job = req.params.job || req.body?.job;
  if (typeof job !== 'string' || !Object.hasOwn(catalog, job)) return res.sendStatus(400);
  const action = req.params.job ? (req.method === 'POST' ? 'run' : req.method) : 'create';
  const { pattern, parent = null, enabled } = req.body || {};
  const afterFailure = req.body?.after_failure === true;
  const stockEvent = req.body?.stock_event === true;
  let due, threshold;
  if (action === 'create' || action === 'PUT') {
    if (typeof enabled !== 'boolean' || (parent !== null && (typeof parent !== 'string' ||
        !Object.hasOwn(catalog, parent) || pattern !== null))) return res.sendStatus(400);
    if (stockEvent && (!['lowStock', 'expiry'].includes(job) || pattern !== null || parent !== null))
      return res.sendStatus(400);
    if (afterFailure && (!parent || !Object.hasOwn(rules, job))) return res.sendStatus(400);
    try { threshold = thresholdFor(job, req.body?.threshold); }
    catch { return res.status(400).json({ message: 'Invalid automation threshold.' }); }
    try { due = nextRun(pattern); }
    catch { return res.status(400).json({ message: 'Enter a valid five-field cron expression.' }); }
  }
  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('LOCK TABLE service_schedule IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query('SELECT * FROM service_schedule WHERE NOT deleted');
    const current = rows.find(s => s.job === job);
    const conflict = async message => {
      await client.query('ROLLBACK');
      return res.status(409).json({ message });
    };
    if (action === 'create' ? current : !current || String(current.version) !== String(req.body?.version))
      return await conflict('Schedule changed. Refresh and try again.');
    if (action === 'run') {
      if (!current.enabled || current.requested_by || current.triggered ||
          (await client.query("SELECT 1 FROM schedule_run WHERE job=$1 AND status='Running'", [job])).rowCount)
        return await conflict('Schedule paused, queued or running.');
      await client.query('UPDATE service_schedule SET requested_by=$2 WHERE job=$1', [job, req.user.id]);
    } else if (action === 'DELETE') {
      if (rows.some(s => s.parent === job)) return await conflict('Remove dependent triggers first.');
      await client.query(`UPDATE service_schedule SET deleted=true,enabled=false,requested_by=NULL,
        triggered=false,parent=NULL,version=version+1 WHERE job=$1`, [job]);
    } else {
      if (parent && !rows.some(s => s.job === parent)) return await conflict('Trigger source unavailable.');
      for (let id = parent; id; id = rows.find(s => s.job === id)?.parent)
        if (id === job) return await conflict('Triggers cannot form a cycle.');
      await client.query(`INSERT INTO service_schedule(job,pattern,parent,enabled,next_run,threshold,after_failure,stock_event)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(job) DO UPDATE SET pattern=$2,parent=$3,enabled=$4,
        next_run=$5,threshold=$6,after_failure=$7,stock_event=$8,deleted=false,triggered=false,requested_by=NULL,version=service_schedule.version+1`,
        [job, pattern, parent, enabled, enabled ? due : null, threshold, afterFailure, stockEvent]);
    }
    await client.query(`INSERT INTO schedule_change(actor,action,config)
      SELECT $1,$2,to_jsonb(s) FROM service_schedule s WHERE job=$3`, [req.user.id, action, job]);
    await recordStaffAction(req.user.id, 'SCHEDULE_MANAGEMENT', 'CHANGE_SCHEDULE', { job, operation: action }, client);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client?.release(); }
}
router.post('/', change);
router.put('/:job', change);
router.delete('/:job', change);
router.post('/:job/run', change);
module.exports = router;
