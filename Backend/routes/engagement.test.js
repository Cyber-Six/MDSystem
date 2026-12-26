const express = require('express');
const request = require('supertest');
jest.mock('../config/db', () => ({ query: jest.fn() }));
jest.mock('../config/query', () => ({ setSystemAuditLog: jest.fn(), connect: jest.fn() }));
jest.mock('../config/middleware/jwtProtect', () => ({
  jwtProtect: role => (req,res,next) => {
    if (req.get('portal') !== role) return res.sendStatus(401);
    req.user = { id: 12 };
    next();
  },
}));
jest.mock('../config/middleware/activeCredential', () => ({
  checkCredentialsStatus: (req,res,next) => req.get('inactive') ? res.sendStatus(403) : next(),
}));
jest.mock('../services/authorization/permit', () => ({
  permissions: { appointment_allow_view_records:'read', appointment_allow_attendance:'write', consultation_allow_view:'consult' },
  getAuthorizedClinicLocations: jest.fn(), isMedicalPermittedPatientBased: jest.fn(), isMedicalAdmin: jest.fn(),
}));
jest.mock('../utils/logger', () => ({ error: jest.fn() }));
const pool = require('../config/db');
const audit = require('../config/query');
const permit = require('../services/authorization/permit');
const { withEnvironment } = require('../test-support/fixtures.cjs');
const engagement = require('./engagement');
const app = express();
app.use(express.json());
app.use('/staff',engagement('medical'));
app.use('/patient',engagement('patient'));
const staff = (path,body) => request(app).post('/staff/' + path).set('portal','medical').send({ clinic:'Arlegui', ...body });
const patient = (path,body) => request(app).post('/patient/' + path).set('portal','patient').send(body);
const task = { id:3,version:1 };
let client, restore;

beforeEach(() => {
  jest.resetAllMocks();
  restore = withEnvironment({ ENGAGEMENT_ENABLED: 'true' });
  permit.getAuthorizedClinicLocations.mockImplementation(async (_,key) => key === 'read' ? ['Arlegui','Casal'] : ['Arlegui']);
  permit.isMedicalPermittedPatientBased.mockResolvedValue(true);
  permit.isMedicalAdmin.mockResolvedValue(false);
  client = { query: jest.fn().mockResolvedValue({ rows: [{ id:3,version:2,due:'2027-01-01' }] }), release: jest.fn() };
  audit.connect.mockResolvedValue(client);
  pool.query.mockResolvedValue({rows:[{id:55}]});
});
afterEach(() => restore());

test('portal, account status, feature and branch gates run before reads',async () => {
  await request(app).get('/patient/mine').set('portal','medical').expect(401);
  await request(app).get('/patient/mine').set('portal','patient').set('inactive','yes').expect(403);
  await staff('inspect',{clinic:'Casal',identifier:321}).expect(403);
  process.env.ENGAGEMENT_ENABLED='false';
  await request(app).get('/patient/mine').set('portal','patient').expect(404);
  expect(pool.query).not.toHaveBeenCalled();
});

test('does not return protected patient data or allow writes',async () => {
  permit.isMedicalPermittedPatientBased.mockResolvedValue(false);
  await staff('inspect',{identifier:321}).expect(403);
  await staff('update',{...task,action:'Claim'}).expect(403);
  expect(audit.connect).not.toHaveBeenCalled();
});

test('rejects bad task sources, dates, actions and ratings',async () => {
  await staff('tasks',{kind:'Follow-up',identifier:321,patient:55,due:'2027-02-29'}).expect(400);
  await staff('tasks',{kind:'Missed visit',identifier:321,patient:55,due:'2027-01-15'}).expect(400);
  await staff('update',{...task,action:'constructor'}).expect(400);
  await patient('feedback',{source:'slot',id:7,rating:6,topic:'Overall'}).expect(400);
  await patient('respond',{...task,response:'Complete'}).expect(400);
  expect(audit.connect).not.toHaveBeenCalled();
});

test('staff history targets the patient and commits with the task change',async () => {
  await staff('update',{...task,action:'Complete'}).expect(200);
  expect(audit.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    client,actorId:12,targetId:55,action:'UPDATE_ENGAGEMENT',
  }));
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
});

test('patient responses use the authenticated owner, never a submitted patient ID',async () => {
  await patient('respond',{...task,patient:55,response:'Acknowledged'}).expect(200);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE engagement_task'),[12,3,'Acknowledged',1]);
  expect(audit.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({actorId:12,targetId:12}));
});

test.each(['staff','patient'])('audit failures roll back %s changes and release the connection',async portal => {
  audit.setSystemAuditLog.mockRejectedValue(new Error('synthetic'));
  const op = portal === 'staff' ? staff('update',{...task,action:'Release'}) :
    patient('feedback',{source:'slot',id:7,rating:4,topic:'Communication'});
  await op.expect(503);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalled();
  expect(audit.setSystemAuditLog.mock.calls[0][0].details).not.toContain('Communication');
});

test('a lost version race produces no activity or audit',async () => {
  client.query.mockResolvedValue({rows:[]});
  await staff('update',{...task,action:'Contact made'}).expect(409);
  expect(audit.setSystemAuditLog).not.toHaveBeenCalled();
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
});
