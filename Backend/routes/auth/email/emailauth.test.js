const mockRouter = { post: jest.fn() };
jest.mock('express', () => ({ Router: () => mockRouter }));
jest.mock('../../../utils/validator.js', () => ({ isValidEmail: jest.fn(value => value === 'user@tip.edu.ph') }));
jest.mock('../../../config/middleware/ratelimiter.js', () => ({ portalBasedIpRateLimiter: jest.fn(() => 'limiter') }));
jest.mock('../../../config/redis.js', () => ({ verifyOTP: jest.fn(), getOTPFailureCount: jest.fn(), getOTPLockoutTTL: jest.fn(), createVerificationSession: jest.fn(), getVerificationSession: jest.fn(), rateLimitEmailCooldown: jest.fn(), rateLimitEmailCooldownTTL: jest.fn(), rateLimitEmailAttempts: jest.fn(), deleteEmailCooldown: jest.fn(), deleteEmailAttempts: jest.fn(), update2FAInSession: jest.fn() }));
jest.mock('../../../config/data/matrix.js', () => ({ rateLimitMatrix: { PatientAuthentication: { emailCooldown_2fa: 1, emailCooldown_emailv: 2, emailAttemptMax_2fa: 3, emailAttemptMax_emailv: 4, penaltyCooldown_resetpw: 5 }, staffAuthentication: { emailCooldown_2fa: 6, emailCooldown_emailv: 7, emailAttemptMax_2fa: 8, emailAttemptMax_emailv: 9, penaltyCooldown_resetpw: 10 } } }));
jest.mock('../../../services/auth/recaptcha.js', () => ({ isRecaptchaRequired: jest.fn(), verifyRecaptcha: jest.fn() }));
jest.mock('../../../services/email/emailservice.js', () => ({ enqueueEmailVerification: jest.fn(), enqueueEmail2FA: jest.fn() }));
jest.mock('../../../utils/portal.js', () => ({ detectPortalFromSubdomain: jest.fn(() => 'patient') }));
require('./emailauth');
const redis = require('../../../config/redis.js'); const emails = require('../../../services/email/emailservice.js'); const captcha = require('../../../services/auth/recaptcha.js'); const portal = require('../../../utils/portal.js');
const [send, verify] = mockRouter.post.mock.calls.map(call => call[2]);
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
beforeEach(() => { jest.clearAllMocks(); captcha.isRecaptchaRequired.mockReturnValue(false); redis.getVerificationSession.mockResolvedValue({ email: 'user@tip.edu.ph', user_exists: 'true', account_type: 'patient' }); redis.update2FAInSession.mockResolvedValue(true); portal.detectPortalFromSubdomain.mockReturnValue('patient'); redis.rateLimitEmailCooldown.mockResolvedValue(false); redis.rateLimitEmailCooldownTTL.mockResolvedValue(2); redis.rateLimitEmailAttempts.mockResolvedValue(false); redis.verifyOTP.mockResolvedValue(true); });

test('validates OTP sending purpose, email, captcha requirement, and institutional address', async () => {
  for (const [body, purpose, error] of [[{}, 'other', 'INVALID_PERFORM_ACTION'], [{}, 'verification', 'MISSING_FIELDS'], [{ email: 'bad@domain.com', recaptchaToken: 'x' }, 'verification', 'INVALID_INSTITUTION_EMAIL']]) {
    const res = response(); await send({ body, params: { purpose } }, res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error }));
  }
});

test('does not send a login code without a pending session for the portal and email', async () => {
  const email = 'user@tip.edu.ph';
  redis.getVerificationSession.mockResolvedValueOnce({ email, user_exists: 'true', account_type: 'medical' });
  for (const body of [{ email }, { email, verificationKey: 'other-portal' }]) {
    const res = response();
    await send({ body, params: { purpose: '2fa' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  }
  expect(emails.enqueueEmail2FA).not.toHaveBeenCalled();
});

test('sends verification and 2FA messages after cooldown and attempt checks', async () => {
  let res = response(); await send({ body: { email: 'user@tip.edu.ph', recaptchaToken: 'token' }, params: { purpose: 'verification' } }, res);
  expect(emails.enqueueEmailVerification).toHaveBeenCalledWith('user@tip.edu.ph'); expect(captcha.verifyRecaptcha).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(200);
  expect(redis.rateLimitEmailCooldown).toHaveBeenCalledWith('user@tip.edu.ph', 'patient', 'verification', 30);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ retryAfterSeconds: 2 }));
  res = response(); await send({ body: { email: 'user@tip.edu.ph', verificationKey: '2fa-key' }, params: { purpose: '2FA' } }, res);
  expect(emails.enqueueEmail2FA).toHaveBeenCalledWith('user@tip.edu.ph', 'patient'); expect(redis.rateLimitEmailCooldown).toHaveBeenLastCalledWith('user@tip.edu.ph', 'patient', '2fa', 30);
});

