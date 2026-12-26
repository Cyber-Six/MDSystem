const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const initialRecordApproved = require('./patient-account-eligibility');

test.each([
  ['approved initial and personal records', 'Both', 'Approved', true, 1, 'Approved', true],
  ['medical-only approval', 'Medical', 'Approved', true, 1, 'Approved', false],
  ['pending initial record', 'Both', 'Pending', true, 1, 'Approved', false],
  ['missing medical history', 'Both', 'Approved', false, 1, 'Approved', false],
  ['another patient’s initial record', 'Both', 'Approved', true, 2, 'Approved', false],
  ['unapproved personal information', 'Both', 'Approved', true, 1, 'Pending', false],
])('checks eligibility with %s', (_, scope, status, hasHistory, patientId, personalStatus, expected) => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE "patientUpdateLog" (id INTEGER, "patientId" INTEGER, scope TEXT, status TEXT);
      CREATE TABLE "MedicalHistory" (id INTEGER);
      CREATE TABLE "UsersPersonalLog" (user_id INTEGER, status TEXT);
    `);
    db.prepare('INSERT INTO "patientUpdateLog" VALUES (10, ?, ?, ?)').run(patientId, scope, status);
    if (hasHistory) db.exec('INSERT INTO "MedicalHistory" VALUES (10)');
    db.prepare('INSERT INTO "UsersPersonalLog" VALUES (1, ?)').run(personalStatus);

    const result = db.prepare(`SELECT (${initialRecordApproved}) AS eligible FROM (SELECT 1 AS id) uc`).get();
    expect(Boolean(result.eligible)).toBe(expected);
  } finally {
    db.close();
  }
});
