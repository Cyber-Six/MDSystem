const express = require('express');
const request = require('supertest');
jest.mock('../config/db', () => ({ query: jest.fn() }));
jest.mock('../config/middleware/jwtProtect', () => ({
  jwtProtect: () => (req, res, next) => {
    req.user = { id: 1 };
    next();
  },
}));
jest.mock('../config/middleware/activeCredential', () => ({
  checkCredentialsStatus: (req, res, next) => next(),
}));
jest.mock('../services/authorization/permit', () => ({
  permissions: {},
  isMedicalAdmin: jest.fn(),
  getStaffBranch: jest.fn(),
}));
jest.mock('../services/staff-audit', () => ({ recordStaffAction: jest.fn() }));
const permit = require('../services/authorization/permit');
const pool = require('../config/db');
const app = express();
app.use(express.json(), require('./operations'));

test('refuses nonadministrators and foreign campus queries before reading findings', async () => {
  permit.isMedicalAdmin.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  permit.getStaffBranch.mockResolvedValue('Manila');
  await request(app).get('/management?campus=Manila&section=quality').expect(403);
  await request(app).get('/management?campus=QuezonCity&section=quality').expect(403);
  expect(pool.query).not.toHaveBeenCalled();
});

test('invalid directory comparisons never query records', async () => {
  permit.isMedicalAdmin.mockResolvedValue(true);
  permit.getStaffBranch.mockResolvedValue('Manila');
  await request(app)
    .post('/compare')
    .send({ campus: 'Manila', identifiers: ['bad'] })
    .expect(400);
  expect(pool.query).not.toHaveBeenCalled();
});
