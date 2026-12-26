const mockRouter = { post: jest.fn() };
jest.mock('express', () => ({ Router: () => mockRouter }));
jest.mock('../../config/middleware/jwtProtect.js', () => ({ jwtProtect: jest.fn(() => 'auth') }));
jest.mock('../../config/middleware/ratelimiter.js', () => ({ ipRateLimiter: jest.fn(() => 'limit') }));
jest.mock('../../config/query.js', () => ({ query: jest.fn(), findUserByEmail: jest.fn(), findEmailByUserId: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../utils/security.js', () => ({ verifyPassword: jest.fn(), hashPassword: jest.fn() }));
jest.mock('../../utils/totp.js', () => ({ totpVerify: jest.fn(), decryptTotpSecret: jest.fn(), isTotpAvailable: () => true }));
jest.mock('../../config/redis.js', () => ({ verifyOTP: jest.fn(), getOTPFailureCount: jest.fn(), getOTPLockoutTTL: jest.fn(), rateLimitEmailCooldown: jest.fn(), rateLimitEmailAttempts: jest.fn(), deleteEmailCooldown: jest.fn(), deleteEmailAttempts: jest.fn(), deleteStaffAnchor: jest.fn(), deleteAllUserSessions: jest.fn(), isTotpLockedForKey: jest.fn(), recordTotpFailureForKey: jest.fn() }));
jest.mock('../../utils/portal.js', () => ({ detectPortalFromSubdomain: jest.fn() }));
jest.mock('../../services/email/emailservice.js', () => ({ enqueueSettingsOTP: jest.fn() }));
jest.mock('../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../config/data/matrix.js', () => ({ rateLimitMatrix: { PatientAuthentication: { emailCooldown_2fa: 30, emailAttemptMax_2fa: 3, penaltyCooldown_resetpw: 600 }, staffAuthentication: {} } }));

const db = require('../../config/query.js'); const security = require('../../utils/security.js'); const totp = require('../../utils/totp.js');
const redis = require('../../config/redis.js'); const portal = require('../../utils/portal.js'); const email = require('../../services/email/emailservice.js');
require('./password.js');

const [sendOtp, change] = mockRouter.post.mock.calls.map(args => args.at(-1));
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const valid = { currentPassword: 'oldpassword', newPassword: 'newpassword', emailOtp: '123456' };
const request = body => ({ user: { id: 7 }, body });
const client = { query: jest.fn(), release: jest.fn() };
const credential = enabled => ({ rows: [{ password_hash: 'old-hash', totp_enabled: enabled, totp_secret: enabled ? 'encrypted' : null }] });

beforeEach(() => {
  jest.resetAllMocks();
  portal.detectPortalFromSubdomain.mockReturnValue('Patient');
  db.query.mockResolvedValue(credential(false));
  db.findEmailByUserId.mockResolvedValue('sample@example.test');
  db.connect.mockResolvedValue(client);
  client.query.mockResolvedValue({ rowCount: 1 });
  security.verifyPassword.mockImplementation(async value => value === valid.currentPassword);
  security.hashPassword.mockResolvedValue('new-hash');
  redis.verifyOTP.mockResolvedValue(true);
  totp.totpVerify.mockReturnValue(true);
});

test('requires the current password before sending email and refuses email for authenticator accounts', async () => {
  let res = response();
  await sendOtp(request({ currentPassword: 'wrong' }), res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(email.enqueueSettingsOTP).not.toHaveBeenCalled();
  res = response();
  await sendOtp(request(valid), res);
  expect(email.enqueueSettingsOTP).toHaveBeenCalledWith('sample@example.test', 'patient');
  email.enqueueSettingsOTP.mockClear();
  db.query.mockResolvedValue(credential(true));
  await sendOtp(request(valid), response());
  expect(email.enqueueSettingsOTP).not.toHaveBeenCalled();
});

test.each(['Patient', 'Medical'])('audits the %s password change transaction before revoking sessions', async role => {
  portal.detectPortalFromSubdomain.mockReturnValue(role);
  const medical = role === 'Medical';
  db.query.mockResolvedValue(credential(medical));
  const res = response();
  await change(request(medical ? { ...valid, emailOtp: undefined, totpToken: '123456' } : valid), res);
  expect(client.query.mock.calls.map(([sql]) => sql.split(' ')[0])).toEqual(['BEGIN', 'UPDATE', 'COMMIT']);
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    client, actorId: 7, targetId: 7, actorType: medical ? 'Staff' : 'Patient',
    details: JSON.stringify({ verificationMethod: medical ? 'authenticator' : 'email' })
  }));
  expect(redis.deleteAllUserSessions).toHaveBeenCalledWith(7);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true, sessionsRevoked: true }));
});

test('rejects email downgrade, bad current password, and invalid codes without writes', async () => {
  db.query.mockResolvedValueOnce(credential(true));
  for (const payload of [valid, { ...valid, currentPassword: 'wrong' }, { ...valid, emailOtp: 123456 }]) {
    const res = response();
    await change(request(payload), res);
    expect(res.status).toHaveBeenCalledWith(400);
  }
  expect(redis.verifyOTP).not.toHaveBeenCalled();
  expect(db.connect).not.toHaveBeenCalled();
});

test('rolls back when audit insertion fails', async () => {
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('offline'));
  const res = response();
  await change(request(valid), res);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalled();
  expect(redis.deleteAllUserSessions).not.toHaveBeenCalled();
  expect(res.status).toHaveBeenCalledWith(500);
});

test('rejects a concurrent credential change and does not audit it as a success', async () => {
  client.query.mockResolvedValue({ rowCount: 0 });
  const res = response();
  await change(request(valid), res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('rejects a locked account before verification or mutation', async () => {
  redis.isTotpLockedForKey.mockResolvedValue(true);
  const res = response();
  await change(request(valid), res);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(security.verifyPassword).not.toHaveBeenCalled();
  expect(db.connect).not.toHaveBeenCalled();
});

test('reports incomplete session revocation after a committed password change', async () => {
  redis.deleteAllUserSessions.mockRejectedValue(new Error('offline'));
  const res = response();
  await change(request(valid), res);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true, sessionsRevoked: false }));
});
