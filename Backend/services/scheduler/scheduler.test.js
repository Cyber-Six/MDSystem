jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('../../config/middleware/jwtProtect', () => ({ jwtProtect: () => (req,res,next) => { req.user = { id: 1 }; next(); } }));
jest.mock('../authorization/permit', () => ({ isMedicalAdmin: jest.fn(), permissions: {}, isMedicalPermitted: jest.fn(async () => ({ permitted: false })) }));
const express = require('express');
const request = require('supertest');
const { nextRun } = require('./catalog');
const { isMedicalAdmin } = require('../authorization/permit');
const app = express().use(express.json()).use('/schedules', require('../../routes/staff/schedules'));

test('daily cron uses Manila time and manual mode has no timer', () => {
  expect(nextRun('0 6 * * *', new Date('2026-12-14T20:00:00Z')).toISOString()).toBe('2026-12-14T22:00:00.000Z');
  expect(nextRun(null)).toBeNull();
});
test.each(['* * * * * *','60 * * * *','0 25 * * *','junk'])('reject invalid schedule %s', pattern => {
  expect(() => nextRun(pattern)).toThrow();
});
test('deny non-admin requests before accessing schedules', async () => {
  isMedicalAdmin.mockResolvedValue(false);
  await request(app).get('/schedules').expect(403);
  await request(app).post('/schedules/chat/run').expect(403);
});
test('reject unknown tasks, invalid times and mixed triggers', async () => {
  isMedicalAdmin.mockResolvedValue(true);
  for (const body of [{ job: 'unknown' }, { pattern: 'invalid' }, { parent: 'documents' }]) {
    await request(app).post('/schedules').send({ job: 'chat', pattern: '* * * * *', enabled: true, ...body }).expect(400);
  }
});
