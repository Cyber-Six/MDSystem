// Optional isolated SQL + Express acceptance test. No production connections.
const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const backend = require('node:module').createRequire(require.resolve('../Backend/package.json'));
const express = backend('express');
const request = backend('supertest');
const db = new PGlite();
function inject(path, exports) {
  const id = backend.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

async function verify() {
  await db.exec(`
    CREATE TABLE "Patients"(id int PRIMARY KEY, profile text);
    CREATE TABLE "UsersPersonal"(id int PRIMARY KEY,identifier int,branch text);
    CREATE TABLE "UserCredentials"(id int PRIMARY KEY,credentials_status text);
    CREATE TABLE "MedicalPersonnel"(id int PRIMARY KEY,is_active boolean,designation text);
    CREATE TABLE "rolesTable"(id int PRIMARY KEY,label text);
    CREATE TABLE "rolesMap"("personnelId" int,"rolesId" int,branch text);
    CREATE TABLE "slotScheduler"(id int PRIMARY KEY,location text);
    CREATE TABLE "ScheduleDateEntity"(id int PRIMARY KEY,"slotId" int,"scheduledDate" date);
    CREATE TABLE "patientSlot"(id int PRIMARY KEY,"patientId" int,"slotEntityId" int,status text,arrived_at timestamp);
    INSERT INTO "Patients" VALUES(1,'Student'),(2,'Student'),(3,'Superior');
    INSERT INTO "UsersPersonal" VALUES(1,101,'Manila'),(2,102,'Manila'),(3,103,'Manila');
    INSERT INTO "UserCredentials" VALUES(1,'Active'),(2,'Active'),(3,'Active');
    INSERT INTO "MedicalPersonnel" VALUES(9,true,'Manila');
    INSERT INTO "rolesTable" VALUES(1,'ALLOW_TO_VIEW_APPOINTMENT'),(2,'APPOINTMENT_ALLOW_ATTENDANCE');
    INSERT INTO "rolesMap" VALUES(9,1,'Both'),(9,2,'Manila');
    INSERT INTO "slotScheduler" VALUES(11,'Arlegui');
    INSERT INTO "ScheduleDateEntity" VALUES(10,11,(now() AT TIME ZONE 'Asia/Manila')::date);
    INSERT INTO "patientSlot" VALUES(12,2,10,'InProgress',now());
  `);
  const migration = readFileSync(require.resolve('../schemas/migrations/20261222_clinic_queue.psql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  const query = async (...args) => {
    try { return await db.query(...args); }
    catch (error) { if (error.code !== '23505') console.error(error.message); throw error; }
  };
  inject('./config/db', { query, connect: async () => ({ query, release() {} }) });
  inject('./config/query', { connect: async () => ({ query, release() {} }), setSystemAuditLog: async () => 1 });
  inject('./config/middleware/jwtProtect', { jwtProtect: role => (req, res, next) => {
    req.user = { id: role === 'patient' ? 1 : 9 }; next();
  } });
  inject('./config/middleware/activeCredential', { checkCredentialsStatus: (req, res, next) => next() });
  inject('./utils/logger', { info() {}, warn() {}, error() {} });
  inject('./config/sockets', { getIO: () => ({ to() { return this; }, emit() {} }) });
  const queue = backend('./routes/clinic-queue');
  const app = express();
  app.use(express.json());
  app.use('/staff', queue('medical'));
  app.use('/patient', queue('patient'));
  const scope = { clinic: 'Arlegui', lane: 'Medical' };
  const post = (body, status = 200, action = 'issue') =>
    request(app).post('/staff/' + action).send({ ...scope, ...body }).expect(status);
  const board = async () => (await request(app).get('/staff').query(scope).expect(200)).body;
  await post({ identifier: 101, clinic: 'QuezonCity' }, 403);
  await post({ identifier: 103 }, 403);
  await post({ identifier: 101, slot: 12 }, 409);
  assert.equal((await post({ identifier: 101 })).body.ticket, 'M-001');
  await post({ identifier: 101 }, 409);
  await db.exec(`UPDATE "UserCredentials" SET credentials_status='Inactive' WHERE id=2`);
  await post({ identifier: 102, slot: 12 }, 409);
  await db.exec(`UPDATE "UserCredentials" SET credentials_status='Active' WHERE id=2;
    UPDATE "UsersPersonal" SET identifier=102 WHERE id=3`);
  await post({ identifier: 102 }, 404);
  assert.equal((await post({ identifier: 102, priority: true, slot: 12 })).body.ticket, 'M-002');
  await db.exec('UPDATE "UsersPersonal" SET identifier=103 WHERE id=3');
  const [first, last] = await board();
  assert.equal(first.ticket, 'M-002');
  assert.equal(first.patient, undefined);
  const mine = async () => (await request(app).get('/patient/mine').expect(200)).body.visit;
  assert.equal((await mine()).ahead, 1);
  await db.exec(`UPDATE "patientSlot" SET status='Completed' WHERE id=12`);
  assert.equal((await board())[0].state, 'Completed');
  assert.equal((await mine()).ahead, 0);
  let version = 1;
  for (const state of ['Called','Skipped','Called','Triage','Consultation','Dispensing','Completed']) {
    await post({ id: last.id, version: version++, state }, 200, 'transition');
  }
  await post({ id: last.id, version: 1, state: 'Called' }, 409, 'transition');
  assert.equal(await mine(), null);
  assert.equal((await post({ identifier: 101, lane: 'Dental' })).body.ticket, 'D-001');
  if (process.argv.includes('--engagement')) await require('./check-engagement.cjs')({ app, backend, db, request });
  await db.exec(`UPDATE "UsersPersonal" SET identifier=NULL WHERE id=2;
    INSERT INTO "patientSlot" VALUES(99,2,10,'InProgress',now())`);
  await post({ identifier: null }, 400);
  await post({ identifier: null, slot: 99 });
  console.log('Clinic queue migration and synthetic visit checks passed.');
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => db.close());
