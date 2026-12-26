import { MODULE_PERMISSION_MAP, PERMISSION_MODULES } from './role-permissions';
import workflow from './template-workflow.json';

const combinedModules = new Map([
  ['Patient Records', ['personalRecords', 'medicalRecords', 'dentalRecords']],
  ['Inventory', ['inventory', 'medicineRequests']],
  ['System Management', ['labels', 'programs', 'catalogs', 'schedules', 'system_status']],
].flatMap(
  ([label, ids]) => ids.map(id => [id, { label, ids }])
));

const managementSubgroups = {
  documents: [
    {
      id: 'staff-documents',
      label: 'Staff Documents',
      keys: ['document_allow_issued', 'document_allow_preview', 'document_allow_forms',
        'document_allow_certificate', 'document_allow_share'],
    },
    {
      id: 'patient-documents',
      label: 'Patient Documents',
      keys: ['document_allow_view', 'document_allow_submitted', 'document_allow_request',
        'document_allow_upload', 'document_allow_review', 'document_allow_archive', 'document_allow_custom'],
    },
  ],
  users: [
    {
      id: 'patient-accounts',
      label: 'Patient Accounts',
      keys: ['users_allow_view', 'users_allow_account_status', 'users_allow_lock', 'users_allow_superior'],
    },
    {
      id: 'current-sessions',
      label: 'Current Sessions',
      keys: ['users_allow_counts', 'users_allow_sessions', 'users_allow_revoke', 'users_allow_revoke_all'],
    },
  ],
  labels: [
    {
      id: 'system-catalog',
      label: 'System Catalog',
      keys: ['labels', 'catalogs', 'programs'].flatMap(id => MODULE_PERMISSION_MAP[id]),
      groups: [
        { label: 'Document Catalog', keys: MODULE_PERMISSION_MAP.labels },
        { label: 'Record Catalog', keys: ['catalogs_allow_status', 'catalogs_allow_transfer'] },
        { label: 'Record and Employee Catalogs', keys: ['catalogs_allow_view', 'emr_allow_edit_catalogs', 'catalogs_allow_delete'] },
        { label: 'Student Catalog', keys: MODULE_PERMISSION_MAP.programs },
      ],
    },
    { id: 'schedules', label: 'System Schedules', keys: MODULE_PERMISSION_MAP.schedules },
    { id: 'system_status', label: 'System Status', keys: MODULE_PERMISSION_MAP.system_status },
  ],
};

export const templateSections = PERMISSION_MODULES.flatMap(module => {
  const combined = combinedModules.get(module.id);
  if (combined && combined.ids[0] !== module.id) return [];
  const ids = combined?.ids ?? [module.id];
  return [{
    ...module,
    label: combined?.label ?? module.label,
    modules: managementSubgroups[module.id] ?? ids.map(id => ({
      id,
      label: PERMISSION_MODULES.find(item => item.id === id).label,
      keys: MODULE_PERMISSION_MAP[id],
    })),
    keys: ids.flatMap(id => MODULE_PERMISSION_MAP[id]),
  }];
});

export function updateTemplatePermissions(permissions, keys, enabled) {
  const next = { ...permissions };
  const changed = new Set();
  const pending = [...keys];
  const selected = new Set(keys);

  while (pending.length) {
    const key = pending.pop();
    if (changed.has(key)) continue;
    changed.add(key);
    next[key] = enabled;

    if (enabled) {
      pending.push(...(workflow.prerequisites[key] ?? []));
    } else {
      for (const [dependent, requirements] of Object.entries(workflow.prerequisites)) {
        if (next[dependent] && requirements.includes(key)) pending.push(dependent);
      }
    }
  }

  return {
    permissions: next,
    linkedChanges: [...changed].filter(key => !selected.has(key) && Boolean(permissions[key]) !== enabled),
  };
}
