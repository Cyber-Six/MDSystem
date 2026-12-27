// The account deletion handler has two independent workflows.
const policy = {
  appointments: { category: 'Patient care', mode: 'recurring' },
  chat: { category: 'Patient care', mode: 'recurring' },
  'data-quality': { category: 'Patient care', mode: 'recurring' },
  'urgent-chat': { category: 'Patient care', mode: 'recurring' },
  followups: { category: 'Patient care', mode: 'recurring' },
  reminders: { category: 'Patient care', mode: 'recurring' },
  overdue: { category: 'Patient care', mode: 'recurring' },
  inventory: { category: 'Inventory', mode: 'both' },
  lowStock: { category: 'Inventory', mode: 'both' },
  expiry: { category: 'Inventory', mode: 'both' },
  'semester-inactivation': { category: 'Administrative', mode: 'once' },
  'account-deletion': { category: 'Administrative', mode: 'both' },
  maintenance: { category: 'Technical', mode: 'once' },
  'expired-documents': { category: 'Administrative', mode: 'recurring' },
  documents: { category: 'Technical', mode: 'recurring' },
  staging: { category: 'Technical', mode: 'recurring' },
  notifications: { category: 'Technical', mode: 'recurring' },
  'module-activity': { category: 'Technical', mode: 'recurring' },
  diskAlert: { category: 'Technical', mode: 'recurring' },
  failures: { category: 'Technical', mode: 'recurring' },
  storage: { category: 'Technical', mode: 'both' },
  email: { category: 'Technical', mode: 'both' },
};

function timingIssue(key, recurring, selected) {
  if (!Object.hasOwn(policy, key)) return 'Unknown action.';
  const { mode } = policy[key];
  if (recurring && mode === 'once') return 'This action can only run as a one-time job.';
  if (!recurring && mode === 'recurring') return 'This action requires a recurring schedule.';
  if (key === 'account-deletion' && recurring === selected) {
    return recurring ? 'Recurring deletion requires inactivity rules.' : 'Select patients for a one-time deletion.';
  }
  return null;
}

module.exports = { policy, timingIssue };
