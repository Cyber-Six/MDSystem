jest.mock('../../../../config/query.js', () => ({ query: jest.fn(), connect: jest.fn(), getUserBranch: jest.fn(), getUserPatientType: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../utils/graphql-helper.js', () => ({ GraphQLError: Error, throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`GraphQL ${c.status.mock.lastCall[0]}: ${c.message.mock.lastCall[0]}`); }); return c; }) }));
jest.mock('../../../../utils/logger.js', () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() }));
jest.mock('../../../../config/multer.js', () => ({ copyStagedFile: jest.fn(), unstageFile: jest.fn(), deleteFile: jest.fn() }));
jest.mock('./helper.js', () => ({ decodeSchedulingFlags: jest.fn(flags => flags ? ['Monday'] : []), encodeSchedulingFlags: jest.fn(), validateSchedulerDate: jest.fn(), getAppointmentCounts: jest.fn(), isWithinFutureTimeframe: jest.fn(), validateSatisfiedAllRequirements: jest.fn(), insertSlotCustomDates: jest.fn(), insertSchedulerWhitelist: jest.fn() }));
jest.mock('dotenv', () => ({ config: jest.fn() }));

const db = require('../../../../config/query.js');
const { Query, Mutation } = require('./wrapper.js');
const helper = require('./helper.js');

beforeEach(() => jest.clearAllMocks());

test.each([0, 1])('scheduler deletion preserves history and blocks active bookings (count=%i)', async rowCount => {
  const client = {
    query: jest.fn().mockResolvedValue({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ location: 'Arlegui' }] })
      .mockResolvedValueOnce({ rowCount }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  const result = Mutation._deleteScheduler(null, { schedulerId: 2, location: 'Arlegui' }, { user: { id: 3 }, res: {} });
  if (rowCount) {
    await expect(result).rejects.toThrow('Cancel all active appointments');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(db.setSystemAuditLog).not.toHaveBeenCalled();
  } else {
    await expect(result).resolves.toBe(true);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('"deletedAt" = NOW()'), [2]);
    expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      client, actorId: 3, action: 'DELETE_APPOINTMENT_SCHEDULER',
      details: JSON.stringify({ schedulerId: 2, historyPreserved: true }),
    }));
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  }
  expect(client.query.mock.calls[2][0]).toContain("ps.status IN ('Pending', 'Scheduled', 'InProgress')");
  expect(client.query.mock.calls.every(([sql]) => !sql.includes('DELETE FROM'))).toBe(true);
});

test('scheduler cancellation writes a scoped audit and closes bookings in the same transaction', async () => {
  const appointments = [{ id: 42, patientId: 9 }];
  const client = {
    query: jest.fn().mockResolvedValue({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ location: 'Arlegui' }] })
      .mockResolvedValueOnce({ rows: appointments }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  const { reason } = await Mutation._cancelSchedulerAppointments(null, {
    schedulerId: 2, location: 'Arlegui', permittedPatientIds: new Set([9]),
  }, { user: { id: 3 }, res: {} });
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("status = 'CancelledByMedical'"), [reason, 3, [42]]);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('SET "isActive" = false'), [2]);
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    client, actorId: 3, action: 'CANCEL_SCHEDULER_APPOINTMENTS',
    details: JSON.stringify({ schedulerId: 2, cancelledCount: 1, appointmentIds: [42], schedulerDeactivated: true }),
  }));
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
});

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

test('counts the same eligible schedulers as the patient list', async () => {
  db.getUserBranch.mockResolvedValue('Manila');
  db.getUserPatientType.mockResolvedValue('Employee');
  db.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ total: 9 }] });
  const context = { user: { id: 9 }, res: {} };
  await Query._listOpenAppointments(null, { offset: 4, limit: 5 }, context);
  await expect(Query._listOpenAppointments(null, { countOnly: true }, context)).resolves.toBe(9);
  const [listQuery, countQuery] = db.query.mock.calls.map(([sql]) => sql);
  expect(countQuery.split('WHERE')[1].split('LIMIT')[0].trim()).toBe(listQuery.split('WHERE')[1].split('ORDER BY')[0].trim());
  expect(db.query.mock.calls[1][1]).toEqual([9, 1, 0, 'Manila', 'Employee', null]);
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
  ['_deleteScheduler', { schedulerId: 4, location: 'Arlegui' }],
  ['_cancelSchedulerAppointments', { schedulerId: 4, location: 'Arlegui', permittedPatientIds: new Set([8]) }],
  ['_updateSchedulerRequirement', { schedulerId: 4, input: { label: 'Consent', notes: 'Updated' } }],
  ['_deleteSchedulerRequirement', { schedulerId: 4, label: 'Consent' }],
  ['_addEntryWhitelist', { schedulerId: 4, patientIds: [8] }],
  ['_removeEntryWhitelist', { schedulerId: 4, patientIds: [8] }],
  ['_updateDateIdentity', { schedulerId: 4, date: '2099-01-01', input: { morningAllowed: 5 } }],
])('%s rolls back its database edits when the audit cannot be saved', async (name, args) => {
  const client = { query: jest.fn(async sql => sql.includes('SELECT 1') && name === '_deleteScheduler'
    ? { rowCount: 0, rows: [] }
    : { rowCount: 1, rows: [{ id: 4, patientId: 8, location: 'Arlegui', scheduledDate: '2099-01-01' }] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  db.setSystemAuditLog.mockRejectedValueOnce(Error('audit unavailable'));
  await expect(Mutation[name](null, args, { user: { id: 3 }, res: {} })).rejects.toThrow('audit unavailable');
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 3, targetId: null }));
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('removing a scheduler requirement keeps submitted appointment files linked', async () => {
  const client = {
    query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 7 }] }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._deleteSchedulerRequirement(null, { schedulerId: 4, label: 'Consent' }, { user: { id: 3 }, res: {} }))
    .resolves.toBe(true);
  expect(client.query.mock.calls.map(([sql]) => sql).join('\n')).not.toContain('"patientScheduleRequirement"');
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('SET "isActive" = false'), [7]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
});

