export const STATUS_OPTIONS = [
  { value: 'Pending', label: 'Pending' },
  { value: 'RevisionSubmitted', label: 'Revision submitted' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Revision', label: 'Revision requested' },
  { value: 'Rejected', label: 'Rejected' },
  { value: 'Expired', label: 'Expired' },
  { value: 'Cancelled', label: 'Cancelled' },
];

export const DEFAULT_REQUEST_STATUSES = ['Pending', 'RevisionSubmitted'];

// Status filter menu layout: grouped so staff can scan "what needs me" vs "what is done".
export const STATUS_GROUPS = [
  { label: 'Needs attention', statuses: ['Pending', 'RevisionSubmitted', 'Revision'] },
  { label: 'Resolved', statuses: ['Approved', 'Rejected'] },
  { label: 'Closed', statuses: ['Expired', 'Cancelled'] },
];

export const STATUS_PRESETS = [
  { key: 'needs-action', label: 'Needs action', statuses: DEFAULT_REQUEST_STATUSES },
  { key: 'finished', label: 'Finished', statuses: ['Approved', 'Rejected', 'Expired', 'Cancelled'] },
];

export function sameStatuses(a, b) {
  return a.length === b.length && a.every((status) => b.includes(status));
}

export function normalizeStatuses(statuses) {
  if (Array.isArray(statuses)) return statuses;
  if (statuses === 'all') return STATUS_OPTIONS.map(({ value }) => value);
  return statuses ? [statuses] : DEFAULT_REQUEST_STATUSES;
}

export function matchesRequestSearch(ticket, query) {
  const term = query.trim().toLocaleLowerCase();
  const name = `${ticket.first_name || ''} ${ticket.last_name || ''}`.trim().toLocaleLowerCase();
  const normalizedTerm = term.replace(/^#/, '');
  return !term || name.includes(term)
    || String(ticket.email || '').toLocaleLowerCase().includes(term)
    || String(ticket.identifier || '').toLocaleLowerCase().includes(term)
    || String(ticket.patientId || '').toLocaleLowerCase().includes(normalizedTerm)
    || String(ticket.id).toLocaleLowerCase().includes(normalizedTerm);
}

