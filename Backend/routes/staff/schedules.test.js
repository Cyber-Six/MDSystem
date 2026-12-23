jest.mock('../../config/db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../../services/staff-audit', () => ({ recordStaffAction: jest.fn() }));
jest.mock('../../config/middleware/jwtProtect', () => ({ jwtProtect: () => (req, res, next) => { req.user = { id: 7 }; next(); } }));
jest.mock('../../services/authorization/permit', () => ({ isMedicalAdmin: jest.fn(), permissions: { schedules_allow_view: 'VIEW' }, isMedicalPermitted: jest.fn(async () => ({ permitted: false })) }));

const pool = require('../../config/db');
const { isMedicalAdmin, isMedicalPermitted } = require('../../services/authorization/permit');
const express = require('express');
const request = require('supertest');
const app = express().use(express.json()).use('/schedules', require('./schedules'));

beforeEach(() => {
  jest.clearAllMocks();
  isMedicalAdmin.mockResolvedValue(true);
});

test('only admins can enable PDF cleanup and retention must be set first', async () => {
  const path = '/schedules/expired-documents';
  const config = { version: 1, enabled: true, pattern: '0 3 1 * *' };
  isMedicalAdmin.mockResolvedValueOnce(false);
  isMedicalPermitted.mockResolvedValue({ permitted: true, branch: 'Both' });
  await request(app).put(path).send({ ...config, threshold: 3 }).expect(403);
  expect(pool.connect).not.toHaveBeenCalled();
  isMedicalPermitted.mockResolvedValue({ permitted: false });
  const client = { query: jest.fn().mockResolvedValue({ rows: [config] }), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  await request(app).post(path + '/toggle').send(config).expect(400);
  await request(app).put(path).send({ ...config, threshold: 0 }).expect(400);
  await request(app).post(path + '/run').send(config).expect(400);
  await request(app).put(path).send({ ...config, threshold: 3 }).expect(200);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('threshold=$5'),
    ['expired-documents', config.pattern, true, expect.anything(), 3]);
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
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.stringMatching(/source='Stock change'.*source LIKE 'After %'[\s\S]*LIMIT \$8/), ['chat', 'event', true, null, null, null, null, 101]);

  jest.clearAllMocks();
  await request(app).get('/schedules').expect(200);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.any(String), [null, null, true, null, null, null, null, 101]);
});

test.each(['recurring', 'once'])('filters %s history before pagination', async trigger => {
  pool.query.mockResolvedValue({ rows: [] });
  await request(app).get('/schedules?trigger=' + trigger).expect(200);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.stringContaining("$2='" + trigger + "'"),
    [null, trigger, true, null, null, null, null, 101]);
});

test('delegated schedule viewers cannot access account schedules or their history', async () => {
  isMedicalAdmin.mockResolvedValue(false);
  isMedicalPermitted.mockResolvedValue({ permitted: true, branch: 'Both' });
  await request(app).get('/schedules/accounts/candidates').expect(403);
  await request(app).post('/schedules/accounts').send({}).expect(403);
  expect(pool.connect).not.toHaveBeenCalled();
  pool.query.mockResolvedValue({ rows: [] });
  const { body } = await request(app).get('/schedules?job=account-deletion').expect(200);
  expect(body.accountOperations).toEqual({});
  expect(body.classifications['account-deletion']).toBeUndefined();
  expect(pool.query).toHaveBeenNthCalledWith(1, expect.stringContaining('OR s.account_operation IS NULL'), [false]);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.stringContaining('OR s.account_operation IS NULL'), ['account-deletion', null, false, null, null, null, null, 101]);
  isMedicalPermitted.mockResolvedValue({ permitted: false });
});

