const monitor = require('../status-monitor');
const { scheduleContext } = require('../../utils/log-context');
const logger = require('../../utils/logger');
const pool = require('../../config/db');
const { nextRun } = require('./catalog');
const { timingIssue } = require('./policy');
const { evaluate, rules } = require('./automations');
const jobs = require('./jobs');
const { executeAccountOperation } = require('./account-operations');
const { setTimeout: wait } = require('node:timers/promises');

async function runAccountSchedule(client, task) {
  const actor = task.requested_by ?? task.authorized_by;
  const { rows: [run] } = await client.query(`INSERT INTO schedule_run(job,source,actor,status)
    VALUES ($1,$2,$3,'Running') RETURNING id`, [task.job, task.requested_by ? 'Manual' : 'Timer', actor]);
  if (task.pattern) {
    await client.query(`UPDATE service_schedule SET requested_by=NULL,version=version+1,
      next_run=CASE WHEN next_run<=now() THEN $2::timestamptz ELSE next_run END WHERE job=$1`,
    [task.job, nextRun(task.pattern)]);
  } else await client.query(`UPDATE service_schedule SET enabled=false,next_run=NULL,requested_by=NULL,version=version+1,
    operation_config=CASE WHEN account_operation='account-deletion' AND operation_config ? 'ids'
      THEN jsonb_build_object('count',jsonb_array_length(operation_config->'ids')) ELSE operation_config END
    WHERE job=$1`, [task.job]);
  await client.query('COMMIT');

  await client.query('BEGIN');
  try {
    const detail = await scheduleContext(run.id, () => {
      logger.info('schedule.account_started');
      return executeAccountOperation(client, { ...task, authorized_by: actor });
    });
    monitor.record('Schedules');
    await client.query(`UPDATE schedule_run SET finished=now(),status='Succeeded',detail=$2 WHERE id=$1`, [run.id, detail]);
    await client.query('COMMIT');
  } catch (err) {
    monitor.record('Schedules','JOB_FAILURE');
    await client.query('ROLLBACK');
    const detail = err.code === 'SCHEDULE_ACCESS_REVOKED'
      ? 'The authorizing administrator no longer has access.'
      : 'The account operation failed. Check the scheduler logs.';
    await client.query(`UPDATE schedule_run SET finished=now(),status='Failed',detail=$2 WHERE id=$1`, [run.id, detail]);
    logger.error('schedule.account_failed', { runId: run.id });
  }
  return true;
}

async function tick(client) {
  await client.query('BEGIN');
  const { rows: [task] } = await client.query(`SELECT * FROM service_schedule WHERE enabled AND NOT deleted
    AND (requested_by IS NOT NULL OR triggered OR next_run<=now())
    ORDER BY next_run NULLS FIRST,job LIMIT 1 FOR UPDATE`);
  if (!task) {
    await client.query('COMMIT');
    return false;
  }
  const key = task.account_operation || task.source_job || task.job;
  const issue = timingIssue(key, Boolean(task.pattern), Boolean(task.operation_config?.ids));
  if (issue) {
    await client.query(`UPDATE service_schedule SET enabled=false,next_run=NULL,requested_by=NULL,
      triggered=false,version=version+1 WHERE job=$1`, [task.job]);
    await client.query(`INSERT INTO schedule_run(job,source,actor,status,finished,detail)
      VALUES ($1,$2,$3,'Failed',now(),$4)`, [task.job, task.requested_by ? 'Manual' : 'Timer',
      task.requested_by ?? task.authorized_by ?? null, issue]);
    await client.query('COMMIT');
    return true;
  }
  if (task.account_operation) return runAccountSchedule(client, task);
  const { job, requested_by: actor, parent, pattern } = task;
  const handler = task.source_job || job;
  const source = actor ? 'Manual' : task.stock_event ? 'Stock change' : parent ? (task.after_failure ? 'After failure of ' : 'After ') + parent : 'Timer';
  const { rows: [run] } = await client.query(`INSERT INTO schedule_run(job,source,actor,status)
    VALUES ($1,$2,$3,'Running') RETURNING id`, [job, source, actor ?? task.authorized_by ?? null]);
  if (task.run_at) {
    await client.query(`UPDATE service_schedule SET requested_by=NULL,next_run=NULL,
      enabled=COALESCE(ends_at>now(),false),version=version+1 WHERE job=$1`, [job]);
  } else await client.query(`UPDATE service_schedule SET requested_by=NULL,triggered=false,
    next_run=CASE WHEN next_run<=now() THEN $2::timestamptz ELSE next_run END WHERE job=$1`,
    [job, nextRun(pattern)]);
  await client.query('COMMIT');

  return scheduleContext(run.id, () => executeRun(client, { handler, task, job, run }));
}

