const { randomUUID } = require('node:crypto');
const router = require('express').Router();
const pool = require('../../config/db');
const { recordStaffAction } = require('../../services/staff-audit');
const {
  normalizeConfig, parseManilaDate, previewInactivation, searchCandidates, selectedCandidates, eligibleSelection,
} = require('../../services/scheduler/account-operations');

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
  parseManilaDate(req.body?.runAt);
  if (operation === 'semester-inactivation') return res.json(await previewInactivation(pool, config));
  const patients = await selectedCandidates(pool, config.ids);
  res.json({ selected: config.ids.length, eligible: patients.filter(row => row.eligible).length });
}));

router.get('/:job', handle(async (req, res) => {
  const { rows: [row] } = await pool.query(`
    SELECT account_operation AS operation, operation_config AS config, run_at, version
    FROM service_schedule s WHERE job=$1 AND account_operation IS NOT NULL AND NOT deleted
      AND NOT EXISTS (SELECT 1 FROM schedule_run r WHERE r.job=s.job)
  `, [req.params.job]);
  if (!row) return res.sendStatus(404);
  if (row.operation === 'account-deletion') row.patients = await selectedCandidates(pool, row.config.ids);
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
        const run = await client.query('SELECT 1 FROM schedule_run WHERE job=$1 LIMIT 1', [job]);
        if (run.rowCount) conflict('The worker has already claimed this schedule.');
      }

      if (action === 'pause' || action === 'cancel') {
        await client.query(`UPDATE service_schedule SET enabled=false,next_run=NULL,version=version+1,
          deleted=$2,operation_config=CASE WHEN $2 THEN NULL ELSE operation_config END WHERE job=$1`,
        [job, action === 'cancel']);
      } else if (action === 'resume') {
        if (current.enabled) conflict('Only a paused schedule can be resumed.');
        const runAt = req.body?.runAt ? parseManilaDate(req.body.runAt) : new Date(current.run_at);
        if (+runAt <= Date.now()) conflict('Choose a future date before resuming this schedule.');
        await client.query(`UPDATE service_schedule SET enabled=true,run_at=$2,next_run=$2,
          authorized_by=$3,version=version+1 WHERE job=$1`, [job, runAt, req.user.id]);
      } else {
        const operation = current?.account_operation ?? req.body?.operation;
        const config = normalizeConfig(operation, req.body?.config);
        const runAt = parseManilaDate(req.body?.runAt);
        if (operation === 'account-deletion') {
          const eligible = await eligibleSelection(client, config.ids);
          if (eligible.length !== config.ids.length) conflict('Review the selection. Some patients are no longer eligible.');
        }
        if (action === 'create') {
          await client.query(`INSERT INTO service_schedule
            (job,account_operation,operation_config,authorized_by,run_at,next_run) VALUES ($1,$2,$3,$4,$5,$5)`,
          [job, operation, config, req.user.id, runAt]);
        } else {
          await client.query(`UPDATE service_schedule SET operation_config=$2,authorized_by=$3,run_at=$4,
            next_run=CASE WHEN enabled THEN $4 ELSE NULL END,version=version+1 WHERE job=$1`,
          [job, config, req.user.id, runAt]);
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
router.delete('/:job', change('cancel'));
module.exports = router;