test('uses staff rate limits and sends staff 2FA through the staff portal', async () => {
  portal.detectPortalFromSubdomain.mockReturnValue('staff');
  redis.getVerificationSession.mockResolvedValueOnce({ email: 'user@tip.edu.ph', user_exists: 'true', account_type: 'staff' });
  const res = response();
  await send({ body: { email: 'user@tip.edu.ph', verificationKey: '2fa-key' }, params: { purpose: '2fa' } }, res);
  expect(redis.rateLimitEmailCooldown).toHaveBeenCalledWith('user@tip.edu.ph', 'staff', '2fa', 30);
  expect(redis.rateLimitEmailAttempts).toHaveBeenCalledWith('user@tip.edu.ph', 'staff', '2fa', 8, 10);
  expect(emails.enqueueEmail2FA).toHaveBeenCalledWith('user@tip.edu.ph', 'staff');
});

test('enforces CAPTCHA in production mode and blocks cooldown or excessive attempts', async () => {
  const freshRedis = redis; const freshCaptcha = captcha; const sendHandler = send;
  freshCaptcha.isRecaptchaRequired.mockReturnValue(true);
  freshCaptcha.verifyRecaptcha.mockResolvedValue(false);
  let res = response(); await sendHandler({ body: { email: 'user@tip.edu.ph' }, params: { purpose: 'verification' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'RECAPTCHA_REQUIRED' }));
  res = response(); await sendHandler({ body: { email: 'user@tip.edu.ph', recaptchaToken: 'bad' }, params: { purpose: 'verification' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_RECAPTCHA' }));
  freshCaptcha.verifyRecaptcha.mockResolvedValue(true); freshRedis.rateLimitEmailCooldown.mockResolvedValueOnce(true);
  freshRedis.rateLimitEmailCooldownTTL.mockResolvedValueOnce(19);
  res = response(); await sendHandler({ body: { email: 'user@tip.edu.ph', recaptchaToken: 'ok' }, params: { purpose: 'verification' } }, res);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'EMAIL_COOLDOWN_ACTIVE', retryAfterSeconds: 19 }));
  freshRedis.rateLimitEmailCooldown.mockResolvedValue(false); freshRedis.rateLimitEmailAttempts.mockResolvedValueOnce(true);
  res = response(); await sendHandler({ body: { email: 'user@tip.edu.ph', recaptchaToken: 'ok' }, params: { purpose: 'verification' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'EMAIL_ATTEMPT_LIMIT_REACHED' }));
});

test('validates OTP submission and requires verification key for two-factor confirmation', async () => {
  for (const [body, purpose, error] of [[{}, 'other', 'INVALID_PERFORM_ACTION'], [{}, 'verification', 'MISSING_FIELDS'], [{ email: 'user@tip.edu.ph', otp: '1' }, '2fa', 'MISSING_VERIFICATION_KEY'], [{ email: 'bad@x', otp: '1' }, 'verification', 'INVALID_INSTITUTION_EMAIL']]) {
    const res = response(); await verify({ body, params: { purpose } }, res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error }));
  }
});

test('reports locked and invalid OTP attempts with lockout details', async () => {
  redis.verifyOTP.mockResolvedValueOnce('LOCKED_OUT').mockResolvedValueOnce(false); redis.getOTPFailureCount.mockResolvedValue(6); redis.getOTPLockoutTTL.mockResolvedValue(45);
  let res = response(); await verify({ body: { email: 'user@tip.edu.ph', otp: '0' }, params: { purpose: 'verification' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'OTP_LOCKED_OUT', attempts: 6, retryAfterSeconds: 45 }));
  res = response(); await verify({ body: { email: 'user@tip.edu.ph', otp: '0' }, params: { purpose: 'verification' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_OTP', attempts: 6 }));
});

test('clears limits and creates portal scoped verification sessions after valid OTP', async () => {
  redis.createVerificationSession.mockResolvedValue('verification-key');
  let res = response(); await verify({ body: { email: 'user@tip.edu.ph', otp: '123' }, params: { purpose: 'verification' } }, res);
  expect(redis.deleteEmailCooldown).toHaveBeenCalledWith('user@tip.edu.ph', 'patient', 'verification');
  expect(redis.deleteEmailAttempts).toHaveBeenCalledWith('user@tip.edu.ph', 'patient', 'verification');
  expect(redis.createVerificationSession).toHaveBeenCalledWith('user@tip.edu.ph', 'verification', 'patient');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true, verificationKey: 'verification-key' }));
  res = response(); await verify({ body: { email: 'user@tip.edu.ph', otp: '123', verificationKey: '2fa-key' }, params: { purpose: '2fa' } }, res);
  expect(redis.update2FAInSession).toHaveBeenCalledWith('2fa-key', 'user@tip.edu.ph', '2fa');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ verificationKey: '2fa-key' }));
});
