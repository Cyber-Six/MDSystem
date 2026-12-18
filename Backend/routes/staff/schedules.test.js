jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('../../config/middleware/jwtProtect', () => ({ jwtProtect: () => (req, res, next) => { req.user = { id: 7 }; next(); } }));
jest.mock('../../services/authorization/permit', () => ({ isMedicalAdmin: jest.fn(), permissions: { schedules_allow_view: 'VIEW' }, isMedicalPermitted: jest.fn(async () => ({ permitted: false })) }));

const pool = require('../../config/db');
const { isMedicalAdmin } = require('../../services/authorization/permit');
const express = require('express');
const request = require('supertest');
const app = express().use(express.json()).use('/schedules', require('./schedules'));

beforeEach(() => {
  jest.clearAllMocks();
  isMedicalAdmin.mockResolvedValue(true);
});

test('preview requires schedule viewing, validates bounds and returns counts', async () => {
  isMedicalAdmin.mockResolvedValueOnce(false);
  await request(app).post('/schedules/reminders/preview').expect(403);
  await request(app).post('/schedules/reminders/preview').send({ threshold: 15 }).expect(400);
  await request(app).post('/schedules/chat/preview').expect(400);
  expect(pool.query).not.toHaveBeenCalled();
  pool.query.mockResolvedValueOnce({ rows: [{ matches: 2, sent: 0 }] });
  await request(app).post('/schedules/reminders/preview').send({ threshold: 2 }).expect(200, { matches: 2, sent: 0 });
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE NOT $5'), [2, 'reminders', expect.any(String), 'appointments', true]);
});

test('reject unsupported event jobs and mixed stock timers', async () => {
  for (const job of ['chat','lowStock']) {
    await request(app).post('/schedules').send({ job, enabled: true, stock_event: true,
      pattern: job === 'chat' ? null : '* * * * *' }).expect(400);
  }
});

test('filters the latest executions by task and trigger before limiting results', async () => {
  await request(app).get('/schedules?trigger=unknown').expect(400);
  expect(pool.query).not.toHaveBeenCalled();

  pool.query.mockResolvedValue({ rows: [] });
  await request(app).get('/schedules?job=chat&trigger=event').expect(200);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.stringMatching(/source='Stock change'.*source LIKE 'After %'[\s\S]*LIMIT 100/), ['chat', 'event']);

  jest.clearAllMocks();
  await request(app).get('/schedules').expect(200);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.any(String), [null, null]);
});
