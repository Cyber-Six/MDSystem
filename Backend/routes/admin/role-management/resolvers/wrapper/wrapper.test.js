jest.mock('../../../../../config/query.js', () => ({ db: jest.fn(), connect: jest.fn(), query: jest.fn(), setSystemAuditLog: jest.fn(), findEmailByUserId: jest.fn(), findUserByEmail: jest.fn(), isActiveMedicalPersonnel: jest.fn(), isUserValidated: jest.fn(), getUserConsentStateByEmail: jest.fn() }));
jest.mock('../../../../../services/authorization/permit.js', () => ({
  rescopeStaffGrants: jest.fn(), applyTemplateToStaff: jest.fn(), setStaffPermissionsExtended: jest.fn(), clearMedicalPermits: jest.fn(),
  permissions: { is_admin: 'ADMIN' }, isMedicalPermitted: jest.fn(), MODULE_PERMISSION_MAP: {}, MODULE_LABELS: {}, PERMISSION_GROUP_DEFINITIONS: {},
}));
jest.mock('../../../../../config/redis.js', () => ({ rateLimitIP: jest.fn(), getAdminTransferSession: jest.fn(), isAdminTransferPasswordLocked: jest.fn(), recordAdminTransferAttempt: jest.fn(), getAdminActivePendingTransfer: jest.fn(), clearAdminTransferPasswordFailures: jest.fn(), createAdminTransferSession: jest.fn(), scanAllRefreshSessionsWithMeta: jest.fn().mockResolvedValue([]) }));
jest.mock('../../../../../services/email/emailservice.js', () => ({ enqueueAdminTransferEmail: jest.fn() }));
jest.mock('../../../../../config/sockets', () => ({ emitToUser: jest.fn() }));
jest.mock('../../../../../utils/security.js', () => ({ verifyPassword: jest.fn(), generateOTP: jest.fn() }));
jest.mock('../../../../../utils/logger.js', () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
jest.mock('../../../../../utils/graphql-helper.js', () => ({
  GraphQLError: jest.requireActual('../../../../../utils/graphql-helper.js').GraphQLError,
  throwGraphQLError: jest.fn(() => { const c = { message: jest.fn(), status: jest.fn(), throw: jest.fn() }; c.message.mockReturnValue(c); c.status.mockReturnValue(c); c.throw.mockImplementation(() => { throw new Error(`GraphQL ${c.status.mock.lastCall[0]}: ${c.message.mock.lastCall[0]}`); }); return c; }),
}));
jest.mock('dotenv', () => ({ config: jest.fn() }));

const db = require('../../../../../config/query.js');
const redis = require('../../../../../config/redis.js');
const { rateLimitIP } = redis;
const { enqueueAdminTransferEmail } = require('../../../../../services/email/emailservice.js');
const { isMedicalPermitted } = require('../../../../../services/authorization/permit.js');
const { verifyPassword, generateOTP } = require('../../../../../utils/security.js');
const { withEnvironment } = require('../../../../../test-support/fixtures.cjs');
const { Query, Mutation } = require('./wrapper.js');

beforeEach(() => jest.clearAllMocks());

test('setting and unsetting Superior updates the profile and restores the original Student type', async () => {
  let profile = 'Student';
  const client = {
    query: jest.fn(async (sql, params) => {
      if (sql.includes('FOR UPDATE OF uc, p')) return { rows: [{ identity: 'Student', profile }] };
      if (sql.includes('UPDATE "Patients"')) profile = params[0];
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  db.db.mockReturnValue({ connect: jest.fn().mockResolvedValue(client) });
  const context = { user: { id: '1' }, res: {} };

  await expect(Mutation._setUserSuperiorStatus(null, { userId: '12', superior: true }, context))
    .resolves.toMatchObject({ ok: true, patientType: 'Superior' });
  expect(profile).toBe('Superior');
  await expect(Mutation._setUserSuperiorStatus(null, { userId: '12', superior: true }, context))
    .resolves.toMatchObject({ ok: true, message: 'Account is already Protected.', patientType: 'Superior' });
  expect(client.query.mock.calls.filter(([sql]) => sql.includes('UPDATE "Patients"'))).toHaveLength(1);

  await expect(Mutation._setUserSuperiorStatus(null, { userId: '12', superior: false }, context))
    .resolves.toMatchObject({ ok: true, patientType: 'Student' });
  expect(profile).toBe('Student');
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

test('setting Superior rejects a missing patient profile and rolls back', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  db.db.mockReturnValue({ connect: jest.fn().mockResolvedValue(client) });

  await expect(Mutation._setUserSuperiorStatus(null, { userId: '12', superior: true }, { user: { id: '1' }, res: {} }))
    .rejects.toThrow('GraphQL 404: Patient account not found.');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.includes('UPDATE "Patients"'))).toBe(false);
  expect(client.release).toHaveBeenCalled();
});

test('patient account listing reads profile and creation date and filters by the saved patient profile', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ id: 12, type: 'Superior', name: 'Sample Patient', created_at: '2026-12-18T00:00:00.000Z' }] })
    .mockResolvedValueOnce({ rows: [{ total_count: 1 }] });
  const result = await Query._listUsers(null, { offset: 0, limit: 10, type: 'Superior' }, { user: { id: '1' }, res: {} });

  expect(result).toMatchObject({
    users: [{ id: '12', type: 'Superior', createdAt: '2026-12-18T00:00:00.000Z', hasOngoingSession: false }],
    totalCount: 1,
  });
  for (const [sql, params] of db.query.mock.calls) {
    expect(sql).toContain('LEFT JOIN "Patients" p ON p.id = uc.id');
    expect(sql).toContain('LOWER(CASE\n');
    expect(sql).toContain('COALESCE(p.profile::text, uc.identity::text');
    expect(params).toContain('Superior');
  }
});

