jest.mock('../../config/query', () => ({ query: jest.fn(), connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../config/sockets', () => ({ notifyUser: jest.fn().mockResolvedValue(), emitToAuthorizedHealthChatStaffByPatient: jest.fn() }));
jest.mock('./resolvers/wrapper/helper', () => ({ autoExpireTickets: jest.fn() }));

const db = require('../../config/query');
const { emitToAuthorizedHealthChatStaffByPatient } = require('../../config/sockets');
const { assertRequestAllowed, updatePriority, writeRestriction } = require('./priority');

const context = { user: { id: 8 }, res: {} };

beforeEach(() => jest.clearAllMocks());

test('urgent-only restrictions preserve standard requests and all restrictions block either priority', async () => {
  const client = { query: jest.fn() };
  const res = { status: jest.fn() };
  const expiresAt = '2027-01-07T00:00:00Z';
  client.query.mockResolvedValue({ rows: [{ scope: 'URGENT', expiresAt }] });
  await expect(assertRequestAllowed(8, false, res, client)).resolves.toBeUndefined();
  await expect(assertRequestAllowed(8, true, res, client)).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
  client.query.mockResolvedValue({ rows: [{ scope: 'ALL', expiresAt }] });
  await expect(assertRequestAllowed(8, false, res, client)).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
});

test('raising priority alerts staff once and publishes only ticket identifiers after commit', async () => {
  const chat = { status: 'Open', urgent: false, urgencyRequested: false };
  const client = { release: jest.fn(), query: jest.fn(async sql => {
    if (sql.includes('SELECT * FROM "HealthChat"')) return { rows: [chat] };
    if (sql.includes('UPDATE "HealthChat"')) {
      chat.urgent = true;
      chat.urgencyRequested = true;
    }
    return { rows: [] };
  }) };
  db.connect.mockResolvedValue(client);
  await updatePriority(8, '7', 'RAISE', null, context, true);
  await updatePriority(8, '7', 'RAISE', null, context, true);
  expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(41027, $1::int)', [8]);
  expect(emitToAuthorizedHealthChatStaffByPatient).toHaveBeenCalledTimes(1);
  expect(emitToAuthorizedHealthChatStaffByPatient).toHaveBeenCalledWith(8, 'healthchat:priority-changed', {
    chatId: '7', patientId: 8, urgentActionNeeded: true,
  });
  const firstCommit = client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT');
  expect(client.query.mock.invocationCallOrder[firstCommit])
    .toBeLessThan(emitToAuthorizedHealthChatStaffByPatient.mock.invocationCallOrder[0]);
});

test('staff raises are acknowledged in the same update without alerting staff', async () => {
  const client = { release: jest.fn(), query: jest.fn(async () => ({ rows: [{ status: 'Open', urgent: false, urgencyRequested: true }] })) };
  db.connect.mockResolvedValue(client);
  await updatePriority(12, '7', 'RAISE', undefined, context);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('"urgencyAcknowledgedBy" = $4'), ['7', true, false, 8]);
  expect(emitToAuthorizedHealthChatStaffByPatient).toHaveBeenCalledWith(12, 'healthchat:priority-changed',
    expect.objectContaining({ urgentActionNeeded: false }));
});

test('legacy staff flags cannot be manually acknowledged but can be cleared without a reason', async () => {
  const client = { release: jest.fn(), query: jest.fn(async () => ({ rows: [{ status: 'Open', urgent: true, urgencyRequested: false }] })) };
  db.connect.mockResolvedValue(client);
  await updatePriority(12, '7', 'ACKNOWLEDGE', null, context);
  expect(db.setSystemAuditLog).not.toHaveBeenCalled();
  await updatePriority(12, '7', 'CLEAR', null, context);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('SET urgent'), ['7', false, false, null]);
});

test.each([
  [8, false, null, true],
  [9, true, null, true],
  [9, false, null, false],
  [9, false, '2099-01-01', false],
])('creator 8 suspension, actor %i admin %s expiry %s allowed %s', async (id, admin, expiresAt, allowed) => {
  const client = { release: jest.fn(), query: jest.fn(async (sql, args) => {
    if (sql.includes('GROUP BY scope')) {
      expect(sql).toContain('BOOL_AND("createdBy" = $2)');
      expect(args).toEqual([12, id, admin]);
      return { rows: [{ scope: 'ALL', expiresAt: '2099-01-01', canLift: args[2] || args[1] === 8 }] };
    }
    return { rowCount: 1 };
  }) };
  db.connect.mockResolvedValue(client);
  db.query.mockResolvedValue({ rows: [] });
  const result = writeRestriction(12, { scope: 'ALL', reason: 'Reviewed', expiresAt }, { user: { id }, res: { status: jest.fn() } }, admin);
  if (allowed) {
    await expect(result).resolves.toEqual([]);
    expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ actorId: id, action: 'RESTORE_CHAT_REQUESTS' }));
  } else {
    await expect(result).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query.mock.calls.some(([sql]) => /UPDATE|INSERT/.test(sql))).toBe(false);
    expect(db.setSystemAuditLog).not.toHaveBeenCalled();
  }
});
