import { MODULE_PERMISSION_MAP, PERMISSION_MODULES } from './role-permissions';
import workflow from './template-workflow.json';

const combinedModules = new Map([
  ['Patient Records', ['personalRecords', 'medicalRecords', 'dentalRecords']],
  ['Inventory', ['inventory', 'medicineRequests']],
  ['Management', ['users', 'personnel', 'labels', 'programs', 'catalogs', 'schedules']],
].flatMap(
  ([label, ids]) => ids.map(id => [id, { label, ids }])
));

export const templateSections = PERMISSION_MODULES.flatMap(module => {
  const combined = combinedModules.get(module.id);
  if (combined && combined.ids[0] !== module.id) return [];
  const ids = combined?.ids ?? [module.id];
  return [{
    ...module,
    label: combined?.label ?? module.label,
    modules: ids.map(id => PERMISSION_MODULES.find(item => item.id === id)),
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
