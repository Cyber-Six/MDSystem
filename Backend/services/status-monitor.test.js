const { EventEmitter } = require('node:events');
const { observe, flush, configuration, record } = require('./status-monitor');
const { stabilize, services, modules } = require('./status-report');

test('reports effective configuration without raw values, secrets or test flags active in production', () => {
  const env = {
    NODE_ENV: 'production',
    JWT_SECRET: 'private',
    DEBUG_BYPASS_OTP: 'true',
    RECAPTCHA_TEST_MODE: 'true',
    CHATBOT_URL: 'private',
    CHATBOT_PROXY_TIMEOUT_MS: 'private',
    MEDIA_PATH: 'private',
  };
  const result = configuration('Patient API', env, 5);
  expect(JSON.stringify(result)).not.toContain('private');
  expect(result.findings.map((f) => f.title)).not.toContain('OTP bypass active');
  expect(
    configuration('Staff API', { ...env, NODE_ENV: 'test' }, 5).findings.some(
      (f) => f.severity === 'Critical',
    ),
  ).toBe(true);
  expect(JSON.stringify(configuration('Staff API', { NODE_ENV: 'private' }, 5))).not.toContain('private');
});
test('groups failures, skips validation and maintenance, and never stores request or error details', async () => {
  const pool = { query: jest.fn() };
  for (const [status, body, maintenance] of [
    [200, { errors: [{ message: 'private', path: ['private'] }] }],
    [200, { errors: [{ message: 'private', path: ['private'] }] }],
    [400, { errors: [{}] }],
    [503, {}, true],
    [500, {}],
    [403, {}],
  ]) {
    const res = Object.assign(new EventEmitter(), {
      statusCode: status,
      json: jest.fn(),
      locals: { plannedMaintenance: maintenance },
    });
    observe({ path: '/appointment/medical/private', body: { secret: 'private' } }, res, () => {});
    res.json(body);
    res.emit('finish');
  }
  record('private', 'UNEXPECTED');
  await flush(pool, 'Staff API');
  const batch = pool.query.mock.calls[0][1][1];
  expect(batch).not.toContain('private');
  expect(JSON.parse(batch).map((row) => [row.code, row.count])).toEqual([
    ['GRAPHQL_FAILURE', 2],
    ['HTTP_FAILURE', 1],
    ['DENIED', 1],
  ]);
});
test('three failures and two successes change availability', () => {
  let value;
  const states = ['Unavailable', 'Unavailable', 'Unavailable', 'Operational', 'Operational'].map((state) => {
    value = stabilize(value, state);
    return value.state;
  });
  expect(states).toEqual(['Degraded', 'Degraded', 'Unavailable', 'Unavailable', 'Operational']);
});
test('stale reports and inactive modules never show healthy', async () => {
  const pool = {
    query: jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ seen: new Date(0), payload: [{ state: 'Operational' }] }] })
      .mockResolvedValueOnce({ rows: [{ module: 'EMR', requests: 20, failures: 1 }] }),
  };
  expect((await services(pool)).items[0].state).toBe('Unknown');
  const { items } = await modules(pool);
  expect(items.find((m) => m.name === 'EMR').state).toBe('Degraded');
  expect(items.find((m) => m.name === 'Email').state).toBe('Unknown');
});
