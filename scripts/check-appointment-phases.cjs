// Run against disposable PGlite only. No application database or worker required.
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const backend = require('node:module').createRequire(require.resolve('../Backend/package.json'));
const db = new PGlite();
function inject(path, exports) {
  const id = backend.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

async function verify() {
  await db.exec(`
    CREATE TYPE "schedulingStatus" AS ENUM ('Pending','Scheduled','InProgress','Completed',
      'NoShow','Expired','Rejected','CancelledByPatient','CancelledByMedical');
    CREATE TABLE "ScheduleDateEntity"(id int PRIMARY KEY, "scheduledDate" date);
    CREATE TABLE "patientSlot"(id int PRIMARY KEY,"patientId" int DEFAULT 1,"slotEntityId" int,
      status "schedulingStatus",arrived_at timestamp,updated_at timestamptz,notes text,"approvedBy" int);
    CREATE TABLE "UsersPersonal"(id int,first_name text,last_name text);
    ALTER TABLE "UsersPersonal" ADD COLUMN identifier int;
    CREATE TYPE "LocationDesignation" AS ENUM ('Arlegui','Casal','QuezonCity');
    CREATE TABLE "slotScheduler"(id int,location "LocationDesignation",label text);
    INSERT INTO "slotScheduler" VALUES (1,'Arlegui','Fixture');
    ALTER TABLE "ScheduleDateEntity" ADD COLUMN "slotId" int DEFAULT 1;
    CREATE TABLE "Patients"(id int,profile text);
    CREATE TABLE "UserCredentials"(id int,email text);
    CREATE TABLE "patientScheduleRequirement"("patientSlotId" int);
    CREATE TABLE "SystemAuditLog"(id serial,event_type text,"actorType" text,"targetId" int,action text,details jsonb);
    INSERT INTO "ScheduleDateEntity" SELECT n, (now() AT TIME ZONE 'Asia/Manila')::date+n FROM generate_series(-1,1) n;
    INSERT INTO "patientSlot"(id,"slotEntityId",status,arrived_at) VALUES
      (1,-1,'Scheduled',NULL),(2,0,'Scheduled',NULL),(3,1,'Scheduled',NULL),
      (4,-1,'InProgress',now()),(5,-1,'Pending',NULL),(6,-1,'CancelledByPatient',NULL),
      (7,1,'Pending',NULL),(8,0,'Scheduled',NULL),(9,-1,'Scheduled',now());
  `);
  const query = async (...args) => {
    const result = await db.query(...args);
    return { ...result, rowCount: result.affectedRows || result.rows.length };
  };
  inject('./config/db', { query });
  inject('./config/query', { query, connect: async () => ({ query, release() {} }), setSystemAuditLog: async () => {} });
  inject('./config/multer', {});
  inject('./utils/logger', { error() {} });
  inject('dotenv', { config() {} });
  const { Mutation, Query } = backend('./routes/appointment/resolvers/wrapper/wrapper');
  const { appointments } = backend('./services/scheduler/jobs');
  const ctx = { user: { id: 9 }, res: { status() {} } };
  const attend = slotId => Mutation._recordAppointmentAttendance(null, { slotId, arrived_at: '2000-01-01' }, ctx);
  const respond = (slotId, status) => Mutation._respondAppointment(null, { slotId, status }, ctx);
  for (const id of [1,3]) await assert.rejects(attend(id), /appointment day/);
  await assert.rejects(respond(4,'Completed'), /appointment day/);
  await assert.rejects(respond(5,'Scheduled'), /date has passed/);
  await assert.rejects(respond(2,'Completed'), /requires attendance/);
  assert.equal((await attend(2)).status, 'InProgress');
  assert.equal((await query(`SELECT arrived_at::date=(now() AT TIME ZONE 'Asia/Manila')::date AS today
    FROM "patientSlot" WHERE id=2`)).rows[0].today, true);
  await assert.rejects(attend(2), /Scheduled/);
  assert.equal((await respond(2,'Completed')).status, 'Completed');
  assert.equal((await respond(7,'CancelledByMedical')).status, 'CancelledByMedical');
  assert.equal(await appointments(), '1 expired, 1 no-shows');
  assert.equal(await appointments(), '0 expired, 0 no-shows');
  assert.deepEqual((await query('SELECT status FROM "patientSlot" ORDER BY id')).rows.map(r => r.status),
    ['NoShow','Completed','Scheduled','InProgress','Expired','CancelledByPatient','CancelledByMedical','Scheduled','Scheduled']);
  assert.equal((await query('SELECT * FROM "SystemAuditLog"')).rows.length, 2);
  const visits = { status: 'Scheduled', additionalStatuses: ['InProgress'], staffBranch: 'Manila' };
  const search = filters => Query._searchAppointmentStatuses(null, { ...visits, ...filters }, ctx);
  assert.deepEqual((await search({})).map(row => row.id), [9,4,8,3]);
  assert.deepEqual((await search({ offset: 2, limit: 1 })).map(row => row.id), [8]);
  assert.deepEqual(await search({ staffBranch: 'QuezonCity' }), []);
  await db.exec(`INSERT INTO "patientSlot"(id,"slotEntityId",status,arrived_at) VALUES
    (10,1,'Pending',NULL),(11,0,'InProgress',now()),(12,0,'InProgress',now())`);
  for (const slotId of [10,3,11]) {
    const result = await Mutation._cancelAppointment(null, { slotId, patientId: 1, cancelledBy: 1 },
      { ...ctx, user: { id: 1 } });
    assert.equal(result.success, true);
  }
  for (const id of [8,12]) assert.equal((await respond(id,'CancelledByMedical')).status, 'CancelledByMedical');
  assert.equal((await search({ status: 'CancelledByPatient', additionalStatuses: [] })).length, 4);
  console.log('Appointment day, attendance, completion, cancellation and automatic outcomes passed.');
}
verify().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.close());
