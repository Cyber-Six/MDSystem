const report = require('./status-report');

test('current API configuration overrides idle chatbot in an older activity snapshot', async () => {
  const seen = new Date();
  const pool = { query: jest.fn()
    .mockResolvedValueOnce({ rows: [{ seen, payload: { items: [{ name: 'Chatbot', state: 'Idle' }] } }] })
    .mockResolvedValueOnce({ rows: ['Staff API', 'Patient API'].map((source) => ({
      source, seen, payload: { settings: [{ name: 'Chatbot', state: 'Missing' }] },
    })) }),
  };
  expect((await report.modules(pool)).items[0].state).toBe('Not configured');
});

test('runtime findings show evidence at the threshold and isolate missing heartbeats', async () => {
  const seen = new Date();
  const row = { source: 'Staff API', module: 'Authentication', seen, first: seen };
  const pool = { query: jest.fn(async (sql) => {
    if (sql.includes('code=ANY')) return { rows: [
      { ...row, code: 'DENIED', count: 10 },
      { ...row, code: 'THROTTLED', count: 4 },
      { ...row, code: 'STACK_EXPOSED', count: 1 },
      { ...row, code: 'UNEXPECTED', count: 3 },
      { ...row, module: 'EMR', code: 'DENIED', count: 9 },
    ] };
    return { rows: [] };
  }) };
  const { items } = await report.security(pool);
  const alerts = items.filter((item) => item.evidence);
  expect(alerts).toHaveLength(3);
  expect(alerts[0]).toMatchObject({ severity: 'High', owasp: 'A02' });
  expect(alerts[1]).toMatchObject({ owasp: 'A10' });
  expect(alerts[2]).toMatchObject({ ...row, owasp: 'A07', evidence: expect.stringContaining('10 events') });
  expect(items.filter((item) => item.owasp === 'A09')).toHaveLength(4);
});

function fakePool(percent = 30) {
  const records = ['Staff API', 'Patient API', 'Email worker', 'Scheduler'].map((source) => ({
    source,
    seen: new Date(),
    payload: {
      database: { latency: 2 },
      redis: { latency: 2 },
      connections: 1,
      uptime: 90,
      storage: { percent, bytes: 1000 },
      settings: [{ name: 'Runtime', value: source === 'Patient API' ? 'test' : 'production' }],
      findings: [],
    },
  }));
  let health;
  return {
    query: jest.fn(async (sql, params) => {
      if (sql.includes('WHERE source=ANY')) return { rows: records };
      if (sql.includes('AS heartbeat')) return { rows: [{ heartbeat: new Date(), overdue: 0 }] };
      if (sql.includes("VALUES ('Health'")) health = { seen: new Date(), payload: JSON.parse(params[0]) };
      if (sql.includes("WHERE source='Health'")) return { rows: [health] };
      return { rows: [] };
    }),
  };
}
test.each([
  [79, 'Operational'],
  [80, 'Warning'],
  [95, 'Degraded'],
])('storage at %i percent is %s', async (percent, state) => {
  const pool = fakePool(percent);
  await report.track(pool, new Map());
  expect((await report.services(pool)).items.find((s) => s.name === 'Media storage').state).toBe(state);
  const overview = await report.overview(pool, {});
  expect(overview.state).toBe(percent < 80 ? 'Operational' : 'Degraded');
  expect(overview).not.toHaveProperty('trend');
});
test('compares settings without returning security metadata', async () => {
  const result = await report.environment(fakePool());
  expect(result.items.every((s) => s.settings[0].inconsistent)).toBe(true);
  expect(result.items[0]).not.toHaveProperty('findings');
});
test('no fabricated activity for unobserved integrations', async () => {
  const pool = fakePool();
  await report.track(pool, new Map());
  const services = (await report.services(pool)).items;
  expect(services.find((s) => s.name === 'SMTP').state).toBe('Idle');
});

test('module activity uses live readings until the scheduler saves a snapshot', async () => {
  const seen = new Date('2026-12-19T08:00:00Z');
  let snapshot;
  const pool = {
    query: jest.fn(async (sql, params) => {
      if (sql.includes("WHERE source='Module Activity'")) return { rows: snapshot ? [snapshot] : [] };
      if (sql.includes('INSERT INTO status_snapshot')) snapshot = { seen, payload: JSON.parse(params[0]) };
      return { rows: [] };
    }),
  };
  const live = await report.modules(pool);
  expect(live).toMatchObject({ scheduled: false, seen: expect.any(Date) });
  expect(live.items.find((row) => row.name === 'Notifications').state).toBe('Idle');
  await expect(report.captureModuleActivity(pool)).resolves.toBe(live.items.length);
  await expect(report.modules(pool)).resolves.toEqual({ items: live.items, scheduled: true, seen });
});
