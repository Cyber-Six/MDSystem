jest.mock('../../utils/logger.js', () => ({ error: jest.fn() }));
jest.mock('node-fetch', () => jest.fn());

const fetch = require('node-fetch');
const { isRecaptchaRequired, verifyRecaptcha } = require('./recaptcha');

const env = process.env;
beforeEach(() => {
  jest.resetAllMocks();
  process.env = { NODE_ENV: 'test', RECAPTCHA_SECRET_KEY: 'synthetic-key' };
});
afterEach(() => { process.env = env; });

test('requires a configured key and restricts test mode to NODE_ENV=test', () => {
  expect(isRecaptchaRequired()).toBe(true);
  process.env.RECAPTCHA_TEST_MODE = 'true';
  expect(isRecaptchaRequired()).toBe(false);
  process.env.NODE_ENV = 'production';
  expect(isRecaptchaRequired()).toBe(true);
  delete process.env.RECAPTCHA_SECRET_KEY;
  expect(isRecaptchaRequired()).toBe(false);
});

test('requires a nonempty token and configured key before calling Google', async () => {
  for (const token of [null, 12, '', ' ']) {
    await expect(verifyRecaptcha(token)).resolves.toBe(false);
  }
  delete process.env.RECAPTCHA_SECRET_KEY;
  await expect(verifyRecaptcha('synthetic-token')).resolves.toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

test('posts form-encoded credentials and checks the configured hostnames', async () => {
  process.env.RECAPTCHA_ALLOWED_HOSTNAMES = 'portal.example.test, staff.example.test';
  const result = hostname => ({ ok: true, json: async () => ({ success: true, hostname }) });
  fetch.mockResolvedValueOnce(result('staff.example.test')).mockResolvedValueOnce(result('other.example.test'));

  await expect(verifyRecaptcha('synthetic+token')).resolves.toBe(true);
  await expect(verifyRecaptcha('synthetic-token')).resolves.toBe(false);
  expect(fetch).toHaveBeenCalledWith('https://www.google.com/recaptcha/api/siteverify', expect.objectContaining({
    method: 'POST',
    timeout: 5000,
  }));
  const [, { body }] = fetch.mock.calls[0];
  expect(body.toString()).toBe('secret=synthetic-key&response=synthetic%2Btoken');
});

test('rejects unsuccessful responses, expired tokens and provider failures', async () => {
  fetch.mockResolvedValueOnce({ ok: false });
  fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ success: false, 'error-codes': ['timeout-or-duplicate'] }) });
  fetch.mockRejectedValueOnce(new Error('network unavailable'));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await expect(verifyRecaptcha('synthetic-token')).resolves.toBe(false);
  }
});
