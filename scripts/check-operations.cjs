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
    CREATE TABLE service_schedule(job text PRIMARY KEY, enabled boolean, pattern text);
    CREATE TABLE "HealthChat"(id int PRIMARY KEY,"patientId" int,urgent boolean,status text,
      "urgencyRaisedAt" timestamptz,"urgencyAcknowledgedAt" timestamptz, session_end timestamptz);
    CREATE TABLE "UsersPersonal"(id int PRIMARY KEY,branch text,identifier int);
    CREATE TABLE "UserCredentials"(id int,totp_enabled boolean);
    CREATE TABLE "UserLoginAttempt"(user_id int,attempted_at timestamptz,was_successful boolean);
    CREATE TABLE "MedicalPersonnel"(id int PRIMARY KEY,designation text,is_active boolean,deleted_at timestamp);
    CREATE TABLE "rolesMap"("personnelId" int,"rolesId" int,branch text);
    CREATE TABLE "rolesTable"(id int,label text);
    CREATE TABLE "PatientDocuments"(id int,"patientId" int,created_at timestamptz);
    CREATE TABLE document_original(document_id int,sealed bytea,removed_at timestamp,revoked_at timestamp);
    CREATE TABLE "MedicineBatch"(id int,location text);
    CREATE TABLE "MedicineEntity"("batchId" int,"transactionId" int);
    CREATE TABLE "MedicineTransactionLog"(id int,quantity int);
    CREATE TABLE clinic_queue(id int,patient int,clinic text,day date,state text,entered timestamptz,called timestamptz);
    CREATE TABLE engagement_task(patient int,clinic text,due date,state text,created timestamptz);
    INSERT INTO "MedicalPersonnel" VALUES (1,'Manila',true,NULL),(2,'Manila',true,NULL),(3,'QuezonCity',true,NULL);
    INSERT INTO "UsersPersonal" VALUES (10,'Manila',300),(20,'QuezonCity',301);
    INSERT INTO "HealthChat" VALUES(1,10,true,'Open',now()-interval '5 minutes',NULL,NULL);
    INSERT INTO "PatientDocuments" VALUES(1,10,now());
    INSERT INTO document_original VALUES(1,NULL,NULL,NULL);
    INSERT INTO "MedicineTransactionLog" VALUES(11,2);
    INSERT INTO "MedicineEntity" VALUES(1,11);
    INSERT INTO "MedicineBatch" VALUES(1,'Casal');
    INSERT INTO clinic_queue VALUES(1,10,'Casal',current_date-1,'Called',now()-interval '15 minutes',now()),
      (2,20,'QuezonCity',current_date-1,'Waiting',now(),NULL);
  `);
  const sql = readFileSync(require.resolve('../schemas/migrations/20261227_operations.psql'), 'utf8');
  await db.exec(sql);
  await db.exec(sql);
  const query = (...args) => db.query(...args);
  inject('./config/db', { query, connect: async () => ({ query, release() {} }) });
  inject('./config/middleware/jwtProtect', {
    jwtProtect: () => (req, res, next) => {
      req.user = { id: 1 };
      next();
    },
  });
  inject('./config/middleware/activeCredential', { checkCredentialsStatus: (req, res, next) => next() });
  let admin = true;
  inject('./services/authorization/permit', {
    permissions: {},
    getStaffBranch: async () => 'Manila',
    isMedicalAdmin: async () => admin,
    isMedicalPermittedPatientBased: async () => admin,
    getAuthorizedClinicLocations: async () => (admin ? ['Casal', 'Arlegui'] : []),
  });
  inject('./services/staff-audit', {
    recordStaffAction: async () => {},
    withStaffAudit: async (a, b, c, fn) => (await fn(db)).result,
  });
  const app = express();
  app.use(express.json(), backend('./routes/operations'));
  const get = (section) => request(app).get('/management').query({ campus: 'Manila', section }).expect(200);
  const post = (action, extra = {}, status = 200) =>
    request(app)
      .post('/management')
      .send({ campus: 'Manila', action, ...extra })
      .expect(status);
  await post('scan');
  assert.equal((await get('quality')).body.findings.length, 3);
  await post('claim', { rule: 'Visit', id: 1 });
  await post('claim', { rule: 'Visit', id: 1 }, 409);
  await db.exec("UPDATE clinic_queue SET state='Completed'");
  await post('scan');
  assert.equal((await get('quality')).body.findings.length, 2);
  const targets = { wait: 20, chat: 10, revision: 0 };
  await post('targets', targets);
  await post('targets', targets, 409);
  assert.equal((await get('targets')).body.chat_minutes, 10);
  assert.equal((await request(app).get('/actions').expect(200)).body.urgent, 1);
  await db.exec(
    'UPDATE "HealthChat" SET "urgencyAcknowledgedAt"=now(); UPDATE "HealthChat" SET "urgencyRaisedAt"=NULL,"urgencyAcknowledgedAt"=NULL',
  );
  const metrics = await request(app).get('/performance?campus=Manila&days=30').expect(200);
  assert.deepEqual(
    metrics.body.map((row) => row.within),
    [1, 1],
  );
  assert.equal((await get('reviews')).body.length, 2);
  await post('review', { staff: 2, grants: [], decision: 'Confirmed' });
  await post('review', { staff: 1, grants: [], decision: 'Confirmed' }, 400);
  await post('scan', { campus: 'QuezonCity' }, 403);
  await request(app).get('/timeline?patient=20').expect(403);
  assert.equal((await request(app).get('/timeline?patient=10').expect(200)).body.events.length, 3);
  const comparison = await request(app)
    .post('/compare')
    .send({ campus: 'Manila', identifiers: [300, 300, 301] })
    .expect(200);
  assert.deepEqual(comparison.body, { matched: 1, missing: 1, ambiguous: 0, duplicates: 1 });
  admin = false;
  await post('scan', {}, 403);
  await request(app).get('/performance?campus=Manila&days=30').expect(403);
  assert.deepEqual((await request(app).get('/timeline?patient=10').expect(200)).body.events, []);
  console.log(
    'Operations migration, scans, authorizations, review, timeline, targets and performance passed',
  );
}
verify()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