test('rejects the bootstrap confirmation when bootstrap mode is disabled', async () => {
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

test.each([
  [true, false, true],
  [false, false, true],
  [false, true, true],
  [true, false, false],
  [false, true, false],
])('checks transfer enrollment (bootstrap=%s, current TOTP=%s, incoming TOTP=%s)', async (bootstrap, totp, incomingTotp) => {
  const restore = withEnvironment({ ALLOW_BOOTSTRAP_ADMIN: String(bootstrap), TOTP_ENCRYPTION_KEY: 'a'.repeat(64) });
  try {
    redis.isAdminTransferPasswordLocked.mockResolvedValueOnce({ locked: false });
    redis.recordAdminTransferAttempt.mockResolvedValueOnce({ allowed: true });
    redis.getAdminActivePendingTransfer.mockResolvedValueOnce({ hasPending: false });
    db.findEmailByUserId.mockResolvedValueOnce('current@example.test').mockResolvedValueOnce('incoming@example.test');
    db.findUserByEmail.mockResolvedValueOnce({ password_hash: 'synthetic-hash' });
    db.isActiveMedicalPersonnel.mockResolvedValueOnce(true);
    db.isUserValidated.mockResolvedValueOnce(true);
    db.getUserConsentStateByEmail.mockResolvedValueOnce({ allow_email_2fa: true, totp_enabled: incomingTotp });
    verifyPassword.mockResolvedValueOnce(true);
    if (!incomingTotp) {
      await expect(Mutation._initiateAdminTransfer(null, { newAdminUserId: '2', password: 'synthetic-password' },
        { user: { id: '1' }, res: {} })).rejects.toThrow('The incoming admin must enable an authenticator app');
      expect(redis.createAdminTransferSession).not.toHaveBeenCalled();
      expect(enqueueAdminTransferEmail).not.toHaveBeenCalled();
      return;
    }
    db.getUserConsentStateByEmail.mockResolvedValueOnce({ allow_email_2fa: !bootstrap && !totp, totp_enabled: totp });
    redis.createAdminTransferSession.mockImplementationOnce(async (_oldId, _newId, token) => token);
    if (!bootstrap && !totp) generateOTP.mockReturnValueOnce('12345678');
    const result = await Mutation._initiateAdminTransfer(null, { newAdminUserId: '2', password: 'synthetic-password' },
      { user: { id: '1' }, res: {} });
    expect(result).toMatchObject({ ok: true, bootstrapMode: bootstrap, verificationRequired: !bootstrap });
    if (totp) expect(result.transferKey).toMatch(/^[a-f0-9]{64}$/);
    else expect(result.transferKey).toBeNull();
    expect(verifyPassword).toHaveBeenCalledWith('synthetic-password', 'synthetic-hash');
    expect(redis.createAdminTransferSession).toHaveBeenCalledWith('1', '2', bootstrap ? 'BOOTSTRAP_ADMIN_TRANSFER' : (result.transferKey || '12345678'));
    if (bootstrap || totp) expect(enqueueAdminTransferEmail).not.toHaveBeenCalled();
    else expect(enqueueAdminTransferEmail).toHaveBeenCalledWith('current@example.test', '12345678', 'incoming@example.test');
  } finally {
    restore();
  }
});

test.each([
  [true, true, 'The incoming admin must enable an authenticator app'],
  [false, true, 'The incoming admin must enable an authenticator app'],
  [false, false, 'Admin transfer eligibility changed'],
])('checks locked transfer eligibility (bootstrap=%s, active outgoing admin=%s)', async (bootstrap, outgoingActive, message) => {
  const restore = withEnvironment({ ALLOW_BOOTSTRAP_ADMIN: String(bootstrap) });
  try {
    const client = { query: jest.fn(), release: jest.fn() };
    db.connect.mockResolvedValueOnce(client);
    redis.getAdminTransferSession.mockResolvedValueOnce({ oldAdminId: '1', newAdminId: '2' });
    isMedicalPermitted.mockResolvedValueOnce({ permitted: true });
    db.isActiveMedicalPersonnel.mockResolvedValueOnce(true);
    db.isUserValidated.mockResolvedValueOnce(true);
    client.query.mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [
        { id: 1, is_active: outgoingActive, credentials_status: 'Active', allow_email_2fa: true },
        { id: 2, is_active: true, credentials_status: 'Active', allow_email_2fa: true, totp_enabled: false },
      ] })
      .mockResolvedValueOnce({ rowCount: 1 });
    const verificationToken = bootstrap ? 'BOOTSTRAP_ADMIN_TRANSFER' : '12345678';
    await expect(Mutation._confirmAdminTransfer(null, { verificationToken }, { user: { id: '1' }, res: {} }))
      .rejects.toThrow(message);
    expect(client.query).toHaveBeenCalledWith(expect.stringContaining('FOR UPDATE OF mp, uc'), [[1, 2]]);
    expect(client.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO "rolesMap"'), expect.anything());
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  } finally {
    restore();
  }
});

test('requires a pending transfer even in bootstrap mode', async () => {
  const restore = withEnvironment({ ALLOW_BOOTSTRAP_ADMIN: 'true' });
  try {
    const client = { query: jest.fn(), release: jest.fn() };
    db.connect.mockResolvedValueOnce(client);
    redis.getAdminTransferSession.mockResolvedValueOnce(null);
    await expect(Mutation._confirmAdminTransfer(null, { verificationToken: 'BOOTSTRAP_ADMIN_TRANSFER' },
      { user: { id: '1' }, res: {} })).rejects.toThrow('Invalid or expired verification token.');
    expect(redis.getAdminTransferSession).toHaveBeenCalledWith('BOOTSTRAP_ADMIN_TRANSFER');
    expect(client.query).not.toHaveBeenCalledWith('BEGIN');
    expect(client.release).toHaveBeenCalled();
  } finally {
    restore();
  }
});

test('caps verification attempts per admin before opening a database connection', async () => {
  rateLimitIP.mockResolvedValueOnce(true);
  await expect(Mutation._confirmAdminTransfer(null, { verificationToken: '12345678' },
    { user: { id: 7 }, res: {} })).rejects.toThrow('GraphQL 429: Too many confirmation attempts');
  expect(rateLimitIP).toHaveBeenCalledWith('7', 'admin-transfer-confirm', 8, 300);
  expect(db.connect).not.toHaveBeenCalled();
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

test('includes staff login attempts and withholds legacy consultation details', async () => {
  const created_at = '2026-01-01T10:00:00Z';
  db.query
    .mockResolvedValueOnce({ rows: [{ id: '5' }] })
    .mockResolvedValueOnce({ rows: [{ total_count: 2 }] })
    .mockResolvedValueOnce({ rows: [
      { created_at, event_type: 'LOGIN', action: 'LOGIN_FAILED' },
      { created_at, event_type: 'CONSULTATION_MANAGEMENT', action: 'UPDATE_CONSULTATION_NOTES', payload: { notes: 'synthetic note' } },
    ] });
  const page = await Query._getSystemAuditLog(null, { medicalId: '5' }, { user: { id: 1 }, res: {} });
  expect(page.entries.map(({ action, payload }) => ({ action, payload }))).toEqual([
    { action: 'LOGIN_FAILED', payload: null },
    { action: 'UPDATE_CONSULTATION_NOTES', payload: null },
  ]);
  for (const [sql] of db.query.mock.calls.slice(1, 3)) {
    expect(sql).toContain('FROM "UserLoginAttempt"');
    expect(sql).toContain("type = 'Medical'");
  }
});

test('returns patient login and action events in a timestamp timeline and audits access', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ timestamp: '2026-01-01T10:00:00Z', kind: 'activity', label: 'CREATE_INITIAL_RECORD' }] });
  db.setSystemAuditLog.mockResolvedValueOnce(1);
  const result = await Query._patientActivityTimeline(null, { userId: '5', offset: 0, limit: 21, from: '2026-01-01T00:00:00Z' }, { user: { id: 1 }, res: {} });
  expect(result).toEqual([{ timestamp: '2026-01-01T10:00:00.000Z', kind: 'activity', label: 'CREATE_INITIAL_RECORD' }]);
  expect(db.query.mock.calls[0][0]).toContain('"changedBy"::text = \'Patient\'');
  expect(db.query.mock.calls[0][1]).toEqual(['5', 0, 21, new Date('2026-01-01T00:00:00Z'), null]);
  expect(db.setSystemAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'VIEW_PATIENT_ACTIVITY_LOG', actorId: 1, targetId: '5' }));
});