test('creates scheduler date flags and capacities in the creation transaction', async () => {
  const customDates = [
    { scheduledDate: '2099-01-05', type: 'Exclude' },
    { scheduledDate: '2099-01-06', type: 'Include', morningAllowed: 0, afternoonAllowed: 8 },
  ];
  helper.encodeSchedulingFlags.mockReturnValueOnce(1);
  const client = { query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ id: 7 }] }), release: jest.fn() };
  db.connect.mockResolvedValueOnce(client);
  await Mutation._createScheduler(null, {
    input: { label: 'Clinic', location: 'Arlegui', schedulePerWeek: ['Monday'], morningAllowed: 20, afternoonAllowed: 15, customDates },
  }, { user: { id: 3 }, res: {} });
  expect(helper.insertSlotCustomDates).toHaveBeenCalledWith(7, [
    { ...customDates[0], morningAllowed: 20, afternoonAllowed: 15 },
    customDates[1],
  ], client);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "ScheduleDateEntity"'), [7, '2099-01-05', 20, 15]);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "ScheduleDateEntity"'), [7, '2099-01-06', 0, 8]);
  expect(client.query).toHaveBeenLastCalledWith('COMMIT');
});

test('excluding an existing date preserves its capacity and appointment references', async () => {
  const date = '2099-01-05';
  const client = {
    query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ morningAllowed: 20, afternoonAllowed: 15 }] }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  db.query.mockResolvedValueOnce({ rows: [{ scheduledDate: date, type: 'Exclude', morningAllowed: 7, afternoonAllowed: 4 }] });
  await expect(Mutation._setCustomDates(null, {
    schedulerId: 7, dates: [{ scheduledDate: date, type: 'Exclude' }],
  }, { user: { id: 3 }, res: {} })).resolves.toEqual([
    { scheduledDate: date, type: 'Exclude', morningAllowed: 7, afternoonAllowed: 4 },
  ]);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('FOR NO KEY UPDATE'), [7]);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "SlotCustomDate"'), [7, date, 'Exclude']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('CASE WHEN $5'), [7, date, 20, 15, true]);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('"patientSlot"'))).toBe(false);
});

test('a booking that passed preflight is rejected when the date closes before the scheduler lock', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
  helper.validateSchedulerDate.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  helper.isWithinFutureTimeframe.mockReturnValueOnce(true);
  const client = {
    query: jest.fn(async sql => sql.includes('FOR SHARE')
      ? { rowCount: 1, rows: [{ id: 1 }] }
      : { rows: [] }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._submitAppointment(null, {
    schedulerId: 1, date: '2099-01-05', session: 'Morning', requirements: [],
  }, { user: { id: 2 }, res: {} })).rejects.toThrow('Invalid date for scheduler');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO "patientSlot"'))).toBe(false);
});

