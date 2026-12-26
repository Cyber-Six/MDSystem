const { requestContext, emailContext, currentContext } = require('./log-context');
test('concurrent requests retain separate identifiers through asynchronous work and email jobs', async () => {
  const scopes = await Promise.all(['patient', 'staff'].map(service =>
    requestContext(service)({}, { setHeader: jest.fn(), once: jest.fn() }, async () => {
      await Promise.resolve();
      const scope = currentContext();
      expect(scope.service).toBe(service);
      emailContext({ id: '34', data: scope }, () =>
        expect(currentContext()).toEqual({ service: 'email-worker', requestId: scope.requestId, jobId: '34' }));
      return scope;
    })));
  expect(scopes[0].requestId).not.toEqual(scopes[1].requestId);
  expect(currentContext()).toEqual({});
});
test('legacy and malformed jobs cannot inject metadata', () => {
  emailContext({ id: 'bad', data: { requestId: 'bad' } }, () =>
    expect(currentContext()).toEqual({ service: 'email-worker' }));
});

test('login references require a separate key and distinguish sessions without exposing anchors', () => {
  const { authenticatedSession } = require('./log-context');
  const restore = require('../test-support/fixtures.cjs').withEnvironment({ LOG_CORRELATION_KEY: undefined });
  function reference(sid) {
    return requestContext('staff')({}, { setHeader: jest.fn(), once: jest.fn() }, () => {
      authenticatedSession({ role: 'medical', sid });
      return currentContext().loginRef;
    });
  }
  try {
    expect(reference('fixture-1')).toBeUndefined();
    process.env.LOG_CORRELATION_KEY = 'x'.repeat(32);
    expect(reference('fixture-1')).toMatch(/^[0-9a-f]{32}$/);
    expect(reference('fixture-1')).toBe(reference('fixture-1'));
    expect(reference('fixture-1')).not.toBe(reference('fixture-2'));
    expect(reference(undefined)).toBeUndefined();
  } finally { restore(); }
});
