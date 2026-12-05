const activeUpdateStatuses = new Set(['InProgress', 'Pending', 'Revision', 'RevisionSubmitted']);
export const updateScopes = { medical: 'Medical', dental: 'Dental', both: 'Both' };
export const overlapsUpdateScope = (ticket, scope) => activeUpdateStatuses.has(ticket?.status) &&
  (scope === 'Both' || ticket.scope === 'Both' || ticket.scope == null || ticket.scope === scope);
