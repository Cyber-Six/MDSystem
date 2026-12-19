import {
  DEFAULT_ROLE_TEMPLATES,
  MODULE_PERMISSION_MAP,
  allKeys,
  allModules,
  clonePermissions,
  detectRole,
  expandModulePermissions,
  getModuleState,
  hasCustomPermissions,
  normalizePermissions,
  setModuleKeys,
} from './role-permissions';
import { templateSections, updateTemplatePermissions } from './template-workflow';
import permissionManual from './permission-manual.json';

test('documents every permission shown in Role Templates', () => {
  expect(Object.keys(permissionManual).sort()).toEqual(Object.keys(allKeys(false)).sort());
  expect(Object.values(permissionManual).every(description => description.trim().length > 0)).toBe(true);
});

test.each([
  ['Documents', ['Staff Documents', 'Patient Documents'], ['documents']],
  ['Patient Management', ['Patient Accounts', 'Current Sessions'], ['users']],
  ['System Management', ['System Catalog', 'System Schedules', 'System Status'], ['labels', 'programs', 'catalogs', 'schedules', 'system_status']],
])('%s groups every existing permission exactly once', (label, subgroupLabels, sourceModules) => {
  const section = templateSections.find(item => item.label === label);
  expect(section.modules.map(module => module.label)).toEqual(subgroupLabels);
  const expectedKeys = sourceModules.flatMap(id => MODULE_PERMISSION_MAP[id]).sort();
  expect(section.modules.flatMap(module => module.keys).sort()).toEqual(expectedKeys);
  expect([...section.keys].sort()).toEqual(expectedKeys);
});

test('splits catalog permissions without duplicating shared Record and Employee grants', () => {
  const system = templateSections.find(item => item.label === 'System Management');
  const catalog = system.modules.find(item => item.label === 'System Catalog');
  expect(catalog.groups.map(group => group.label)).toEqual([
    'Document Catalog', 'Record Catalog', 'Record and Employee Catalogs', 'Student Catalog',
  ]);
  expect(catalog.groups.flatMap(group => group.keys).sort()).toEqual([...catalog.keys].sort());
});

describe('role permission helpers', () => {
  it('creates maps for every mapped permission key', () => {
    const enabled = allKeys(true);
    expect(Object.keys(enabled)).toEqual(expect.arrayContaining(MODULE_PERMISSION_MAP.personalRecords));
    expect(Object.values(enabled)).toEqual(expect.arrayContaining([true]));
    expect(allModules(false)).toEqual(allKeys(false));
  });

  it('expands profile access independently of medical permissions', () => {
    const permissions = expandModulePermissions({ personalRecords: true, medicalRecords: false });
    expect(permissions.profile_allow_view).toBe(true);
    expect(permissions).not.toHaveProperty('patient_allow_search');
    expect(permissions.emr_allow_view).toBe(false);
    expect(permissions.emr_allow_edit).toBe(false);
  });

  it.each([
    [{}, 'personalRecords', 'off'],
    [{ profile_allow_view: true }, 'personalRecords', 'partial'],
    [Object.fromEntries(MODULE_PERMISSION_MAP.personalRecords.map((key) => [key, true])), 'personalRecords', 'on'],
    [{}, 'missing', 'off'],
  ])('reports module state %s', (permissions, moduleId, state) => {
    expect(getModuleState(permissions, moduleId)).toBe(state);
  });

  it('sets only the selected module keys', () => {
    const base = { unrelated: true, emr_allow_view: false };
    const updated = setModuleKeys(base, 'medicalRecords', true);
    expect(base.emr_allow_view).toBe(false);
    expect(updated.unrelated).toBe(true);
    expect(MODULE_PERMISSION_MAP.medicalRecords.every((key) => updated[key])).toBe(true);
    expect(setModuleKeys(base, 'unknown', false)).toEqual(base);
  });

  it('clones without retaining nested references', () => {
    const original = { nested: { enabled: true } };
    const cloned = clonePermissions(original);
    cloned.nested.enabled = false;
    expect(original.nested.enabled).toBe(true);
  });

  it('identifies template, custom, and missing-role permissions', () => {
    const doctor = DEFAULT_ROLE_TEMPLATES.find((role) => role.id === 'doctor');
    expect(detectRole(doctor.permissions)).toBe('doctor');
    expect(hasCustomPermissions(doctor.permissions, 'doctor')).toBe(false);
    expect(hasCustomPermissions({ ...doctor.permissions, emr_allow_view: false }, 'doctor')).toBe(true);
    expect(hasCustomPermissions({}, 'unknown')).toBe(true);
    expect(detectRole({})).toBe('custom');
  });

  it('normalizes known and arbitrary permission values to booleans', () => {
    const permissions = normalizePermissions({ emr_allow_view: 1, custom_key: 'yes' });
    expect(permissions.emr_allow_view).toBe(true);
    expect(permissions.custom_key).toBe(true);
    expect(permissions.emr_allow_edit).toBe(false);
    expect(normalizePermissions({}, true).emr_allow_edit).toBe(true);
  });
});

it.each(['errors', 'security', 'environment'])('links the %s grant only to System Status overview', suffix => {
  const key = 'system_status_allow_' + suffix;
  const initial = { schedules_allow_view: true };
  const enabled = updateTemplatePermissions(initial, [key], true);
  expect(enabled.linkedChanges).toEqual(['system_status_allow_view']);
  expect(enabled.permissions).toEqual({ ...initial, [key]: true, system_status_allow_view: true });
  const revoked = updateTemplatePermissions(enabled.permissions, ['system_status_allow_view'], false);
  expect(revoked.permissions).toEqual({ ...initial, [key]: false, system_status_allow_view: false });
});
