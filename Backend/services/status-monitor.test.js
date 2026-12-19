const { EventEmitter } = require('node:events');
const { observe, flush, configuration, record } = require('./status-monitor');
const { stabilize, services, modules } = require('./status-report');

test('captures response risks and GraphQL denials without retaining response contents', async () => {
  const pool = { query: jest.fn() };
  for (const code of ['FORBIDDEN', 'UNAUTHENTICATED', 'INTERNAL_SERVER_ERROR']) {
    const internal = code === 'INTERNAL_SERVER_ERROR';
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200, json: jest.fn(), getHeader: () => internal ? undefined : 'nosniff',
    });
    observe({ path: '/appointment/medical' }, res, () => {});
    res.json({ errors: [{ path: ['private'], extensions: { code, stacktrace: internal ? ['private'] : [] } }] });
    res.emit('finish');
  }
  await flush(pool, 'Staff API');
  const batch = pool.query.mock.calls[0][1][1];
  expect(batch).not.toContain('private');
  expect(JSON.parse(batch).map(({ code, count }) => [code, count])).toEqual([
    ['DENIED', 2], ['MISSING_NOSNIFF', 1], ['STACK_EXPOSED', 1], ['GRAPHQL_FAILURE', 1],
  ]);
});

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
      .mockResolvedValueOnce({ rows: [] }) // No scheduled module snapshot yet.
      .mockResolvedValueOnce({ rows: [
        { module: 'EMR', requests: 20, failures: 1 },
        { module: 'Appointments', requests: 1, failures: 0, success: new Date() },
      ] })
      .mockResolvedValueOnce({ rows: [] }),
  };
  expect((await services(pool)).items[0].state).toBe('Unknown');
  const { items } = await modules(pool);
  expect(items.find((m) => m.name === 'EMR').state).toBe('Degraded');
  expect(items.find((m) => m.name === 'Email').state).toBe('Idle');
  expect(items.find((m) => m.name === 'Appointments').state).toBe('Operational');
});
