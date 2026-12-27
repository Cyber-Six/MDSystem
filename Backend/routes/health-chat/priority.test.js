jest.mock('../../config/query', () => ({ connect: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../config/sockets', () => ({ emitToAuthorizedHealthChatStaffByPatient: jest.fn() }));
jest.mock('./resolvers/wrapper/helper', () => ({ autoExpireTickets: jest.fn() }));

const db = require('../../config/query');
const { emitToAuthorizedHealthChatStaffByPatient } = require('../../config/sockets');
const { assertRequestAllowed, updatePriority } = require('./priority');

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
