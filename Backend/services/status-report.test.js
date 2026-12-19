const report = require('./status-report');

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
  expect(services.find((s) => s.name === 'SMTP').state).toBe('Unknown');
});