test('creates distinct date schedules and stores Manila midnight in UTC', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  const payload = {
    operation: 'semester-inactivation', config: { branch: 'Manila', identities: ['Student'] },
    runAt: '2090-09-01T00:00',
  };
  const first = await request(app).post('/schedules/accounts').send(payload).expect(201);
  const second = await request(app).post('/schedules/accounts').send(payload).expect(201);
  expect(first.body.job).not.toBe(second.body.job);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('VALUES ($1,$2,$3,$4,$5,$6,$2,$7)'), [
    first.body.job, payload.operation, { ...payload.config, department: null }, 7, new Date('2090-08-31T16:00:00.000Z'), new Date('2090-08-31T16:00:00.000Z'), null,
  ]);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

test('checks selected patients on save and rejects modifications after claim', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  await request(app).post('/schedules/accounts').send({
    operation: 'account-deletion', config: { ids: [12] }, runAt: '2090-09-01T09:30',
  }).expect(409);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE OF uc'), [[12]]);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO service_schedule'), expect.anything());

  client.query.mockImplementation(async sql => {
    if (sql.includes('SELECT *')) return { rows: [{ version: '2' }] };
    if (sql.includes('SELECT status FROM schedule_run')) return { rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  await request(app).post('/schedules/accounts/account:test/pause').send({ version: '1' }).expect(409);
  await request(app).delete('/schedules/accounts/account:test').send({ version: '2' }).expect(409);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule'), expect.anything());
});

test('copies a paused job for immediate or future execution without changing its timer', async () => {
  const client = { query: jest.fn(async () => ({ rows: [{ version: '1', enabled: false, threshold: 5 }] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  await request(app).delete('/schedules/chat').expect(405);
  await request(app).post('/schedules/email/run').send({ version: 1, immediate: true }).expect(200);
  await request(app).post('/schedules/email/run').send({ version: 1, runAt: '2090-08-01T09:00' }).expect(200);
  const inserts = client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO service_schedule'));
  expect(inserts[0][1]).toEqual([expect.stringMatching(/^email:/), 'email', 5, expect.any(Date), null, 7, 7]);
  expect(inserts[1][1][3]).toEqual(new Date('2090-08-01T01:00:00Z'));
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule'), expect.anything());
});

test('one-time alerts validate their own threshold without editing the timer', async () => {
  const client = { query: jest.fn(async () => ({ rows: [{ version: 1, threshold: 5 }] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  const run = values => request(app).post('/schedules/expiry/run').send({ version: 1, immediate: true, ...values });
  await run({ threshold: 366 }).expect(400);
  await run({ pattern: '0 6 * * *' }).expect(400);
  await run({ threshold: 2 }).expect(200);
  await run({}).expect(200);
  const inserts = client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO service_schedule'));
  expect(inserts.map(([, values]) => values[2])).toEqual([2, 5]);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule'), expect.anything());
});

test('editing an active legacy maintenance window preserves its start', async () => {
  const current = { version: 1, enabled: true, run_at: new Date('2020-01-01'), ends_at: new Date('2090-01-01') };
  const client = { query: jest.fn(async () => ({ rows: [current] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  await request(app).put('/schedules/maintenance').send({ version: 1, endsAt: '2090-08-01T10:00' }).expect(200);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule SET run_at'),
    ['maintenance', current.run_at, new Date('2090-08-01T02:00:00Z'), null, true, 7]);
});

test('maintenance is admin only and requires a positive window', async () => {
  const client = { query: jest.fn(async () => ({ rows: [{ version: 1 }] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  const window = { version: 1, runAt: '2090-08-01T09:00', endsAt: '2090-08-01T08:00' };
  await request(app).put('/schedules/maintenance').send(window).expect(400);
  window.endsAt = '2090-08-01T10:00';
  await request(app).put('/schedules/maintenance').send(window).expect(200);
  isMedicalAdmin.mockResolvedValue(false);
  isMedicalPermitted.mockResolvedValueOnce({ permitted: true, branch: 'Both' });
  await request(app).put('/schedules/maintenance').send(window).expect(403);
});

test.each(['email', 'semester-inactivation'])('edits and cancels a paused %s copy without mutating its timer', async source => {
  const account = source === 'semester-inactivation';
  const job = account ? 'account:fixture' : 'email:fixture';
  const path = '/schedules/' + (account ? 'accounts/' : '') + job;
  const row = { job, source_job: source, account_operation: account ? source : null, version: 2, enabled: false };
  const client = { release: jest.fn(), query: jest.fn(async sql => ({
    rows: sql.includes('SELECT * FROM service_schedule') ? [row] : [], rowCount: 0,
  })) };
  pool.connect.mockResolvedValue(client);
  await request(app).put(path).send({ version: 2, runAt: '2090-10-01T12:00',
    config: { branch: 'Manila', identities: ['Student'] } }).expect(200);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule SET'),
    expect.arrayContaining([job, new Date('2090-10-01T04:00:00Z')]));
  await request(app).delete(path).send({ version: 1 }).expect(409);
  await request(app).delete(path).send({ version: 2 }).expect(200);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('SET deleted=true,enabled=false'), [job]);
});

test('paginates matching runs by ID and includes the entire last Manila day', async () => {
  for (const query of ['from=2026-02-30','to=bad','from=2026-01-02&to=2026-01-01','limit=0','before=-1','status=bad']) {
    await request(app).get('/schedules?' + query).expect(400);
  }
  pool.query.mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: Array.from({length: 11}, (_, i) => ({ id: 20-i })) })
    .mockResolvedValueOnce({ rows: [] });
  const { body } = await request(app).get('/schedules?status=Failed&from=2026-01-01&to=2026-01-02&limit=10&before=21').expect(200);
  expect(body.hasMore).toBe(true);
  expect(body.runs).toHaveLength(10);
  expect(pool.query).toHaveBeenNthCalledWith(2, expect.stringContaining("($6::date + 1)::timestamp AT TIME ZONE 'Asia/Manila'"),
    [null,null,true,'Failed','2026-01-01','2026-01-02','21',11]);
});

test('blocks one-time reminders and allows cancellation of earlier copies', async () => {
  const row = { version: 1 };
  const client = { query: jest.fn(async sql => ({ rows: sql.includes('SELECT * FROM service_schedule') ? [row] : [] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  await request(app).post('/schedules/reminders/run').send({ version: 1, immediate: true }).expect(400);
  row.source_job = 'reminders';
  await request(app).post('/schedules/reminders:old/toggle').send({ version: 1, enabled: true }).expect(400);
  await request(app).delete('/schedules/reminders:old').send({ version: 1 }).expect(200);
});

test('classifies actions and flags incompatible legacy schedules', async () => {
  pool.query.mockResolvedValueOnce({ rows: [
    { job: 'semester-inactivation', pattern: '0 6 * * 1' },
    { job: 'chat:old', source_job: 'chat', run_at: new Date() },
    { job: 'maintenance', enabled: false },
  ] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
  const { body } = await request(app).get('/schedules').expect(200);
  expect(body.classifications.inventory).toEqual({ category: 'Inventory', mode: 'both' });
  expect(body.classifications.maintenance.mode).toBe('once');
  expect(body.schedules.map(row => Boolean(row.blocked))).toEqual([true, true, false]);
});

test.each([
  ['semester-inactivation', { branch: 'Manila', identities: ['Student'] }, { pattern: '0 6 * * *' }],
  ['account-deletion', { ids: [12] }, { pattern: '0 6 * * *' }],
  ['account-deletion', { inactiveMonths: 12, noLoginMonths: 12 }, { immediate: true }],
])('rejects unsupported timing for %s at preview and save', async (operation, config, timing) => {
  const payload = { operation, config, ...timing, version: 1 };
  await request(app).post('/schedules/accounts/preview/' + operation).send(payload).expect(400);
  const client = { query: jest.fn(async sql => ({ rows: timing.pattern && sql.includes('SELECT * FROM service_schedule')
    ? [{ version: 1, account_operation: operation }] : [] })), release: jest.fn() };
  pool.connect.mockResolvedValue(client);
  const path = '/schedules/accounts';
  await (timing.pattern ? request(app).put(path + '/' + operation) : request(app).post(path)).send(payload).expect(409);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('UPDATE service_schedule'), expect.anything());
});
