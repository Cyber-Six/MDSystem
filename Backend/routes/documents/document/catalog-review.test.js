jest.mock('../../../config/query.js', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../config/db.js', () => ({ query: jest.fn() }));
jest.mock('../../../services/patient-audit', () => ({ recordPatientAction: jest.fn() }));
jest.mock('../../../config/middleware/jwtProtect.js', () => ({ jwtProtect: jest.fn(() => (req, res, next) => next()) }));
jest.mock('../../../config/middleware/activeCredential.js', () => ({ checkCredentialsStatus: (req, res, next) => next() }));

const express = require('express');
const { connect, setSystemAuditLog } = require('../../../config/query.js');
const { recordPatientAction } = require('../../../services/patient-audit');
const { patientRoutes, staffRoutes, compatible } = require('./catalog-review');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const handler = (router, path, method) => router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
let client;
beforeEach(() => {
  jest.clearAllMocks();
  client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  connect.mockResolvedValue(client);
});

test('patient catalog requests normalize names and commit the audit with the request', async () => {
  const router = express.Router();
  patientRoutes(router);
  client.query.mockImplementation(async sql => sql.includes('INSERT INTO catalog_review') ? { rows: [{ id: 42 }] } : { rows: [] });
  const res = response();
  await handler(router, '/catalog-requests', 'post')({ user: { id: 7 }, body: { kind: 'programs', name: '  Computer   Science ' } }, res);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO catalog_review'), ['programs', 'student_programs', 'Computer Science', 7]);
  expect(recordPatientAction).toHaveBeenCalledWith(7, 'RECORD_REQUEST', 'REQUEST_CATALOG_ENTRY', { requestId: 42 }, client);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
  expect(res.json).toHaveBeenCalledWith({ success: true });
});

test('staff review denies missing permission and rolls back', async () => {
  const router = express.Router();
  staffRoutes(router, { programs: {} }, jest.fn().mockResolvedValue(false));
  const res = response();
  await handler(router, '/service-catalogs/:kind/reviews', 'post')({ user: { id: 9 }, params: { kind: 'programs' }, body: { reviewId: 1, action: 'reject' } }, res);
  expect(res.status).toHaveBeenCalledWith(403);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(setSystemAuditLog).not.toHaveBeenCalled();
  expect(client.release).toHaveBeenCalled();
});

test('formatting variants must retain meaningful characters and category', () => {
  const source = { id: 1, name: 'Test-name 10mg', category: 'A' };
  expect(compatible(source, { id: 2, name: 'test name 10mg', category: 'A', active: true })).toBe(true);
  expect(compatible(source, { id: 2, name: 'test name 20mg', category: 'A', active: true })).toBe(false);
  expect(compatible(source, { id: 2, name: 'test name 10mg', category: 'B', active: true })).toBe(false);
});

