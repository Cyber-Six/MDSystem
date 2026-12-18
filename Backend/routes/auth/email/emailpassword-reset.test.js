jest.mock('../../../services/staff-audit', () => ({ withStaffAudit: jest.fn(async (_id, _event, _action, write) => (await write(require('../../../config/query'))).result), recordExternalStaffAction: jest.fn(), recordStaffAction: jest.fn() }));
const mockRouter = { post: jest.fn(), get: jest.fn() };
jest.mock('express', () => ({ Router: () => mockRouter }));
jest.mock('../../../config/middleware/ratelimiter.js', () => ({ ipRateLimiter: jest.fn(() => 'limit') }));
jest.mock('../../../utils/logger.js', () => ({ debug: jest.fn(), error: jest.fn() }));
jest.mock('../../../utils/validator.js', () => ({ isValidEmail: jest.fn(), validatePassword: jest.fn() }));
jest.mock('../../../utils/portal.js', () => ({ detectPortalFromSubdomain: jest.fn() }));
jest.mock('../../../config/redis.js', () => ({ rateLimitEmailCooldown: jest.fn(), rateLimitEmailAttempts: jest.fn(), rateLimitEmailCooldownTTL: jest.fn(), createPasswordResetResendToken: jest.fn(), consumePasswordResetResendToken: jest.fn(), deleteVerificationSession: jest.fn(), deleteAllUserSessions: jest.fn(), deleteStaffAnchor: jest.fn(), getVerificationSession: jest.fn(), recordResetPwFailure: jest.fn(), clearResetPwFailures: jest.fn(), isResetPwLocked: jest.fn() }));
jest.mock('../../../config/data/matrix.js', () => ({ rateLimitMatrix: { PatientAuthentication: { emailCooldown_resetpw: 30, emailAttemptMax_resetpw: 3, penaltyCooldown_resetpw: 600 }, staffAuthentication: { emailCooldown_resetpw: 40, emailAttemptMax_resetpw: 4, penaltyCooldown_resetpw: 700 } } }));
jest.mock('../../../config/query.js', () => ({ findUserByEmail: jest.fn(), updateUserPasswordById: jest.fn() }));
jest.mock('../../../services/email/emailservice.js', () => ({ enqueueResetPassword: jest.fn() }));
jest.mock('../../../services/auth/recaptcha.js', () => ({ isRecaptchaRequired: jest.fn(), verifyRecaptcha: jest.fn() }));
jest.mock('../../../utils/security.js', () => ({ delayRandom: jest.fn() }));

const redis = require('../../../config/redis.js'); const validator = require('../../../utils/validator.js'); const portal = require('../../../utils/portal.js');
const db = require('../../../config/query.js'); const emailService = require('../../../services/email/emailservice.js');
const captcha = require('../../../services/auth/recaptcha.js');
const logger = require('../../../utils/logger.js'); const security = require('../../../utils/security.js');
require('./emailpassword-reset.js');
const forget = mockRouter.post.mock.calls.find(args => args[0] === '/forget-password').at(-1);
const reset = mockRouter.post.mock.calls.find(args => args[0] === '/reset-password/:verificationKey').at(-1);
const check = mockRouter.get.mock.calls[0].at(-1);
const response = () => ({ status: jest.fn().mockReturnThis(), set: jest.fn().mockReturnThis(), json: jest.fn() });
const req = (body = {}, verificationKey = 'key') => ({ ip: '127.0.0.1', body, params: { verificationKey } });
beforeEach(() => {
  jest.clearAllMocks(); captcha.isRecaptchaRequired.mockReturnValue(false); redis.isResetPwLocked.mockResolvedValue(false); redis.rateLimitEmailCooldown.mockResolvedValue(false); redis.rateLimitEmailAttempts.mockResolvedValue(false);
  redis.consumePasswordResetResendToken.mockResolvedValue(-1); redis.createPasswordResetResendToken.mockResolvedValue("fixture-resend");
  redis.deleteVerificationSession.mockResolvedValue(true); redis.getVerificationSession.mockResolvedValue({ user_id: 7 }); validator.isValidEmail.mockReturnValue(true); validator.validatePassword.mockReturnValue(true);
  portal.detectPortalFromSubdomain.mockReturnValue('Patient'); db.findUserByEmail.mockResolvedValue({ id: 7 });
});

