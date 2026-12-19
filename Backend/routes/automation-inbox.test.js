jest.mock('../services/staff-audit', () => ({ withStaffAudit: jest.fn(async (_id, _event, _action, write) => (await write(require('../config/db'))).result), recordExternalStaffAction: jest.fn(), recordStaffAction: jest.fn() }));
jest.mock('../services/patient-audit', () => ({ withPatientAudit: jest.fn(async (_id, _event, _action, write) => (await write(require('../config/db'))).result) }));
jest.mock('../config/db', () => ({ query: jest.fn() }));
jest.mock('../config/middleware/jwtProtect', () => ({ jwtProtect: () => (req, res, next) => { req.user = { id: 7 }; next(); } }));
jest.mock('../config/middleware/activeCredential', () => ({ checkCredentialsStatus: (req, res, next) => next() }));
const pool = require('../config/db');
const express = require('express');
const request = require('supertest');
const inbox = require('./automation-inbox');
const app = express().use(express.json()).use('/staff', inbox('staff')).use('/patient', inbox('patient'));

test.each(['staff','patient'])('inbox scopes changes to the signed-in %s recipient', async portal => {
  pool.query.mockResolvedValue({ rows: [] });
  await request(app).patch('/' + portal).send({ action: 'delete', ids: ['7'] }).expect(400);
  await request(app).patch('/' + portal).send({ action: 'unread', ids: ['auto:3'], userId: 99 }).expect(204);
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('read_at=NULL'), [7,portal,['3']]);
  await request(app).get('/' + portal).expect(200, []);
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining(portal === 'staff' ? 'IS_ADMIN' : 'branch IS NULL'), [7,portal]);
});

