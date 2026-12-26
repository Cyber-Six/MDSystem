jest.mock('../../config/db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../../utils/logger', () => ({ error: jest.fn(), info: jest.fn(), debug: jest.fn(), warn: jest.fn() }));

const permit = require('./permit');

test('normalizes flat and grouped document permissions with explicit child precedence', () => {
  const result = permit.normalizeTemplatePermissionsInput({
    defaultBranch: 'Manila',
    permissionsList: [{ key: 'document_allow_view', enabled: false }, null],
    permissionGroups: [{ groupId: 'documents', enabled: true, branch: 'Both', children: [{ key: 'document_allow_view', enabled: false, branch: 'QuezonCity' }] }],
  });
  expect(result).toEqual(expect.arrayContaining([
    { key: 'document_allow_view', enabled: false, branch: 'QuezonCity' },
    { key: 'document_allow_upload', enabled: true, branch: 'Both' },
  ]));
  expect(permit.buildPermissionGroups(result)).toEqual([expect.objectContaining({ id: 'documents', enabled: true, fullyEnabled: false, childCount: 12 })]);
});

test('rejects invalid permission and group assignments and resolves overlapping module permissions', () => {
  expect(() => permit.normalizeTemplatePermissionsInput({ permissionsList: [{ key: 'no_such_permission' }] })).toThrow('Invalid permission key');
  expect(() => permit.normalizeTemplatePermissionsInput({ permissionGroups: [{ groupId: 'unknown' }] })).toThrow('Invalid permission group');
  expect(() => permit.normalizeTemplatePermissionsInput({ permissionGroups: [{ groupId: 'documents', children: [{ key: 'is_admin', enabled: true }] }] })).toThrow('is not part of group');
  const resolved = permit.resolveModulePermissions([{ moduleId: 'personalRecords', enabled: true }, { moduleId: 'medicalRecords', enabled: false }]);
  expect(resolved.find(permission => permission.key === 'emr_allow_view').enabled).toBe(false);
  expect(permit.MODULE_LABELS.documents).toBe('Documents');
});

test('staff action catalog matches the portal and RPi migration', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '../../..');
  const registry = require('./actions.json');
  const portalRegistry = JSON.parse(fs.readFileSync(path.join(root, 'mds-staff/src/modules/role-management/actions.json'), 'utf8'));
  const migration = ['20261216_staff_actions', '20261219_patient_account_access', '20261219_system_status']
    .map(file => fs.readFileSync(path.join(root, 'schemas/migrations', file + '.psql'), 'utf8')).join('\n');
  const actions = registry.flatMap(group => Object.entries(group.actions));
  expect(portalRegistry).toEqual(registry);
  expect(new Set(actions.map(([, action]) => action.label)).size).toBe(actions.length);
  for (const [key, action] of actions) {
    expect(permit.permissions[key]).toBe(action.label);
    expect(action.label.length).toBeLessThanOrEqual(50);
    expect(migration).toContain("('" + action.label + "',");
  }
  for (const key of ['is_admin', 'is_staff', 'role_management_allow_access', 'role_management_allow_edit']) {
    expect(actions.map(([action]) => action)).not.toContain(key);
  }
});

test('branch changes respect restricted templates, direct grants and global actions', async () => {
  const { permissions: p } = permit;
  const client = { query: jest.fn(async (sql, args) => {
    if (sql.includes('FOR UPDATE OF rm')) return { rows: [
      { label: p.is_staff, branch: 'Manila' },
      { label: p.inventory_allow_view, branch: 'Manila', templateBranch: 'Manila' },
      { label: p.document_allow_view, branch: 'Manila' },
      { label: p.system_status_allow_view, branch: 'Both', templateBranch: 'Both' },
    ] };
    if (sql.includes('SELECT label')) return { rows: args[0].map(label => ({ label })) };
    return { rows: [] };
  }) };
  const change = designation => permit.rescopeStaffGrants({ client, personnelId: '72', assignedBy: '1', designation });
  await expect(change('Both')).resolves.toEqual({ inserted: [{ label: p.is_staff, branch: 'Both' }], deleted: [] });
  await expect(change('QuezonCity')).resolves.toEqual({
    inserted: [{ label: p.is_staff, branch: 'QuezonCity' }],
    deleted: [p.inventory_allow_view, p.document_allow_view],
  });
});