test('forgot password enforces IP lock, required fields and institutional email validation', async () => {
  redis.isResetPwLocked.mockResolvedValueOnce(true); let res = response(); await forget(req(), res);
  expect(res.status).toHaveBeenCalledWith(429); expect(res.set).toHaveBeenCalledWith('Retry-After', 3);
  for (const body of [{}, { email: '' }]) {
    res = response(); await forget(req(body), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'MISSING_FIELDS' }));
  }
  validator.isValidEmail.mockReturnValueOnce(false); res = response(); await forget(req({ email: 'bad' }), res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_INSTITUTION_EMAIL' }));
  expect(redis.recordResetPwFailure).toHaveBeenCalledTimes(3); expect(security.delayRandom).toHaveBeenCalledWith(200, 500);
});

test('forgot password verifies the challenge before consuming email limits or looking up the account', async () => {
  captcha.isRecaptchaRequired.mockReturnValue(true);
  captcha.verifyRecaptcha.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const email = 'synthetic@tip.edu.ph';
  for (const [body, error] of [[{ email }, 'RECAPTCHA_REQUIRED'], [{ email, recaptchaToken: 'invalid' }, 'INVALID_RECAPTCHA']]) {
    const res = response(); await forget(req(body), res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error }));
  }
  expect(redis.rateLimitEmailCooldown).not.toHaveBeenCalled();
  expect(db.findUserByEmail).not.toHaveBeenCalled();
  expect(emailService.enqueueResetPassword).not.toHaveBeenCalled();
  const res = response(); await forget(req({ email, recaptchaToken: 'valid' }), res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(emailService.enqueueResetPassword).toHaveBeenCalledWith(email, 'patient');
});

test('forgot password allows one resend after the cooldown and requires a new challenge after that', async () => {
  captcha.isRecaptchaRequired.mockReturnValue(true);
  captcha.verifyRecaptcha.mockResolvedValueOnce(true);
  const email = 'synthetic@tip.edu.ph';
  const initial = response();
  await forget(req({ email, recaptchaToken: 'valid' }), initial);
  expect(initial.json).toHaveBeenCalledWith(expect.objectContaining({ resendToken: 'fixture-resend' }));

  redis.consumePasswordResetResendToken.mockResolvedValueOnce(12).mockResolvedValueOnce(0);
  const early = response();
  await forget(req({ email, resendToken: 'fixture-resend' }), early);
  expect(early.json).toHaveBeenCalledWith(expect.objectContaining({ retryAfterSeconds: 12 }));
  const resend = response();
  await forget(req({ email, resendToken: 'fixture-resend' }), resend);
  expect(resend.status).toHaveBeenCalledWith(200);
  expect(resend.json).toHaveBeenCalledWith(expect.objectContaining({ resendToken: undefined }));
  const repeated = response();
  await forget(req({ email, resendToken: 'fixture-resend' }), repeated);
  expect(repeated.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'RECAPTCHA_REQUIRED' }));
  expect(emailService.enqueueResetPassword).toHaveBeenCalledTimes(2);
  expect(captcha.verifyRecaptcha).toHaveBeenCalledTimes(1);
});

