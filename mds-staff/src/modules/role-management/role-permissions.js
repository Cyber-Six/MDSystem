import actions from './actions.json';

export const MODULE_PERMISSION_MAP = Object.fromEntries(
  actions.map(group => [group.id, Object.keys(group.actions)])
);
export const PERMISSION_KEY_LABELS = Object.fromEntries(
  actions.flatMap(group => Object.entries(group.actions).map(([key, action]) => [key, action.name]))
);
export const MODULE_PERMISSION_LABEL_OVERRIDES = {};
export const PERMISSION_MODULES = actions.filter(group => group.id !== 'superiorAccess');

export const MAJOR_PERMISSION_SWITCHES = [
  {
    id: 'protectedPatientStatus',
    key: 'users_allow_superior',
    label: PERMISSION_KEY_LABELS.users_allow_superior,
    description: 'Allow adding or removing Protected status. Removing it can allow more staff to act on that patient.',
    icon: 'shield',
  },
  {
    id: 'superiorAccess',
    key: 'privileged_to_perform_on_superior',
    label: 'Include protected patients in permitted actions',
    description: 'Allow performing medical actions on Protected patients (e.g. administrators, executives). Grant with caution.',
    icon: 'shield',
  },
];

// ─── Collect all unique mapped keys ──────────────────────────────────────
function getAllMappedKeys() {
  const keys = new Set();
  for (const moduleKeys of Object.values(MODULE_PERMISSION_MAP)) {
    for (const key of moduleKeys) keys.add(key);
  }
  return [...keys];
}

// ─── Build a granular permission map with all mapped keys set to val ─────
export const allKeys = (val) => {
  const map = {};
  for (const key of getAllMappedKeys()) map[key] = val;
  return map;
};

/** @deprecated Use allKeys instead */
export const allModules = allKeys;

// ─── Expand module toggles { moduleId: boolean } → { key: boolean } ─────
export const expandModulePermissions = (moduleMap) => {
  const keyStates = {};
  for (const [moduleId, keys] of Object.entries(MODULE_PERMISSION_MAP)) {
    const enabled = !!moduleMap[moduleId];
    for (const key of keys) {
      if (enabled) {
        keyStates[key] = true;
      } else if (!(key in keyStates)) {
        keyStates[key] = false;
      }
    }
  }
  return keyStates;
};

// ─── Derive module state from granular keys ──────────────────────────────
// Returns 'on' | 'partial' | 'off'
export const getModuleState = (perms, moduleId) => {
  const keys = MODULE_PERMISSION_MAP[moduleId] || [];
  if (keys.length === 0) return 'off';
  const count = keys.filter((k) => !!perms[k]).length;
  if (count === keys.length) return 'on';
  if (count > 0) return 'partial';
  return 'off';
};

// ─── Set all keys for a module to a boolean value ────────────────────────
export const setModuleKeys = (perms, moduleId, val) => {
  const updated = { ...perms };
  for (const key of MODULE_PERMISSION_MAP[moduleId] || []) updated[key] = val;
  return updated;
};

// ─── Default Role Templates ─────────────────────────────────────────────
export const DEFAULT_ROLE_TEMPLATES = [
  {
    id: 'admin',
    name: 'Admin',
    description: 'Full access to all system features',
    color: 'error',
    locked: true,
    permissions: allKeys(true),
  },
  {
    id: 'doctor',
    name: 'Doctor',
    description: 'Medical appointments, records & pending requests',
    color: 'accent',
    locked: false,
    permissions: expandModulePermissions({
      pendingRequests: true, personalRecords: true, medicalRecords: true,
      dentalRecords: false, consultation: true, appointments: true, inventory: false,
      announcements: false, healthChat: false, sendNotification: false, analytics: false, documents: false,
      superiorAccess: false,
    }),
  },
  {
    id: 'dentist',
    name: 'Dentist',
    description: 'Dental appointments, records & pending requests',
    color: 'primary',
    locked: false,
    permissions: expandModulePermissions({
      pendingRequests: true, personalRecords: true, medicalRecords: false,
      dentalRecords: true, consultation: true, appointments: true, inventory: false,
      announcements: false, healthChat: false, sendNotification: false, analytics: false, documents: false,
      superiorAccess: false,
    }),
  },
  {
    id: 'nurse',
    name: 'Nurse',
    description: 'View records & appointments, limited actions',
    color: 'success',
    locked: false,
    permissions: expandModulePermissions({
      pendingRequests: true, personalRecords: true, medicalRecords: true,
      dentalRecords: false, consultation: true, appointments: true, inventory: true,
      announcements: false, healthChat: false, sendNotification: false, analytics: false, documents: false,
      superiorAccess: false,
    }),
  },
];

// ─── Deep-clone permissions ──────────────────────────────────────────────
export const clonePermissions = (perms) => JSON.parse(JSON.stringify(perms));

// ─── Check if granular permissions differ from role default ──────────────
export const hasCustomPermissions = (staffPerms, roleId, roles = DEFAULT_ROLE_TEMPLATES) => {
  const role = roles.find((r) => r.id === roleId);
  if (!role) return true;
  const mapped = getAllMappedKeys();
  for (const key of mapped) {
    if (!!staffPerms[key] !== !!role.permissions[key]) return true;
  }
  return false;
};

// ─── Detect which template a granular permissions object matches ─────────
export const detectRole = (staffPerms) => {
  const mapped = getAllMappedKeys();
  for (const template of DEFAULT_ROLE_TEMPLATES) {
    const match = mapped.every((k) => !!staffPerms[k] === !!template.permissions[k]);
    if (match) return template.id;
  }
  return 'custom';
};

// ─── Available role colors ───────────────────────────────────────────────
export const ROLE_COLORS = ['error', 'accent', 'primary', 'success', 'purple', 'warning'];

// ─── Normalize granular permissions into a stable boolean map ─────────────
export const normalizePermissions = (perms = {}, defaultValue = false) => {
  const normalized = allKeys(defaultValue);

  for (const [key, value] of Object.entries(perms || {})) {
    normalized[key] = Boolean(value);
  }

  return normalized;
};
