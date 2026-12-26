const { CHAT_EXPIRY_DAYS } = require('../../health-chat/resolvers/wrapper/helper');
const DAY = 86400000;
const RECENT_DAYS = 3;

// Only the badges expire. Source records keep their workflow status.
function patientActivity(row, now = Date.now()) {
  const badges = [];
  const statuses = {};
  function add(module, status, label, tone, expires = null) {
    if (expires !== null && (!Number.isFinite(expires) || expires <= now)) return;
    badges.push({ module, label, tone, expiresAt: expires === null ? null : new Date(expires).toISOString() });
    statuses[module + '_status'] = status;
  }
  const recent = timestamp => timestamp ? Date.parse(timestamp) + RECENT_DAYS * DAY : NaN;
  const scope = ['Medical', 'Dental'].includes(row.latest_scope) ? row.latest_scope + ' record' : 'Record';
  const review = {
    InProgress: 'draft', Pending: 'pending review', Revision: 'needs revision',
    RevisionSubmitted: 'revision submitted',
  }[row.latest_status];
  if (review) add('medical', 'pending', scope + ' ' + review, 'pending', row.draft_until ? Date.parse(row.draft_until) : null);
  if (row.latest_status === 'Approved') add('medical', 'approved', scope + ' approved', 'done', recent(row.review_time));
  if (row.latest_status === 'Rejected') add('medical', 'rejected', scope + ' rejected', 'attention', recent(row.review_time));

  const outcome = { Completed: 'completed', Referred: 'referred', Monitored: 'monitored' }[row.consult_state];
  if (outcome) add('consultation', outcome, 'Consultation ' + outcome, 'done', recent(row.consult_time));

  const appointment = { Pending: 'pending', Scheduled: 'scheduled', InProgress: 'in progress' }[row.appt_state];
  if (appointment) {
    add('appointment', row.appt_state === 'Pending' ? 'pending' : 'scheduled', 'Appointment ' + appointment,
      row.appt_state === 'Pending' ? 'pending' : 'active', Date.parse(row.appt_until));
  } else if (row.appt_state === 'Completed') {
    add('appointment', 'completed', 'Appointment completed', 'done', recent(row.appt_time));
  }

  if (row.med_state === 'Pending') add('medicine', 'pending', 'Medicine request pending', 'pending');
  if (row.med_state === 'Approved') add('medicine', 'approved', 'Medicine request approved', 'active');
  if (row.med_state === 'Completed') add('medicine', 'dispensed', 'Medicine dispensed', 'done', recent(row.med_time));

  const chatExpiry = Date.parse(row.chat_activity) + CHAT_EXPIRY_DAYS * DAY;
  if (row.chat_state === 'Open' && row.credentials_status !== 'Inactive') {
    add('healthchat', 'pending', 'Health Chat requested', 'pending', chatExpiry);
  }
  if (row.chat_state === 'Ongoing') add('healthchat', 'active', 'Health Chat active', 'active', chatExpiry);
  if (row.chat_state === 'Closed') add('healthchat', 'inactive', 'Health Chat closed', 'done', recent(row.chat_end));

  if (row.doc_state === 'Requested') add('document', 'pending', 'Document requested', 'pending');
  if (row.doc_state === 'Pending') add('document', 'submitted', 'Document submitted', 'pending');
  if (row.doc_state === 'Recorded') add('document', 'approved', 'Document recorded', 'done', recent(row.doc_time));
  if (row.doc_state === 'Rejected') add('document', 'rejected', 'Document rejected', 'attention', recent(row.doc_time));
  return { ...statuses, activity: badges };
}

module.exports = { patientActivity };
