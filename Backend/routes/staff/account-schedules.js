const { randomUUID } = require('node:crypto');
const router = require('express').Router();
const pool = require('../../config/db');
const { recordStaffAction } = require('../../services/staff-audit');
const { nextRun } = require('../../services/scheduler/catalog');
const { timingIssue } = require('../../services/scheduler/policy');
const {
  retentionMatches, normalizeConfig, parseManilaDate, previewInactivation, searchCandidates, selectedCandidates, eligibleSelection,
} = require('../../services/scheduler/account-operations');

function timing({ pattern, runAt, immediate } = {}) {
  if (immediate === true && !pattern && !runAt) {
    const now = new Date();
    return { pattern: null, runAt: now, due: now };
  }
  if (pattern === undefined || pattern === null) {
    const date = parseManilaDate(runAt);
    return { pattern: null, runAt: date, due: date };
  }
  try {
    if (runAt || immediate) throw new Error();
    return { pattern, runAt: null, due: nextRun(pattern) };
  } catch {
    throw Object.assign(new Error('Choose a valid repeat schedule.'), { status: 400 });
  }
}

router.use((req, res, next) => req.scheduleAdmin ? next() : res.sendStatus(403));

function handle(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (err) {
      if (err.status === 400 || err.status === 409) return res.status(err.status).json({ message: err.message });
      next(err);
    }
  };
}

router.get('/candidates', handle(async (req, res) => {
  const { search = '', offset = '0' } = req.query;
  if (typeof search !== 'string' || search.length > 255 || typeof offset !== 'string' ||
      !/^\d+$/.test(offset) || Number(offset) > 2147483647) return res.sendStatus(400);
  res.json(await searchCandidates(pool, { search, offset: Number(offset) }));
}));

router.post('/preview/:operation', handle(async (req, res) => {
  const { operation } = req.params;
  const config = normalizeConfig(operation, req.body?.config);
  const { pattern } = timing(req.body);
  const issue = timingIssue(operation, Boolean(pattern), Boolean(config.ids));
  if (issue) return res.status(400).json({ message: issue });
  if (operation === 'semester-inactivation') return res.json(await previewInactivation(pool, config));
  if (!config.ids) return res.json(await retentionMatches(pool, config));
  const patients = await selectedCandidates(pool, config.ids);
  res.json({ selected: config.ids.length, eligible: patients.filter(row => row.eligible).length });
}));

router.get('/:job', handle(async (req, res) => {
  const { rows: [row] } = await pool.query(`
    SELECT account_operation AS operation, operation_config AS config, run_at, pattern, version
    FROM service_schedule s WHERE job=$1 AND account_operation IS NOT NULL AND NOT deleted
      AND (s.pattern IS NOT NULL OR NOT EXISTS (SELECT 1 FROM schedule_run r WHERE r.job=s.job))
  `, [req.params.job]);
  if (!row) return res.sendStatus(404);
  if (row.config?.ids) row.patients = await selectedCandidates(pool, row.config.ids);
  res.json(row);
}));

