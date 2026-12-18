jest.mock('../../config/db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../../services/staff-audit', () => ({ recordStaffAction: jest.fn() }));
jest.mock('../../services/scheduler/account-operations', () => ({
  normalizeConfig: jest.fn((operation, config) => config),
  parseManilaDate: jest.fn(),
  previewInactivation: jest.fn().mockResolvedValue({ scopedCount: 4, willUpdateCount: 3 }),
  searchCandidates: jest.fn(),
  selectedCandidates: jest.fn(),
  eligibleSelection: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const operations = require('../../services/scheduler/account-operations');
const router = require('./account-schedules');
const app = express().use(express.json()).use('/accounts', (req, res, next) => {
  req.scheduleAdmin = req.get('x-admin') === 'yes';
  next();
}, router);

test('requires a medical administrator before account schedule access', async () => {
  await request(app).get('/accounts/candidates').expect(403);
  expect(operations.searchCandidates).not.toHaveBeenCalled();
});

test('previews scoped inactivation for an administrator', async () => {
  const config = { branch: 'Manila', identities: ['Student'] };
  await request(app).post('/accounts/preview/semester-inactivation')
    .set('x-admin', 'yes').send({ config, runAt: '2090-01-01T09:00' })
    .expect(200, { scopedCount: 4, willUpdateCount: 3 });
  expect(operations.normalizeConfig).toHaveBeenCalledWith('semester-inactivation', config);
  expect(operations.parseManilaDate).toHaveBeenCalledWith('2090-01-01T09:00');
});

test('rejects malformed candidate pagination', async () => {
  await request(app).get('/accounts/candidates?offset=-1').set('x-admin', 'yes').expect(400);
});

test('account jobs cannot be deleted', async () => {
  await request(app).delete('/accounts/semester-inactivation').set('x-admin','yes').expect(405);
});
