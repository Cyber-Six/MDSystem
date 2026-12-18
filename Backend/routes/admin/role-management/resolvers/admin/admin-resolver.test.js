const mockQueryDelegates = {};
const mockMutationDelegates = {};
const delegateProxy = delegates => new Proxy({}, { get(_target, name) { return delegates[name] ||= jest.fn(); } });
jest.mock('../wrapper/wrapper.js', () => ({ Query: delegateProxy(mockQueryDelegates), Mutation: delegateProxy(mockMutationDelegates) }));
jest.mock('../../../../../services/authorization/permit.js', () => ({ permissions: { is_admin: 'IS_ADMIN', users_allow_view: 'VIEW_USERS' }, isMedicalPermitted: jest.fn() }));

const Wrapper = require('../wrapper/wrapper.js');
const permit = require('../../../../../services/authorization/permit.js');
const { Query, Mutation } = require('./admin-resolver.js');
const context = (user = { id: 5 }) => ({ user, res: { status: jest.fn().mockReturnThis() } });
beforeEach(() => { jest.clearAllMocks(); permit.isMedicalPermitted.mockResolvedValue({ permitted: true }); });

test.each([['Query', Query], ['Mutation', Mutation]])('all %s operations enforce admin permission and pass exact arguments to their wrapper', async (kind, operations) => {
  const ctx = context(); const args = { sample: 8 }; const root = { root: true };
  for (const [name, operation] of Object.entries(operations)) {
    const delegate = Wrapper[kind][`_${name}`];
    const result = { operation: name };
    delegate.mockResolvedValueOnce(result);
    expect(await operation(root, args, ctx)).toBe(result);
    expect(delegate).toHaveBeenLastCalledWith(root, args, ctx);
  }
  expect(permit.isMedicalPermitted).toHaveBeenCalledTimes(Object.keys(operations).length);
  expect(permit.isMedicalPermitted).toHaveBeenCalledWith(5, 'IS_ADMIN');
});

test.each([['Query', Query], ['Mutation', Mutation]])('anonymous callers cannot invoke any %s operation', async (kind, operations) => {
  const ctx = context(null);
  for (const operation of Object.values(operations)) await expect(operation(null, {}, ctx)).rejects.toThrow('Unauthorized');
  expect(permit.isMedicalPermitted).not.toHaveBeenCalled();
  for (const name of Object.keys(operations)) expect(Wrapper[kind][`_${name}`]).not.toHaveBeenCalled();
});

test.each([['Query', Query], ['Mutation', Mutation]])('staff without grants cannot invoke any %s operation', async (kind, operations) => {
  permit.isMedicalPermitted.mockResolvedValue({ permitted: false });
  const ctx = context();
  for (const operation of Object.values(operations)) await expect(operation(null, {}, ctx)).rejects.toThrow(/Admin access required|Access denied/);
  for (const name of Object.keys(operations)) expect(Wrapper[kind][`_${name}`]).not.toHaveBeenCalled();
});

test('a delegated user directory grant leaves role templates restricted', async () => {
  permit.isMedicalPermitted.mockImplementation(async (_, label) => ({
    permitted: label === 'VIEW_USERS', branch: 'Both',
  }));
  Wrapper.Query._listUsers.mockResolvedValueOnce({ users: [] });
  await expect(Query.listUsers(null, {}, context())).resolves.toEqual({ users: [] });
  await expect(Query.listPermissionTemplates(null, {}, context())).rejects.toThrow('Admin access required.');
  expect(Wrapper.Query._listPermissionTemplates).not.toHaveBeenCalled();
});

test('a campus grant cannot open the cross-campus user directory', async () => {
  permit.isMedicalPermitted.mockImplementation(async (_, label) => ({
    permitted: label === 'VIEW_USERS', branch: 'Manila',
  }));
  await expect(Query.listUsers(null, {}, context())).rejects.toThrow('Access denied');
  expect(Wrapper.Query._listUsers).not.toHaveBeenCalled();
});

test('delegated staff operations cannot manage staff accounts or sessions', async () => {
  permit.isMedicalPermitted.mockImplementation(async (_, label) => ({ permitted: label !== 'IS_ADMIN', branch: 'Both' }));
  const args = { userId: '12', input: { title: 'Example' } };
  for (const operation of [Query.listMedicalPersonnel, Query.getMedicalPersonnel, Query.listStaffSessions, Query.getSystemAuditLog,
    Mutation.updateMedicalPersonnel, Mutation.rotateStaffAnchor]) {
    await expect(operation(null, args, context())).rejects.toThrow('Admin access required.');
  }
});
