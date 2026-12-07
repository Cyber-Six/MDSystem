jest.mock('../../../../../config/query.js', () => ({ connect: jest.fn(), query: jest.fn(), setSystemAuditLog: jest.fn() }));
jest.mock('../../../../../services/authorization/permit.js', () => ({
  permissions: { is_admin: 'ADMIN' }, MODULE_PERMISSION_MAP: {}, MODULE_LABELS: {}, PERMISSION_GROUP_DEFINITIONS: {},
}));
jest.mock('../../../../../config/redis.js', () => ({}));
jest.mock('../../../../../services/email/emailservice.js', () => ({}));
jest.mock('../../../../../config/sockets', () => ({}));
jest.mock('../../../../../utils/security.js', () => ({}));
jest.mock('../../../../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../../../../utils/graphql-helper.js', () => ({
  throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`GraphQL ${c.status.mock.lastCall[0]}: ${c.message.mock.lastCall[0]}`); }); return c; }),
}));
jest.mock('dotenv', () => ({ config: jest.fn() }));

const db = require('../../../../../config/query.js');
const { withEnvironment } = require('../../../../../test-support/fixtures.cjs');
const { Query, Mutation } = require('./wrapper.js');

beforeEach(() => jest.clearAllMocks());

test('rejects confirmation of an outstanding bootstrap transfer after bootstrap mode is disabled', async () => {
  const restore = withEnvironment({ ALLOW_BOOTSTRAP_ADMIN: 'false' });
  try {
    await expect(Mutation._confirmAdminTransfer(
      null,
      { verificationToken: 'BOOTSTRAP_ADMIN_TRANSFER' },
      { user: { id: 1 }, res: {} },
    )).rejects.toThrow('GraphQL 400: Invalid or expired verification token.');
    expect(db.connect).not.toHaveBeenCalled();
  } finally {
    restore();
  }
});

test('lists staff accounts and normalizes permission, name, branch, and status fields', async () => {
  db.query.mockResolvedValue({ rows: [
    { id: 3, email: 'staff@example.test', identity: 'Employee', credentials_status: 'Active', first_name: 'Ada', middle_name: 'Byron', last_name: 'Lovelace', branch: 'Manila', is_active: true, personnel_role: 'Nurse', label_branch_map: '{}' },
    { id: 4, email: 'staff2@example.test', identity: 'Student', credentials_status: 'Unverified', is_active: false, label_branch_map: null },
  ] });
  const response = await Query._listStaffAccounts(null, { status: 'Active', location: 'Manila' }, { user: { id: 1 }, res: {} });
  expect(response.count).toBe(2);
  expect(response.staff[0]).toMatchObject({ id: '3', name: 'Ada B. Lovelace', role: 'Nurse', branch: 'Manila', status: 'Active', permissions: { count: 1 } });
  expect(response.staff[1]).toMatchObject({ id: '4', name: 'staff2@example.test', branch: 'Both', status: 'Suspended', lastLogin: null });
  expect(db.query.mock.calls[0][0]).toContain('LEFT JOIN "UsersPersonal" up ON up.id = uc.id');
  expect(db.query.mock.calls[0][1]).toEqual(['Active', 'Manila']);
});

test('accepts serialized permission maps and reports malformed stored maps', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 1, email: 'a@test', first_name: null, last_name: null, is_active: true, label_branch_map: '{"ADMIN":"Both"}' }] });
  const { staff } = await Query._listStaffAccounts(null, {}, { user: {}, res: {} });
  expect(staff[0].permissions.permissions[0]).toMatchObject({ key: 'is_admin', enabled: true, branch: 'Both' });
  db.query.mockResolvedValueOnce({ rows: [{ id: 2, email: 'b@test', is_active: true, label_branch_map: '{bad json' }] });
  await expect(Query._listStaffAccounts(null, {}, { user: {}, res: {} })).rejects.toThrow();
});

test('audits staff activity log reads and excludes access events from the feed', async () => {
  db.query
    .mockResolvedValueOnce({ rows: [{ id: '5', email: 'staff@example.test' }] })
    .mockResolvedValueOnce({ rows: [{ total_count: 0 }] })
    .mockResolvedValueOnce({ rows: [] });
  db.setSystemAuditLog.mockResolvedValueOnce(1);
  const page = await Query._getSystemAuditLog(null, { medicalId: '5', page: 2, pageSize: 20, actionKeyword: 'approve' }, { user: { id: 1 }, res: {} });
  expect(page).toMatchObject({ entries: [], totalCount: 0, page: 2, pageSize: 20 });
  expect(db.query.mock.calls[1][0]).toContain("<> 'AUDIT_LOG_ACCESS'");
  expect(db.query.mock.calls[2][0]).toContain("<> 'AUDIT_LOG_ACCESS'");
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({
    eventType: 'AUDIT_LOG_ACCESS', actorId: 1, targetId: '5', action: 'VIEW_STAFF_ACTIVITY_LOG',
    details: expect.stringContaining('"actionKeyword":"approve"'),
  }));
});
