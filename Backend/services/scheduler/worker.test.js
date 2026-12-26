jest.mock('../../config/db', () => ({ query: jest.fn() }));
jest.mock('../../config/query', () => ({ setSystemAuditLog: jest.fn() }));
jest.mock('./jobs', () => ({ email: jest.fn() }));
jest.mock('./patient-deletion', () => ({ deletePatientRecords: jest.fn() }));
const { tick } = require('./worker');
const { email } = require('./jobs');
const { setSystemAuditLog } = require('../../config/query');
const { deletePatientRecords } = require('./patient-deletion');
const { parseManilaDate } = require('./account-operations');

test('failed worker execution queues only failure dependents', async () => {
  const client = { query: jest.fn(async sql => ({ rows: [sql.startsWith('SELECT') ? { job: 'email', pattern: null } : { id: 1 }] })) };
  email.mockRejectedValueOnce(new Error('synthetic'));
  const log = jest.spyOn(console,'error').mockImplementation(() => {});
  try {
    await tick(client);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('after_failure=$2'), ['email',true]);
  } finally { log.mockRestore(); }
});

test('Manila one-time dates reject invalid calendar values and times in the past', () => {
  const now = Date.parse('2090-02-01T00:00:00Z');
  for (const value of ['2090-02-30T09:00', '2090-02-10T24:30', '2090-02-10T10:00Z', '2090-02-01T07:59']) {
    expect(() => parseManilaDate(value, now)).toThrow();
  }
  expect(parseManilaDate('2090-02-01T08:01', now).toISOString()).toBe('2090-02-01T00:01:00.000Z');
});

function accountClient(operation, config, actorIsAdmin = true, pattern = null) {
  const task = { pattern, job: 'account:test', account_operation: operation, operation_config: config, authorized_by: 7 };
  let pending = true;
  return { query: jest.fn(async sql => {
    if (sql.includes('SELECT * FROM service_schedule')) {
      const rows = pending ? [task] : [];
      pending = false;
      return { rows };
    }
    if (sql.includes('INSERT INTO schedule_run')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT mp.id')) return { rowCount: Number(actorIsAdmin) };
    if (sql.includes('FOR UPDATE OF uc')) return { rows: [{ id: 21, identity: 'Student', status: 'Inactive' }] };
    if (sql.includes('WITH scoped AS')) return { rows: [{ scoped: 4, updated: 2 }] };
    return { rows: [] };
  }) };
}

test('runs an overdue one-time scope once, preserves locks and records the same transaction outcome', async () => {
  const client = accountClient('semester-inactivation', { branch: 'Both', identities: ['Student', 'Employee'] });
  await expect(tick(client)).resolves.toBe(true);
  await expect(tick(client)).resolves.toBe(false);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('next_run<=now()'));
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('enabled=false,next_run=NULL'), ['account:test']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("NOT IN ('Inactive', 'Locked')"), [['Student', 'Employee'], 'Both', null]);
  expect(setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 7, eventType: 'SEMESTER_INACTIVATION' }));
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("status='Succeeded'"), [1, '2 of 4 accounts set to Inactive']);
});

test('rechecks eligibility at execution, deletes only remaining patients and handles rollback', async () => {
  const client = accountClient('account-deletion', { ids: [21, 22] });
  await tick(client);
  expect(deletePatientRecords).toHaveBeenCalledWith(client, ['21']);
  expect(setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ client, actorId: 7, eventType: 'ACCOUNT_HARD_DELETE' }));
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("status='Succeeded'"), [1, '1 deleted, 1 skipped']);

  const failed = accountClient('account-deletion', { ids: [21, 22] });
  deletePatientRecords.mockRejectedValueOnce(new Error('synthetic foreign key failure'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await tick(failed);
    expect(failed.query).toHaveBeenCalledWith('ROLLBACK');
    expect(failed.query).toHaveBeenCalledWith(expect.stringContaining("status='Failed'"), [1, expect.stringContaining('failed')]);
    expect(failed.query).not.toHaveBeenCalledWith(expect.stringContaining("status='Succeeded'"), expect.anything());
    await expect(tick(failed)).resolves.toBe(false);
  } finally { log.mockRestore(); }
});

test('rejects an account schedule when its authorizing administrator has lost access', async () => {
  const client = accountClient('account-deletion', { ids: [21] }, false);
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await tick(client);
    expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE OF uc'), expect.anything());
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining("status='Failed'"), [1, 'The authorizing administrator no longer has access.']);
  } finally { log.mockRestore(); }
});

test('a recurring account operation advances without consuming the saved scope', async () => {
  const client = accountClient('account-deletion', { inactiveMonths: 12, noLoginMonths: 12 }, true, '0 6 * * 1');
  await tick(client);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('next_run=CASE'), ['account:test', expect.any(Date)]);
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('enabled=false'), expect.anything());
});

test('a one-time copy executes the base handler and consumes only its own timer', async () => {
  const task = { job: 'email:copy', source_job: 'email', run_at: new Date(), requested_by: 7 };
  const client = { query: jest.fn(async sql => ({ rows: [sql.startsWith('SELECT') ? task : { id: 1 }] })) };
  email.mockResolvedValueOnce('Mailbox checked');
  await tick(client);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('enabled=COALESCE'), ['email:copy']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE schedule_run'), [1, 'Succeeded', 'Mailbox checked']);
});

test('blocks old repeating semester jobs before touching accounts', async () => {
  const client = accountClient('semester-inactivation', { branch: 'Both', identities: ['Student'] }, true, '0 6 * * 1');
  await tick(client);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining('enabled=false'), ['account:test']);
  expect(client.query).toHaveBeenCalledWith(expect.stringContaining("'Failed'"), expect.arrayContaining([expect.stringContaining('one-time')]));
  expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('WITH scoped AS'), expect.anything());
});