test.each([false, true])('booking uses transactional requirement rows and keeps staged originals on rollback (rollback=%s)', async rollback => {
  const media = require('../../../../config/multer.js');
  const input = { schedulerId: 1, date: '2099-01-01', session: 'Morning', requirements: [{ scheduleRequirementId: '3', filename: 'staged' }] };
  const saved = { id: 17, filename: 'copied' };
  db.query.mockResolvedValueOnce({ rows: [{ id: 1, location: 'Arlegui' }] });
  helper.validateSchedulerDate.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
  helper.isWithinFutureTimeframe.mockReturnValueOnce(true);
  media.copyStagedFile.mockResolvedValueOnce('copied');
  const client = {
    query: jest.fn(async sql => {
      if (sql.includes('FOR SHARE')) return { rowCount: 1, rows: [{ id: 1 }] };
      if (sql.includes('SELECT * FROM "ScheduleDateEntity"')) return { rowCount: 1, rows: [{ id: 8, morningAllowed: 1 }] };
      if (sql.includes('COUNT(*) FILTER')) return { rows: [{ morningUsed: 0, afternoonUsed: 0 }] };
      if (sql.includes('INSERT INTO "patientSlot"')) return { rows: [{ id: 9 }] };
      if (sql.includes('INSERT INTO "patientScheduleRequirement"')) return { rows: [saved] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  if (rollback) db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit unavailable'));
  else media.unstageFile.mockRejectedValueOnce(new Error('staging unavailable'));

  const booking = Mutation._submitAppointment(null, input, { user: { id: 2 }, res: {} });
  if (rollback) {
    await expect(booking).rejects.toThrow('audit unavailable');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(media.deleteFile).toHaveBeenCalledWith('appointmentRequirement', 'copied');
    expect(media.unstageFile).not.toHaveBeenCalled();
  } else {
    await expect(booking).resolves.toMatchObject({ id: 9, requirements: [saved] });
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(media.unstageFile).toHaveBeenCalledWith(2, 'staged');
    expect(media.deleteFile).not.toHaveBeenCalled();
  }
  expect(db.query).toHaveBeenCalledTimes(1);
  expect(helper.validateSatisfiedAllRequirements).toHaveBeenCalledWith(1, input.requirements, {}, client);
  expect(helper.validateSchedulerDate).toHaveBeenLastCalledWith(1, input.date, client);
  expect(input.requirements[0].filename).toBe('staged');
});

test('a past check-in requires an audited completion reason', async () => {
  const visit = { rows: [{ status: 'InProgress', arrived_at: '2026-01-02 08:00:00', today: false, past: true }] };
  const makeClient = () => ({ query: jest.fn().mockResolvedValue({}).mockResolvedValueOnce({})
    .mockResolvedValueOnce(visit), release: jest.fn() });
  const args = { slotId: 9, status: 'Completed' };
  const context = { user: { id: 4 }, res: {} };
  const rejected = makeClient();
  db.connect.mockResolvedValueOnce(rejected);
  await expect(Mutation._respondAppointment(null, { ...args, notes: '  ' }, context)).rejects.toThrow('Enter a reason');
  expect(rejected.query).toHaveBeenLastCalledWith('ROLLBACK');
  const accepted = makeClient();
  accepted.query.mockResolvedValueOnce({ rows: [{ id: 9, patientId: 2, status: 'Completed' }] })
    .mockResolvedValueOnce({ rows: [{ name: 'Staff Fixture' }] });
  db.connect.mockResolvedValueOnce(accepted);
  await expect(Mutation._respondAppointment(null, { ...args, notes: 'Checkout missed' }, context))
    .resolves.toMatchObject({ status: 'Completed' });
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    details: expect.stringContaining('Checkout missed'),
  }));
  expect(accepted.query).toHaveBeenLastCalledWith('COMMIT');
});

test('staff approval rolls back if the approver lookup fails', async () => {
  const client = {
    query: jest.fn()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ status: 'Pending' }] })
      .mockResolvedValueOnce({ rows: [{ id: 9, patientId: 2 }] })
      .mockRejectedValueOnce(new Error('read failed')),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);
  await expect(Mutation._respondAppointment(null, { slotId: 9, status: 'Scheduled' }, { user: { id: 4 }, res: {} })).rejects.toThrow('read failed');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  expect(db.query).not.toHaveBeenCalled();
});

test('returns actual occupancy if a booking creates the date during an availability lookup', async () => {
  const schedule = { id: 8, morningAllowed: 1 };
  db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] })
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ morningAllowed: 1, afternoonAllowed: 1 }] })
    .mockResolvedValueOnce({ rowCount: 0, rows: [] })
    .mockResolvedValueOnce({ rowCount: 1, rows: [schedule] });
  helper.getAppointmentCounts.mockResolvedValueOnce({ morningPending: 1 });
  await expect(Query._listAppointmentSchedule(null,
    { schedulerId: 2, date: '2026-12-05', skipTimeframe: true },
    { user: { id: 9 }, res: {} })).resolves.toEqual({ ...schedule, morningPending: 1 });
  expect(db.query.mock.calls[2][0]).toContain('ON CONFLICT');
});

test.each([
  [[{ sameScheduler: true }], 'You already have an active appointment for this appointment type.'],
  [Array.from({ length: 3 }, () => ({ sameScheduler: false })), 'You can have up to 3 active appointments.'],
])('booking rolls back when the active appointment policy denies the request (%#)', async (rows, message) => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 1, location: 'Arlegui' }] });
  helper.validateSchedulerDate.mockResolvedValueOnce(true);
  helper.isWithinFutureTimeframe.mockReturnValueOnce(true);
  const client = {
    query: jest.fn(async sql => sql.includes('"sameScheduler"') ? { rows } : undefined),
    release: jest.fn(),
  };
  db.connect.mockResolvedValueOnce(client);

  await expect(Mutation._submitAppointment(null, {
    schedulerId: 1, date: '2099-01-01', session: 'Morning', requirements: [],
  }, { user: { id: 2 }, res: {} })).rejects.toThrow(message);
  expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
    'BEGIN',
    expect.stringContaining('FOR NO KEY UPDATE'),
    expect.stringContaining('"sameScheduler"'),
    'ROLLBACK',
  ]);
  expect(client.release).toHaveBeenCalled();
});