async function executeRun(client, { handler, task, job, run }) {
  logger.info('schedule.started');
  let detail, status = 'Succeeded';
  try {
    if (handler === 'maintenance') {
      detail = 'Patient downtime window recorded';
    } else if (Object.hasOwn(rules, handler)) {
      const { sent } = await evaluate(handler, task.threshold);
      detail = sent + ' new in-app notices';
    } else if (handler === 'expired-documents' || handler === 'urgent-chat') {
      detail = await jobs[handler](task.threshold);
    } else detail = await jobs[handler]();
    monitor.record('Schedules');
  }
  catch (err) {
    monitor.record('Schedules','JOB_FAILURE');
    status = 'Failed';
    const code = /^[A-Z0-9_]{3,30}$/.test(err.code || '') ? err.code : 'JOB_ERROR';
    const reasons = {
      ENOENT: 'Media path missing. Check the shared volume.',
      EACCES: 'Permission denied. Check media ownership.',
      ECONNREFUSED: 'Service connection refused.',
      '42P01': 'Table missing. Check database migrations.',
      '42883': 'Database function missing. Check schema additions.',
      STAGING_PARTIAL: 'Some staged files could not be checked or removed.',
      DOCUMENT_PARTIAL: 'Some document references could not be reconciled.',
    };
    detail = code + ' - ' + (reasons[code] || 'Check service availability and worker logs.');
    logger.error('schedule.failed', { code });
  }
  await client.query('BEGIN');
  await client.query(`UPDATE schedule_run SET finished=now(),status=$2,detail=$3 WHERE id=$1`,
    [run.id, status, detail || 'Completed']);
  await client.query(`UPDATE service_schedule SET triggered=true
    WHERE parent=$1 AND enabled AND NOT deleted AND after_failure=$2`, [job, status === 'Failed']);
  await client.query('COMMIT');
  logger.info('schedule.finished', { status });
  return true;
}

async function main() {
  const client = await pool.connect();
  client.on('error', () => process.exit(1));
  while (!(await client.query('SELECT pg_try_advisory_lock(91302751) AS acquired')).rows[0].acquired)
    await wait(5000);
  await client.query(`UPDATE schedule_run SET status='Failed',finished=now(),detail='Worker interrupted. Verify outcome before retrying.'
    WHERE status='Running'`);
  monitor.start('Scheduler');
  let stopping = false;
  process.on('SIGTERM', () => { stopping = true; });
  process.on('SIGINT', () => { stopping = true; });
  while (!stopping) {
    await client.query(`INSERT INTO scheduler_health(seen) VALUES(now())
      ON CONFLICT(singleton) DO UPDATE SET seen=now()`);
    await client.query(`UPDATE service_schedule SET enabled=false,version=version+1
      WHERE enabled AND ends_at<=now() AND next_run IS NULL`);
    if (!await tick(client)) await wait(5000);
  }
  client.release(true);
  await pool.end();
}
if (require.main === module) main().catch(() => {
  logger.error('schedule.stopped');
  process.exit(1);
});
module.exports = { tick };