function conflict(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

function change(action) {
  return handle(async (req, res) => {
    const job = action === 'create' ? `account:${randomUUID()}` : req.params.job;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [current] } = await client.query(`
        SELECT * FROM service_schedule WHERE job=$1 AND account_operation IS NOT NULL AND NOT deleted FOR UPDATE
      `, [job]);
      if (action !== 'create') {
        if (!current || String(current.version) !== String(req.body?.version)) {
          conflict('The schedule changed. Refresh and try again.');
        }
        const run = await client.query('SELECT status FROM schedule_run WHERE job=$1 ORDER BY id DESC LIMIT 1', [job]);
        const completed = ['Succeeded', 'Failed'].includes(run.rows?.[0]?.status);
        if (run.rowCount && !completed) conflict('The worker has already claimed this schedule.');
        if (completed && !current.pattern && current.run_at) conflict('This one-time schedule has finished.');
      }

      if (action === 'delete') {
        if (!current.source_job) conflict('Permanent timers cannot be deleted.');
        await client.query(`UPDATE service_schedule SET deleted=true,enabled=false,next_run=NULL,
          requested_by=NULL,operation_config=NULL,version=version+1 WHERE job=$1`, [job]);
      } else if (action === 'pause') {
        await client.query('UPDATE service_schedule SET enabled=false,next_run=NULL,requested_by=NULL,version=version+1 WHERE job=$1', [job]);
      } else if (action === 'resume') {
        const issue = timingIssue(current.account_operation, Boolean(current.pattern), Boolean(current.operation_config?.ids));
        if (issue) conflict(issue);
        if (!current.source_job && !current.pattern) conflict('Choose a new one-time job.');
        if (!current.operation_config) conflict('Configure the account scope first.');
        if (current.enabled) conflict('Only a paused schedule can be resumed.');
        const runAt = current.pattern ? null : req.body?.runAt ? parseManilaDate(req.body.runAt) : new Date(current.run_at);
        if (!current.pattern && +runAt <= Date.now()) conflict('Choose a future date before resuming this schedule.');
        await client.query(`UPDATE service_schedule SET enabled=true,run_at=$2,next_run=$3,requested_by=NULL,
          authorized_by=$4,version=version+1 WHERE job=$1`,
        [job, runAt, current.pattern ? nextRun(current.pattern) : runAt, req.user.id]);
      } else {
        const operation = current?.account_operation ?? req.body?.operation;
        const config = normalizeConfig(operation, req.body?.config);
        const { pattern, runAt, due } = timing(req.body);
        const issue = timingIssue(operation, Boolean(pattern), Boolean(config.ids));
        if (issue) conflict(issue);
        if (action === 'create' && pattern) conflict('Edit the base timer to configure repeating runs.');
        if (current?.source_job && (pattern || req.body.immediate)) conflict('Choose a one-time date.');
        if (current && !current.source_job && !pattern) conflict('Choose a repeat schedule for the base job.');
        if (operation === 'account-deletion' && config.ids) {
          const eligible = await eligibleSelection(client, config.ids);
          if (eligible.length !== config.ids.length) conflict('Review the selection. Some patients are no longer eligible.');
        }
        if (action === 'create') {
          await client.query(`INSERT INTO service_schedule
            (job,account_operation,operation_config,authorized_by,run_at,next_run,source_job,requested_by) VALUES ($1,$2,$3,$4,$5,$6,$2,$7)`,
          [job, operation, config, req.user.id, runAt, due, req.body.immediate === true ? req.user.id : null]);
        } else {
          await client.query(`UPDATE service_schedule SET operation_config=$2,authorized_by=$3,run_at=$4,requested_by=NULL,
            next_run=CASE WHEN $7 THEN $5::timestamptz END,pattern=$6,enabled=$7,version=version+1 WHERE job=$1`,
          [job, config, req.user.id, runAt, due, pattern, current.source_job ? current.enabled : req.body.enabled === true]);
        }
      }
      await client.query(`INSERT INTO schedule_change(actor,action,config)
        SELECT $1,$2,(to_jsonb(s)-'operation_config') ||
          jsonb_build_object('selected_count',jsonb_array_length(operation_config->'ids'))
        FROM service_schedule s WHERE job=$3`, [req.user.id, action, job]);
      await recordStaffAction(req.user.id, 'SCHEDULE_MANAGEMENT', 'CHANGE_SCHEDULE', { job, operation: action }, client);
      await client.query('COMMIT');
      res.status(action === 'create' ? 201 : 200).json({ job });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });
}

router.post('/', change('create'));
router.put('/:job', change('edit'));
router.post('/:job/pause', change('pause'));
router.post('/:job/resume', change('resume'));
router.delete('/:job', (req, res, next) => req.params.job.startsWith('account:') ? change('delete')(req, res, next) : res.sendStatus(405));
module.exports = router;
