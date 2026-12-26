const express = require('express');
const request = require('supertest');
jest.mock('../config/db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../config/query', () => ({ setSystemAuditLog: jest.fn() }));
jest.mock('../config/middleware/jwtProtect', () => ({
  jwtProtect: role => (req, res, next) => {
    if (req.get('portal') !== role) return res.sendStatus(401);
    req.user = { id: 101 };
    next();
  },
}));
jest.mock('../config/middleware/activeCredential', () => ({
  checkCredentialsStatus: (req, res, next) => req.get('inactive') ? res.sendStatus(403) : next(),
}));
jest.mock('../services/authorization/permit', () => ({
  permissions: { appointment_allow_view_records: 'read', appointment_allow_attendance: 'write' },
  getAuthorizedClinicLocations: jest.fn(), isMedicalPermittedPatientBased: jest.fn(),
}));
jest.mock('../utils/logger', () => ({ error: jest.fn(), warn: jest.fn() }));
jest.mock('../config/sockets', () => ({ getIO: jest.fn() }));
jest.mock('../config/sockets/socket-emitter', () => ({ notifyUser: jest.fn() }));
const { notifyUser } = require('../config/sockets/socket-emitter');
const pool = require('../config/db');
const permit = require('../services/authorization/permit');
const { setSystemAuditLog } = require('../config/query');
const route = require('./clinic-queue');
const app = express();
app.use(express.json());
app.use('/staff', route('medical'));
app.use('/patient', route('patient'));
const input = { clinic: 'Arlegui', lane: 'Dental', identifier: 123 };
const post = (body, path = 'issue') => request(app).post('/staff/' + path).set('portal', 'medical').send(body);
let client, io;

beforeEach(() => {
  jest.resetAllMocks();
  permit.getAuthorizedClinicLocations.mockImplementation(async (_, key) => key === 'read' ? ['Arlegui', 'Casal'] : ['Arlegui']);
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  io = { to: jest.fn().mockReturnThis(), emit: jest.fn() };
  require('../config/sockets').getIO.mockReturnValue(io);
});

test('portal, active credential and clinic intersection restrict access', async () => {
  await request(app).get('/patient/mine').set('portal','medical').expect(401);
  await request(app).get('/patient/mine').set('portal','patient').set('inactive','1').expect(403);
  await request(app).get('/staff/config').set('portal','medical').expect(200).expect(r => expect(r.body.clinics).toEqual(['Arlegui']));
  await post({ ...input, clinic: 'Casal' }).expect(403);
  await post({ ...input, priority: 'yes' }).expect(400);
  expect(pool.query).not.toHaveBeenCalled();
});

test('patient reads use authenticated owner and exclude staff fields', async () => {
  pool.query.mockResolvedValue({ rows: [{ ...input, number: 7, state: 'Waiting', ahead: 2, patient: 101 }] });
  const { body } = await request(app).get('/patient/mine?patient=202').set('portal','patient').expect(200);
  expect(pool.query).toHaveBeenCalledWith(expect.any(String), [101]);
  expect(body.visit).toEqual({ ticket: 'D-007', clinic: 'Arlegui', lane: 'Dental', state: 'Waiting', ahead: 2, estimate: 20 });
});

test('protected patients cannot be added or moved', async () => {
  pool.query.mockResolvedValue({ rows: [{ id: 4, patient: 4, state: 'Waiting' }] });
  permit.isMedicalPermittedPatientBased.mockResolvedValue(false);
  await post(input).expect(403);
  await post({ ...input, version: 1, id: 1, state: 'Called' }, 'transition').expect(403);
  expect(pool.connect).not.toHaveBeenCalled();
});

test('completing a linked ticket locks the appointment first and notifies after commit', async () => {
  const row = { ...input, id: 5, slot: 9, number: 1, patient: 4, state: 'Completed', version: 2 };
  pool.query.mockResolvedValue({ rows: [{ patient: 4, slot: 9, state: 'Consultation' }] });
  client.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ id: 9 }] })
    .mockResolvedValueOnce({ rows: [row] });
  await post({ ...input, id: 5, version: 1, state: 'Completed' }, 'transition').expect(200);
  expect(client.query).toHaveBeenNthCalledWith(2, expect.stringMatching(/patientSlot[\s\S]*FOR UPDATE/), [9, 4]);
  expect(client.query).toHaveBeenNthCalledWith(3, expect.stringContaining('UPDATE clinic_queue'), [5, 1, 'Completed']);
  expect(client.query).toHaveBeenNthCalledWith(4, expect.stringContaining('UPDATE "patientSlot"'), [9, 101]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(notifyUser).toHaveBeenCalledWith(4, 'appointment:responded', { slotId: 9, status: 'Completed' }, expect.any(Object));
});

test('a stale linked ticket rolls back before updating the appointment', async () => {
  pool.query.mockResolvedValue({ rows: [{ patient: 4, slot: 9, state: 'Consultation' }] });
  client.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ id: 9 }] });
  await post({ ...input, id: 5, version: 1, state: 'Completed' }, 'transition').expect(409);
  expect(client.query).toHaveBeenCalledTimes(4);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(notifyUser).not.toHaveBeenCalled();
});

test('stale or illegal transitions return conflict without writing', async () => {
  pool.query.mockResolvedValue({ rows: [{ patient: 4, state: 'Waiting' }] });
  await post({ ...input, version: 1, id: 1, state: 'Completed' }, 'transition').expect(409);
  await post({ ...input, version: 1, id: 1, state: 'Called' }, 'transition').expect(409);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(io.emit).not.toHaveBeenCalled();
});

test.each([true, false])('audit and ticket commit atomically, audit failure=%s', async fail => {
  pool.query.mockResolvedValue({ rows: [{ id: 4 }] });
  client.query.mockResolvedValue({ rows: [{ id: 5, clinic: 'Arlegui', lane: 'Dental', number: 1, patient: 4, state: 'Waiting' }] });
  if (fail) setSystemAuditLog.mockRejectedValue(new Error('fixture'));
  await post(input).expect(fail ? 503 : 200);
  expect(setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, targetId: 4, actorId: 101 }));
  expect(client.query).toHaveBeenLastCalledWith(fail ? 'ROLLBACK' : 'COMMIT');
  expect(client.release).toHaveBeenCalled();
  expect(io.emit).toHaveBeenCalledTimes(fail ? 0 : 1);
  if (!fail) {
    expect(io.to).toHaveBeenCalledWith('branch:Arlegui:appointments');
    expect(io.to).toHaveBeenCalledWith('user:4');
    expect(io.emit).toHaveBeenCalledWith('clinic-queue:changed', {});
  }
});