test('rejects invalid patient timeline ranges before querying', async () => {
  await expect(Query._patientActivityTimeline(null, { userId: '5', offset: 0, limit: 21, from: 'bad' }, { user: { id: 1 }, res: {} })).rejects.toThrow('Invalid timeline parameters');
  expect(db.query).not.toHaveBeenCalled();
});

test('does not return patient timeline events when auditing the read fails', async () => {
  db.query.mockResolvedValueOnce({ rows: [{ timestamp: '2026-01-01T10:00:00Z', kind: 'login', label: 'Successful login' }] });
  db.setSystemAuditLog.mockRejectedValueOnce(new Error('audit unavailable'));
  await expect(Query._patientActivityTimeline(null, { userId: '5', offset: 0, limit: 21 }, { user: { id: 1 }, res: {} })).rejects.toThrow('audit unavailable');
});

describe('staff assignment', () => {
  const permit = require('../../../../../services/authorization/permit.js');
  const helper = require('../../../../../utils/graphql-helper.js');
  const context = { user: { id: '1' }, res: { status: jest.fn() } };
  const input = { userId: '72', title: 'Staff', role: 'Nurse', designation: 'Manila', templateId: '7' };
  const create = overrides => Mutation._createMedicalPersonnel(null, { input: { ...input, ...overrides } }, context);
  let client, employee;
  beforeEach(() => {
    helper.throwGraphQLError.mockImplementation(jest.requireActual('../../../../../utils/graphql-helper.js').throwGraphQLError);
    employee = { identity: 'Employee' };
    client = {
      query: jest.fn(async sql => {
        if (sql.includes('FROM "rolesTemplate"')) return { rows: [{ id: 7 }] };
        if (sql.includes('FROM "UserCredentials"')) return { rows: [employee] };
        if (sql.includes('INSERT INTO "MedicalPersonnel"')) return { rows: [{ id: 72, ...input, is_active: true }] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    db.db.mockReturnValue({ connect: async () => client });
  });

  test('commits membership and scoped grants on one connection', async () => {
    await expect(create()).resolves.toMatchObject({ ok: true, personnel: { role: 'Nurse', isActive: true } });
    expect(permit.setStaffPermissionsExtended).toHaveBeenCalledWith(expect.objectContaining({ client, defaultBranch: 'Manila' }));
    expect(permit.applyTemplateToStaff).toHaveBeenCalledWith(expect.objectContaining({ client, templateId: 7, staffBranch: 'Manila' }));
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test.each([{ identity: 'Student' }, { medicalId: 72 }])('rejects ineligible or duplicate staff %j', async fields => {
    Object.assign(employee, fields);
    await expect(create()).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(permit.applyTemplateToStaff).not.toHaveBeenCalled();
  });

  test('rejects mismatched grants on creation and reassignment', async () => {
    await expect(create({ templateId: '8' })).rejects.toMatchObject({ extensions: { code: 'BAD_REQUEST' } });
    db.query.mockResolvedValueOnce({ rows: [{ id: 72, role: 'Assistant' }] });
    isMedicalPermitted.mockResolvedValueOnce({ permitted: false });
    await expect(Mutation._updateStaffAccount(null, { ...input, templateId: '8' }, context))
      .rejects.toMatchObject({ extensions: { code: 'BAD_REQUEST' } });
    expect(permit.clearMedicalPermits).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
  });

  test.each([true, false])('commits a branch change and notifies the user, with role change %s', async changeRole => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 72, designation: 'Both', role: 'Assistant', is_active: true }] });
    if (changeRole) isMedicalPermitted.mockResolvedValueOnce({ permitted: false });
    const readback = jest.spyOn(Query, '_getStaffAccount').mockResolvedValue({
      id: '72', role: changeRole ? 'Nurse' : 'Assistant', branch: 'Manila', status: 'Active',
    });
    try {
      const args = changeRole ? input : { userId: '72', designation: 'Manila' };
      await expect(Mutation._updateStaffAccount(null, args, context)).resolves.toMatchObject({ ok: true });
      expect(client.query).toHaveBeenLastCalledWith('COMMIT');
      if (changeRole) {
        expect(permit.applyTemplateToStaff).toHaveBeenCalledWith(expect.objectContaining({ client, staffBranch: 'Manila' }));
        expect(permit.rescopeStaffGrants).not.toHaveBeenCalled();
      } else {
        expect(permit.rescopeStaffGrants).toHaveBeenCalledWith(expect.objectContaining({ client, designation: 'Manila' }));
      }
      expect(require('../../../../../config/sockets').emitToUser).toHaveBeenCalledWith(
        '72', 'accountUpdated', expect.objectContaining({ newBranch: 'Manila' }));
    } finally {
      readback.mockRestore();
    }
  });

  test('inactive employees need a role for first activation, assigned staff remain suspended', async () => {
    const pending = { id: 72, identity: 'Employee', is_active: false, label_branch_map: {} };
    const suspended = { ...pending, id: 73, label_branch_map: { IS_STAFF: 'Manila' } };
    db.query.mockResolvedValueOnce({ rows: [pending, suspended] }).mockResolvedValue({ rows: [pending] });
    const list = await Query._listStaffAccounts(null, {}, context);
    expect(list.staff.map(row => row.status)).toEqual(['Pending', 'Suspended']);
    await expect(Query._getStaffAccount(null, { userId: '72' }, context)).resolves.toMatchObject({ status: 'Pending' });
    await expect(Mutation._updateStaffAccount(null, { userId: '72', status: 'Active' }, context))
      .rejects.toMatchObject({ extensions: { code: 'BAD_REQUEST' } });
    expect(client.query).not.toHaveBeenCalled();
  });

  test('rolls back the new account if grants fail', async () => {
    permit.applyTemplateToStaff.mockRejectedValueOnce(new Error('fixture failure'));
    await expect(create()).rejects.toThrow('Failed to create MedicalPersonnel record.');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
