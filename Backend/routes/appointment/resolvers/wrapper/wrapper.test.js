jest.mock('../../../../config/query.js', () => ({ query: jest.fn(), connect: jest.fn(), getUserBranch: jest.fn(), getUserPatientType: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../utils/graphql-helper.js', () => ({ throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`GraphQL ${c.status.mock.lastCall[0]}: ${c.message.mock.lastCall[0]}`); }); return c; }) }));
jest.mock('../../../../utils/logger.js', () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../../config/multer.js', () => ({ promoteFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('./helper.js', () => ({ decodeSchedulingFlags: jest.fn(flags => flags ? ['Monday'] : []), encodeSchedulingFlags: jest.fn(), validateSchedulerDate: jest.fn(), getAppointmentCounts: jest.fn(), isWithinFutureTimeframe: jest.fn(), validateSatisfiedAllRequirements: jest.fn(), insertSlotCustomDates: jest.fn(), insertSchedulerWhitelist: jest.fn() }));
jest.mock('dotenv', () => ({ config: jest.fn() }));

const db = require('../../../../config/query.js');
const { Query, Mutation } = require('./wrapper.js');
const helper = require('./helper.js');

beforeEach(() => jest.clearAllMocks());

test('bulk date cancellation uses the existing staff cancellation status', async () => {
  const appointments = [{ id: 42, patientId: 9 }];
  const client = {
    query: jest.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: appointments, rowCount: 1 }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._cancelDateAppointments(null, {
    schedulerId: 2, date: '2099-01-01', reason: 'Clinic closed',
  }, { user: { id: 3 }, res: {} })).resolves.toEqual({ appointments, reason: 'Clinic closed' });
  expect(client.query).toHaveBeenNthCalledWith(2, expect.stringContaining("SET status = 'CancelledByMedical'"),
    ['Clinic closed', 3, 2, '2099-01-01']);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('lists open patient appointments with branch, patient type, paging, and decoded days', async () => {
  db.getUserBranch.mockResolvedValue('Manila'); db.getUserPatientType.mockResolvedValue('Student');
  db.query.mockResolvedValue({ rows: [{ id: 4, scheduleFlags: 1 }, { id: 5, scheduleFlags: 0 }] });
  const rows = await Query._listOpenAppointments(null, { user: undefined, offset: 2, limit: 3 }, { user: { id: 9 }, res: {} });
  expect(rows).toEqual([{ id: 4, scheduleFlags: 1, schedulePerWeek: ['Monday'] }, { id: 5, scheduleFlags: 0, schedulePerWeek: [] }]);
  expect(db.query.mock.calls[0][1]).toEqual([9, 3, 2, 'Manila', 'Student', null]);
  expect(helper.decodeSchedulingFlags).toHaveBeenCalledTimes(2);
});

test('requires a user and uses pagination defaults and an optional scheduler ID', async () => {
  await expect(Query._listOpenAppointments(null, { offset: 0, limit: 0 }, { user: null, res: {} })).rejects.toThrow('GraphQL 401: Unauthorized');
  db.getUserBranch.mockResolvedValue('Both'); db.getUserPatientType.mockResolvedValue(null); db.query.mockResolvedValue({ rows: [] });
  await expect(Query._listOpenAppointments(null, { schedulerId: 7 }, { user: { id: 2 }, res: {} })).resolves.toEqual([]);
  expect(db.query.mock.calls[0][1]).toEqual([2, 10, 0, 'Both', null, 7]);
});

test.each([
  ...Object.entries(Query).map(([name, resolver]) => ['Query', name, resolver]),
  ...Object.entries(Mutation).map(([name, resolver]) => ['Mutation', name, resolver]),
])('%s.%s rejects unauthenticated callers before touching storage', async (_group, _name, resolver) => {
  await expect(resolver(null, {}, { user: null, res: {} })).rejects.toThrow('GraphQL 401: Unauthorized');
  expect(db.query).not.toHaveBeenCalled();
});

test.each([
  ['_listOpenAppointments', { schedulerId: 1, limit: 5, offset: 0 }],
  ['_listAllOpenAppointments', { location: 'Manila', staffBranch: 'Both' }],
  ['_listCustomDates', { schedulerId: 1 }],
  ['_listAppointmentSchedule', { schedulerId: 1, date: '2026-10-02', skipTimeframe: true }],
  ['_listAllAppointmentRequirements', { schedulerId: 1 }],
  ['_getUserAppointmentRecords', { userId: 9 }],
  ['_getUserAppointmentStatus', { userId: 9 }],
  ['_searchAppointmentStatuses', { status: 'Pending', location: 'Manila', searchTerm: 'Ada Lovelace', date: '2026-10-02', schedulerId: '1' }],
  ['_getAppointmentStatusCounts', { location: 'Manila', schedulerId: '1', date: '2026-10-02' }],
  ['_listSchedulerWhitelist', { schedulerId: 1 }],
  ['_checkDateOccupancy', { schedulerId: 1, date: '2026-10-02' }],
])('%s reaches its authenticated empty-state behavior', async (name, args) => {
  db.query.mockResolvedValue({ rows: [], rowCount: 0 });
  if (name === '_listAppointmentSchedule') {
    await expect(Query[name](null, args, { user: { id: 9 }, res: {} })).rejects.toThrow('GraphQL 404: Scheduler not found');
    return;
  }
  const result = await Query[name](null, args, { user: { id: 9 }, res: {} });
  if (name === '_getUserAppointmentStatus') {
    expect(result).toBeNull();
  } else if (name === '_checkDateOccupancy') {
    expect(result).toEqual({ count: 0 });
  } else {
    expect(result).toEqual([]);
  }
});

test('lists month availability in a transaction and releases its client', async () => {
  const client = { query: jest.fn()
    .mockResolvedValueOnce({ rows: [], rowCount: 1 })
    .mockResolvedValueOnce({ rows: [{ morningAllowed: true, afternoonAllowed: false }], rowCount: 1 })
    .mockResolvedValueOnce({ rows: [], rowCount: 0 })
    .mockResolvedValueOnce({ rows: [{ id: 8, morningAllowed: true }], rowCount: 1 })
    .mockResolvedValueOnce({ rows: [], rowCount: 1 }), release: jest.fn() };
  db.connect.mockResolvedValue(client);
  await expect(Query._listMonthAvailability(null, { schedulerId: 2, startDate: '2026-10-01', endDate: '2026-10-31' }, { user: { id: 9 }, res: {} })).resolves.toEqual([{ id: 8, morningAllowed: true }]);
  expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalled();
});

test.each([
  ['_updateScheduler', { schedulerId: 4, input: { label: 'Clinic' } }],
  ['_updateSchedulerRequirement', { schedulerId: 4, input: { label: 'Consent', notes: 'Updated' } }],
  ['_deleteSchedulerRequirement', { schedulerId: 4, label: 'Consent' }],
  ['_addEntryWhitelist', { schedulerId: 4, patientIds: [8] }],
  ['_removeEntryWhitelist', { schedulerId: 4, patientIds: [8] }],
  ['_updateDateIdentity', { schedulerId: 4, date: '2099-01-01', input: { morningAllowed: 5 } }],
])('%s rolls back its database edits when the audit cannot be saved', async (name, args) => {
  const client = { query: jest.fn(async () => ({ rowCount: 1, rows: [{ id: 4, patientId: 8, scheduledDate: '2099-01-01' }] })), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  db.setSystemAuditLog.mockRejectedValueOnce(Error('audit unavailable'));
  await expect(Mutation[name](null, args, { user: { id: 3 }, res: {} })).rejects.toThrow('audit unavailable');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 3, targetId: null }));
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});
