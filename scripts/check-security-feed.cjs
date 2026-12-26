// In-memory PostgreSQL only. No credentials or external delivery.
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { cycle, config, status } = require('../Backend/services/security-exporter');
const settings = config({SOC_SITE:'test',SOC_TOKEN:'x'.repeat(32),SOC_ENDPOINT:'https://test.invalid'});
const db = new PGlite();
const sql = file => readFileSync(require.resolve('../'+file),'utf8');
async function verify() {
  await db.exec(`
    CREATE TABLE "SystemAuditLog"(id serial PRIMARY KEY, "actorId" integer, event_type text, action text,
      details jsonb, "createdAt" timestamptz default now());
    CREATE TABLE "UserLoginAttempt"(id serial PRIMARY KEY,user_id int,was_successful bool,attempted_at timestamptz default now());
    CREATE TABLE schedule_run(id bigserial PRIMARY KEY,status text,actor integer,finished timestamptz);
    CREATE TABLE status_transition(service text,state text);
    CREATE TABLE status_metric(module text,code text,count bigint);
    CREATE TABLE scheduler_health(seen timestamptz);
    CREATE TABLE status_snapshot(source text,seen timestamptz);
  `);
  const migration = sql('schemas/migrations/20261222_security_feed.psql');
  await db.exec(migration);
  await db.exec(migration);
  const login = 'INSERT INTO "UserLoginAttempt"(was_successful) VALUES(false);';
  await db.exec(login);
  assert.equal(await cycle(db,settings),'disabled');
  await db.exec('UPDATE security_feed_control SET enabled=true,capacity=100;');
  await db.exec('BEGIN;'+login+'ROLLBACK;');
  assert.equal(Number((await status(db)).pending),0);
  await db.exec(login+`
    INSERT INTO "SystemAuditLog"(event_type,action,details) VALUES('APPOINTMENT_MANAGEMENT','CLINIC_QUEUE_UPDATE','"private"');
    INSERT INTO schedule_run(status) VALUES('Running');
    UPDATE schedule_run SET status='Failed',finished=now();
    INSERT INTO status_transition VALUES('Staff API','Unavailable');
    INSERT INTO status_metric VALUES('Appointments','DENIED',3);
    UPDATE status_metric SET count=5;
  `);
  await db.exec('CREATE ROLE mds_feed');
  await db.exec(sql('scripts/raspy/grant-security-feed.psql'));
  await db.exec('SET ROLE mds_feed');
  await assert.rejects(db.query('SELECT details FROM "SystemAuditLog"'),/permission denied/);
  await assert.rejects(db.query('UPDATE security_feed_control SET enabled=false'),/permission denied/);
  let sent;
  assert.equal(await cycle(db,settings,async events=>{sent=events; throw Error('offline');}),'failed');
  assert.equal(sent.length,6);
  assert.deepEqual(sent.filter(e=>e.count).map(e=>e.count).sort(),[2,3]);
  assert(!JSON.stringify(sent).includes('private'));
  await db.exec("UPDATE security_feed_control SET retry_at=now()+interval '5 minutes'");
  assert.equal(await cycle(db,settings),'backoff');
  await db.exec('UPDATE security_feed_control SET retry_at=NULL');
  let retry;
  assert.equal(await cycle(db,settings,async events=>{retry=events;}),'processed');
  assert.deepEqual(retry,sent);
  await db.exec('RESET ROLE');
  await db.exec(login);
  await cycle(db,{...settings,minimum:'high'},async()=>assert.fail());
  await db.exec(login+'DELETE FROM "UserLoginAttempt"');
  await cycle(db,settings,async()=>assert.fail());
  await db.exec(login+"UPDATE security_feed SET queued=now()-interval '2 days'");
  assert.equal(await cycle(db,settings),'idle');
  await db.exec('INSERT INTO "UserLoginAttempt"(was_successful) SELECT true FROM generate_series(1,101)');
  assert.equal(Number((await status(db)).pending),100);
  assert.equal(await cycle(db,settings,async()=>db.exec(login)),'processed');
  const health = await status(db);
  for (const [key,count] of Object.entries({pending:1,delivered:106,overwritten:2,filtered:1,missing:1,expired:1}))
    assert.equal(Number(health[key]),count,key);
  const gate = sql('scripts/raspy/verify-handover.psql');
  await db.exec(`
    CREATE TABLE clinic_queue(id int);
    CREATE TABLE engagement_task(id int);
    CREATE TABLE engagement_event(id int);
    CREATE TABLE engagement_feedback(id int);
    INSERT INTO scheduler_health VALUES(now());
  `);
  await assert.rejects(db.exec(gate),/stale application/);
  await db.exec('ROLLBACK');
  await db.exec("INSERT INTO status_snapshot SELECT unnest(ARRAY['Patient API','Staff API','Scheduler','Email worker']),now()");
  await db.exec(gate);
  console.log('Handover rejected incomplete snapshots and accepted current workers');
  console.log('Security feed migration, rollback, redaction, retry, filters, expiry and overflow passed');
}
verify().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>db.close());