test('forgot password applies portal rate limits, preserves non-enumeration and queues known accounts', async () => {
  const body = { email: 'a@example.com' };
  redis.rateLimitEmailCooldown.mockResolvedValueOnce(true); redis.rateLimitEmailCooldownTTL.mockResolvedValueOnce(19);
  let res = response(); await forget(req(body), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'EMAIL_COOLDOWN_ACTIVE', retryAfterSeconds: 19 }));
  expect(redis.rateLimitEmailCooldown).toHaveBeenCalledWith(body.email, 'patient', 'resetpw', 30);
  redis.rateLimitEmailAttempts.mockResolvedValueOnce(true);
  res = response(); await forget(req(body), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'EMAIL_ATTEMPT_LIMIT_REACHED' }));
  db.findUserByEmail.mockResolvedValueOnce(null);
  res = response(); await forget(req(body), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
  expect(emailService.enqueueResetPassword).not.toHaveBeenCalled();
  portal.detectPortalFromSubdomain.mockReturnValueOnce('Medical');
  res = response(); await forget(req(body), res); expect(res.status).toHaveBeenCalledWith(200);
  expect(redis.rateLimitEmailAttempts).toHaveBeenCalledWith(body.email, 'medical', 'resetpw', 4, 700);
  expect(emailService.enqueueResetPassword).toHaveBeenCalledWith(body.email, 'medical');
  expect(redis.clearResetPwFailures).toHaveBeenCalledWith('127.0.0.1');
});

test('forgot password maps dependency failures without revealing account state', async () => {
  db.findUserByEmail.mockRejectedValueOnce(Error('database down'));
  const res = response(); await forget(req({ email: 'a@example.com' }), res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'SERVER_ERROR' }));
  expect(logger.error).toHaveBeenCalledWith('Password change request error:', expect.any(Error));
});

test('verification-key check handles empty, malformed and valid sessions plus Redis failure', async () => {
  for (const session of [null, {}]) {
    redis.getVerificationSession.mockResolvedValueOnce(session); const res = response(); await check(req(), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_OR_EXPIRED_KEY' }));
  }
  let res = response(); await check(req(), res); expect(res.json).toHaveBeenCalledWith({ ok: true });
  expect(redis.getVerificationSession).toHaveBeenCalledWith('key', 'resetpassword');
  redis.getVerificationSession.mockRejectedValueOnce(Error('redis down'));
  res = response(); await check(req(), res); expect(res.status).toHaveBeenCalledWith(500);
});

test('password reset validates fields, password policy, lockout and session', async () => {
  for (const [body, key] of [[{}, 'key'], [{ newPassword: 'newpassword' }, null], [{ newPassword: null }, 'key']]) {
    const res = response(); await reset(req(body, key), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'MISSING_FIELDS' }));
  }
  validator.validatePassword.mockReturnValueOnce(false); let res = response(); await reset(req({ newPassword: 'weak' }), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_PASSWORD' }));
  redis.isResetPwLocked.mockResolvedValueOnce(true); res = response(); await reset(req({ newPassword: 'newpassword' }), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'LOCKED_OUT' }));
  for (const session of [null, {}]) {
    redis.getVerificationSession.mockResolvedValueOnce(session); res = response(); await reset(req({ newPassword: 'newpassword' }), res); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'INVALID_OR_EXPIRED_KEY' }));
  }
  expect(redis.recordResetPwFailure).toHaveBeenCalledTimes(2);
  expect(db.updateUserPasswordById).not.toHaveBeenCalled();
});

test('a reset token already consumed by another request cannot change the password', async () => {
  redis.deleteVerificationSession.mockResolvedValueOnce(false);
  const res = response();
  await reset(req({ newPassword: 'synthetic-password' }), res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(db.updateUserPasswordById).not.toHaveBeenCalled();
});

test('valid reset changes password and clears session and IP failures', async () => {
  const res = response(); await reset(req({ newPassword: 'newpassword' }), res);
  expect(db.updateUserPasswordById).toHaveBeenCalledWith(7, 'newpassword', expect.anything());
  expect(redis.deleteAllUserSessions).toHaveBeenCalledWith(7);
  expect(redis.deleteStaffAnchor).toHaveBeenCalledWith(7);
  expect(redis.deleteVerificationSession).toHaveBeenCalledWith('key', 'resetpassword');
  expect(redis.clearResetPwFailures).toHaveBeenCalledWith('127.0.0.1');
  expect(res.json).toHaveBeenCalledWith({ ok: true, message: 'Password has been reset successfully.' });
  db.updateUserPasswordById.mockRejectedValueOnce(Error('database down')); const failed = response();
  await reset(req({ newPassword: 'newpassword' }), failed); expect(failed.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'SERVER_ERROR' }));
});
