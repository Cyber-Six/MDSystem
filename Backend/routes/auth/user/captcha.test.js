jest.mock('../../../config/middleware/ratelimiter.js', () => ({
  portalBasedIpRateLimiter: jest.fn(() => (_req, _res, next) => next()),
}));
jest.mock('../../../services/auth/recaptcha.js', () => ({ isRecaptchaRequired: jest.fn() }));

const express = require('express');
const request = require('supertest');
const captcha = require('./captcha');
const { isRecaptchaRequired } = require('../../../services/auth/recaptcha');
const { withEnvironment } = require('../../../test-support/fixtures.cjs');

test.each([true, false])('reports whether the backend requires a challenge (%s)', async required => {
  const app = express();
  app.use('/auth/captcha', captcha);
  isRecaptchaRequired.mockReturnValueOnce(required);
  await request(app).get('/auth/captcha/status').expect('Cache-Control', 'no-store').expect(200, { required });
});

test('returns a non-cacheable challenge page only when configured', async () => {
  const restore = withEnvironment({ RECAPTCHA_SITE_KEY: 'synthetic-key' });
  try {
    const app = express();
    app.use('/auth/captcha', captcha);
    isRecaptchaRequired.mockReturnValueOnce(false).mockReturnValueOnce(true);
    await request(app).get('/auth/captcha').expect(503);
    const response = await request(app).get('/auth/captcha').expect(200).expect('Cache-Control', 'no-store');
    expect(response.text).toContain('data-sitekey="synthetic-key"');
  } finally {
    restore();
  }
});
