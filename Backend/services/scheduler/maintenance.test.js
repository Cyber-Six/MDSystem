jest.mock('../../config/db', () => ({ query: jest.fn() }));
const pool = require('../../config/db');
const { patientGate, protectSockets } = require('./maintenance');
const request = require('supertest');
const app = require('express')().use(patientGate).use((req,res) => res.sendStatus(200));

test('returns a maintenance page or 503 and leaves status available until reopening', async () => {
  const until = new Date('2090-01-01T12:00:00Z');
  pool.query.mockResolvedValue({ rows: [{ until }] });
  await request(app).get('/').set('Accept','text/html').expect(503,/Downtime Maintenance/);
  await request(app).post('/graphql').expect(503, { error: 'PATIENT_MAINTENANCE', until: until.toISOString() });
  await request(app).get('/info/maintenance').expect(200, { until: until.toISOString() });
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('run_at<=now() AND ends_at>now()'));
  pool.query.mockResolvedValue({ rows: [{ until: null }] });
  await request(app).get('/').expect(200);
});

test('disconnects patients and denies new connections during downtime', async () => {
  jest.useFakeTimers();
  try {
    const disconnectSockets = jest.fn();
    const io = { use: jest.fn(), local: { in: jest.fn(() => ({ disconnectSockets })) }, httpServer: { once: jest.fn() } };
    pool.query.mockResolvedValue({ rows: [{ until: new Date() }] });
    protectSockets(io);
    const next = jest.fn();
    await io.use.mock.calls[0][0]({ userRole: 'patient' }, next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
    await jest.advanceTimersByTimeAsync(3000);
    expect(io.local.in).toHaveBeenCalledWith('role:patient');
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  } finally { jest.useRealTimers(); }
});
