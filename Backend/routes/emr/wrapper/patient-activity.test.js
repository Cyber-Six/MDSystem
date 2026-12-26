jest.mock('../../health-chat/resolvers/wrapper/helper', () => ({ CHAT_EXPIRY_DAYS: 3 }));

const { patientActivity } = require('./patient-activity');
const { CHAT_EXPIRY_DAYS } = require('../../health-chat/resolvers/wrapper/helper');

const now = Date.parse('2026-01-10T12:00:00Z');
const day = 86400000;
const iso = value => new Date(value).toISOString();

test('returns no activity for an empty row', () => {
  expect(patientActivity({}, now)).toEqual({ activity: [] });
});

test.each([
  ['InProgress', 'draft'], ['Pending', 'pending review'],
  ['Revision', 'needs revision'], ['RevisionSubmitted', 'revision submitted'],
])('maps record status %s to a pending badge', (latest_status, label) => {
  expect(patientActivity({ latest_status, latest_scope: 'Dental' }, now)).toEqual({
    medical_status: 'pending',
    activity: [{ module: 'medical', label: `Dental record ${label}`, tone: 'pending', expiresAt: null }],
  });
});

test.each([
  ['Approved', 'approved', 'done'], ['Rejected', 'rejected', 'attention'],
])('shows a recent %s record outcome', (latest_status, status, tone) => {
  expect(patientActivity({ latest_status, review_time: iso(now - day) }, now)).toEqual({
    medical_status: status,
    activity: [{ module: 'medical', label: `Record ${status}`, tone, expiresAt: iso(now + 2 * day) }],
  });
});

test.each([
  ['Completed', 'completed'], ['Referred', 'referred'], ['Monitored', 'monitored'],
])('maps consultation outcome %s', (consult_state, status) => {
  expect(patientActivity({ consult_state, consult_time: iso(now) }, now)).toEqual({
    consultation_status: status,
    activity: [{ module: 'consultation', label: `Consultation ${status}`, tone: 'done', expiresAt: iso(now + 3 * day) }],
  });
});

test.each([
  ['Pending', 'pending', 'pending', 'pending'],
  ['Scheduled', 'scheduled', 'scheduled', 'active'],
  ['InProgress', 'scheduled', 'in progress', 'active'],
])('maps appointment state %s', (appt_state, status, label, tone) => {
  expect(patientActivity({ appt_state, appt_until: iso(now + day) }, now)).toEqual({
    appointment_status: status,
    activity: [{ module: 'appointment', label: `Appointment ${label}`, tone, expiresAt: iso(now + day) }],
  });
});

test('returns simultaneous medicine, document and chat badges', () => {
  expect(patientActivity({ med_state: 'Approved', doc_state: 'Pending', chat_state: 'Ongoing', chat_activity: iso(now) }, now)).toEqual({
    medicine_status: 'approved', healthchat_status: 'active', document_status: 'submitted',
    activity: [
      { module: 'medicine', label: 'Medicine request approved', tone: 'active', expiresAt: null },
      { module: 'healthchat', label: 'Health Chat active', tone: 'active', expiresAt: iso(now + CHAT_EXPIRY_DAYS * day) },
      { module: 'document', label: 'Document submitted', tone: 'pending', expiresAt: null },
    ],
  });
});

test.each([
  [{ latest_status: 'Pending', draft_until: iso(now) }],
  [{ latest_status: 'Approved', review_time: iso(now - 3 * day) }],
  [{ appt_state: 'Scheduled', appt_until: 'invalid' }],
  [{ chat_state: 'Ongoing', chat_activity: iso(now - CHAT_EXPIRY_DAYS * day) }],
  [{ doc_state: 'Recorded', doc_time: null }],
])('omits expired or invalid badges and their statuses: %o', row => {
  expect(patientActivity(row, now)).toEqual({ activity: [] });
});

test('suppresses open chat requests for inactive credentials', () => {
  const row = { chat_state: 'Open', chat_activity: iso(now), credentials_status: 'Inactive' };
  expect(patientActivity(row, now)).toEqual({ activity: [] });
  expect(patientActivity({ ...row, credentials_status: 'Active' }, now)).toEqual({
    healthchat_status: 'pending',
    activity: [{ module: 'healthchat', label: 'Health Chat requested', tone: 'pending', expiresAt: iso(now + CHAT_EXPIRY_DAYS * day) }],
  });
});

test.each([
  [{ appt_state: 'Completed', appt_time: iso(now) }, 'appointment_status', 'completed', 'Appointment completed'],
  [{ med_state: 'Pending' }, 'medicine_status', 'pending', 'Medicine request pending'],
  [{ med_state: 'Completed', med_time: iso(now) }, 'medicine_status', 'dispensed', 'Medicine dispensed'],
  [{ chat_state: 'Closed', chat_end: iso(now) }, 'healthchat_status', 'inactive', 'Health Chat closed'],
  [{ doc_state: 'Requested' }, 'document_status', 'pending', 'Document requested'],
  [{ doc_state: 'Recorded', doc_time: iso(now) }, 'document_status', 'approved', 'Document recorded'],
  [{ doc_state: 'Rejected', doc_time: iso(now) }, 'document_status', 'rejected', 'Document rejected'],
])('maps additional activity: %o', (row, key, status, label) => {
  const result = patientActivity(row, now);
  expect(result[key]).toBe(status);
  expect(result.activity).toHaveLength(1);
  expect(result.activity[0].label).toBe(label);
});
