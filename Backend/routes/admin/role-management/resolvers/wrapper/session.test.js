jest.mock('../../../../../config/query', () => ({ query: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../../services/authorization/permit', () => ({
  permissions: {}, MODULE_PERMISSION_MAP: {}, MODULE_LABELS: {}, PERMISSION_GROUP_DEFINITIONS: {},
}));
jest.mock('../../../../../config/redis', () => ({
  listUserSessionsWithMeta: jest.fn(), scanAllRefreshSessionsWithMeta: jest.fn(), revokeRefreshSession: jest.fn(),
  getStaffAnchor: jest.fn(), getKey: jest.fn(),
}));
jest.mock('../../../../../services/email/emailservice', () => ({}));
jest.mock('../../../../../config/sockets', () => ({ getIO: jest.fn(() => null) }));
jest.mock('../../../../../utils/security', () => ({}));
jest.mock('../../../../../utils/logger', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('dotenv', () => ({ config: jest.fn() }));

const fs = require('node:fs');
const path = require('node:path');
const { buildSchema, graphql } = require('graphql');
const redis = require('../../../../../config/redis');
const db = require('../../../../../config/query');
const { Query, Mutation } = require('./wrapper');
const schema = buildSchema(fs.readFileSync(path.resolve(__dirname, '../../schema.graphql'), 'utf8'));
const context = { user: { id: 1 }, res: { status: jest.fn().mockReturnThis() } };
const record = (deviceId = 'phone', overrides = {}) => ({
  key: `rt:12:${deviceId}`, ttlSeconds: 120,
  session: { userId: 12, deviceId, refreshToken: 'private-refresh-token', role: 'patient', status: 'active', ...overrides },
});

beforeEach(() => {
  jest.clearAllMocks();
  db.query.mockResolvedValue({ rows: [{ userId: '12', email: 'patient@example.test' }] });
  redis.listUserSessionsWithMeta.mockResolvedValue([record()]);
  redis.revokeRefreshSession.mockResolvedValue([{ tokenId: 'jwt-id', blacklisted: true }]);
});

test.each(['_setUserSessionRevoked', '_setAllUserSessionsRevoked'])('%s rejects unrevocation before touching sessions', async name => {
  const result = await Mutation[name](null, { userId: '12', deviceId: 'phone', revoked: false }, context);
  expect(result).toEqual({ ok: false, message: 'Unrevoking sessions is not allowed.', results: [] });
  expect(redis.listUserSessionsWithMeta).not.toHaveBeenCalled();
  expect(redis.revokeRefreshSession).not.toHaveBeenCalled();
});

test('single-device revocation delegates atomically and returns the new GraphQL result', async () => {
  const result = await Mutation._setUserSessionRevoked(null, { userId: '12', deviceId: 'phone', revoked: true }, context);
  expect(redis.revokeRefreshSession).toHaveBeenCalledWith('12', 'phone');
  const response = await graphql({ schema, source: 'mutation { setUserSessionRevoked(userId:"12", deviceId:"phone", revoked:true) { ok message results { tokenId blacklisted } } }', rootValue: { setUserSessionRevoked: () => result } });
  expect(response.errors).toBeUndefined();
  expect(response.data.setUserSessionRevoked.results).toEqual([{ tokenId: 'jwt-id', blacklisted: true }]);
});

test('bulk revocation includes already-revoked sessions and ignores expired or foreign sessions', async () => {
  redis.listUserSessionsWithMeta.mockResolvedValue([
    record(), record('laptop', { status: 'revoked' }),
    { ...record('expired'), ttlSeconds: 0 }, record('foreign', { userId: 99 }),
  ]);
  const result = await Mutation._setAllUserSessionsRevoked(null, { userId: '12', revoked: true }, context);
  expect(result.ok).toBe(true);
  expect(redis.revokeRefreshSession.mock.calls).toEqual([['12', 'phone'], ['12', 'laptop']]);
});

test('bulk revocation audits the request and continues past a failed device', async () => {
  redis.listUserSessionsWithMeta.mockResolvedValue([record(), record('laptop')]);
  redis.revokeRefreshSession.mockRejectedValueOnce(new Error('Redis write failed'));
  const result = await Mutation._setAllUserSessionsRevoked(null, { userId: '12', revoked: true }, context);
  expect(result).toMatchObject({ ok: false, results: [{ tokenId: 'jwt-id', blacklisted: true }] });
  expect(redis.revokeRefreshSession).toHaveBeenLastCalledWith('12', 'laptop');
  const audit = db.setSystemAuditLog.mock.calls[0][0];
  expect(audit.action).toBe('REQUEST_SESSION_REVOCATION');
  expect(JSON.parse(audit.details)).toEqual({ targetUserId: '12', sessionCount: 2, scope: 'all' });
  expect(db.setSystemAuditLog.mock.invocationCallOrder[0]).toBeLessThan(redis.revokeRefreshSession.mock.invocationCallOrder[0]);
});

test('missing, expired and already-revoked sessions are safe to revoke repeatedly', async () => {
  redis.listUserSessionsWithMeta.mockResolvedValueOnce([]).mockResolvedValueOnce([record('phone', { status: 'revoked' })]);
  const missing = await Mutation._setUserSessionRevoked(null, { userId: '12', deviceId: 'phone', revoked: true }, context);
  expect(missing).toMatchObject({ ok: true, results: [] });
  const repeated = await Mutation._setUserSessionRevoked(null, { userId: '12', deviceId: 'phone', revoked: true }, context);
  expect(repeated.message).toBe('Session already revoked.');
});

test('session lists remove refresh secrets and supply non-null expiry flags for legacy and new sessions', async () => {
  redis.listUserSessionsWithMeta.mockResolvedValue([record(), record('expired-jwt', { accessTokenExp: Date.now() - 1 }), record('staff', { role: 'medical' })]);
  const sessions = await Query._listUserSessions(null, { userId: '12' }, context);
  expect(sessions.map(session => session.accessTokenExpired)).toEqual([false, true]);
  expect(sessions.every(session => !('refreshToken' in session))).toBe(true);
  const response = await graphql({ schema, source: '{ listUserSessions(userId:"12") { deviceId accessTokenExpired } }', rootValue: { listUserSessions: () => sessions } });
  expect(response.errors).toBeUndefined();
  expect(schema.getType('LinkedUserSession').getFields()).not.toHaveProperty('refreshToken');
  expect(schema.getType('UserSession').getFields()).not.toHaveProperty('refreshToken');

  redis.scanAllRefreshSessionsWithMeta.mockResolvedValue([record()]);
  const all = await Query._listAllSessions(null, { offset: 0, limit: 10 }, context);
  expect(all.sessions[0]).toMatchObject({ accessTokenExpired: false });
  expect(all.sessions[0]).not.toHaveProperty('refreshToken');
});

test('current-session rows and counts include only active sessions for patient accounts', async () => {
  const now = Date.now();
  const session = (device, overrides) => record(device, { createdAt: now, exp: now + 60 * 60 * 1000, ...overrides });
  redis.scanAllRefreshSessionsWithMeta.mockResolvedValue([
    session('phone'),
    session('legacy', { role: undefined }),
    session('staff', { role: 'Medical' }),
    session('former-patient', { userId: 42 }),
    session('unclassified-account', { userId: 43, role: undefined }),
    session('revoked', { status: 'revoked' }),
    session('expired', { exp: now - 1000 }),
  ]);

  const result = await Query._listAllSessions(null, { offset: 0, limit: 1 }, context);
  expect(result.totalCount).toBe(1);
  expect(result.sessions[0]).toMatchObject({ userId: '12', role: 'patient', numberOfSessions: 2 });
  expect(db.query).toHaveBeenCalledWith(expect.stringContaining('JOIN "Patients"'), [['12', '42', '43']]);
  await expect(Query._countActiveRefreshTokens(null, {}, context)).resolves.toBe(2);
  await expect(Query._countActiveUsersInDays(null, { days: 1 }, context)).resolves.toBe(1);
  await expect(Query._countMaxActiveUsersInHours(null, { hours: 6 }, context)).resolves.toBe(1);
});

test('patient session details and revocation skip accounts outside the patient scope', async () => {
  db.query.mockResolvedValue({ rows: [] });

  await expect(Query._listUserSessions(null, { userId: '42' }, context)).resolves.toEqual([]);
  await expect(Mutation._setUserSessionRevoked(null, { userId: '42', deviceId: 'phone', revoked: true }, context))
    .resolves.toMatchObject({ ok: true, results: [] });
  await expect(Mutation._setAllUserSessionsRevoked(null, { userId: '42', revoked: true }, context))
    .resolves.toMatchObject({ ok: true, results: [] });
  expect(redis.listUserSessionsWithMeta).not.toHaveBeenCalled();
  expect(redis.revokeRefreshSession).not.toHaveBeenCalled();
});

test('staff session list reports live presence and omits patient sessions and secrets', async () => {
  const exp = Date.now() + 60_000;
  const staff = (id, sessionId) => record(id, {
    role: 'medical', sessionId, createdAt: Date.now(), exp, tokenId: id, accessTokenExp: exp,
  });
  redis.getStaffAnchor.mockResolvedValue('current');
  redis.getKey.mockImplementation(async key => key.endsWith(':laptop') ? 'Active' : 'Away');
  redis.listUserSessionsWithMeta.mockResolvedValue([
    record(), staff('laptop', 'current'), staff('tablet', 'current'), staff('old', 'previous'),
  ]);
  const result = await Query._listStaffSessions(null, { userId: '12' }, context);
  expect(result.sessions.map(({ deviceId, status, presence }) => [deviceId, status, presence])).toEqual([
    ['laptop', 'Signed in', 'Active'],
    ['tablet', 'Signed in', 'Away'],
    ['old', 'Ended', 'No recent signal'],
  ]);
  expect(schema.getType('StaffSessionList').getFields()).not.toHaveProperty('currentAnchor');
  expect(JSON.stringify(result)).not.toContain('private-refresh-token');
});

test('locking an account revokes its refresh sessions and disconnects even legacy idle sockets', async () => {
  const disconnectSockets = jest.fn();
  const io = { in: jest.fn(() => ({ disconnectSockets })) };
  require('../../../../../config/sockets').getIO.mockReturnValueOnce(io);
  db.query.mockResolvedValue({ rowCount: 1, rows: [{ id: 12, status: 'Locked' }] });
  await Mutation._setUserAccountLocked(null, { userId: '12', locked: true }, context);
  expect(redis.revokeRefreshSession).toHaveBeenCalledWith('12', 'phone');
  expect(io.in).toHaveBeenCalledWith('user:12');
  expect(disconnectSockets).toHaveBeenCalledWith(true);
});

test.each([true, false])('denies account status changes without an eligible approved record (%s)', async active => {
  const client = { query: jest.fn().mockResolvedValue({ rowCount: 0 }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._setPatientAccountActive(null, { userId: '12', active }, context))
    .rejects.toThrow('approved initial medical record');
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("pul.scope = 'Both' AND pul.status = 'Approved'"),
    ['12', active ? 'Active' : 'Inactive', active, active ? 'Inactive' : 'Active']);
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
});

test('deactivation commits the status and audit before disconnecting patient sockets', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rowCount: 1 }), release: jest.fn() };
  const disconnectSockets = jest.fn(() => expect(client.query).toHaveBeenLastCalledWith('COMMIT'));
  const room = jest.fn(() => ({ disconnectSockets }));
  db.connect.mockResolvedValueOnce(client);
  require('../../../../../config/sockets').getIO.mockReturnValueOnce({ in: room });
  await expect(Mutation._setPatientAccountActive(null, { userId: '12', active: false }, context))
    .resolves.toMatchObject({ ok: true });
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, action: 'DEACTIVATE_PATIENT' }));
  expect(room).toHaveBeenCalledWith('user:12');
  expect(disconnectSockets).toHaveBeenCalledWith(true);
});
