// Security export is a closed vocabulary. Never copy a log message or audit details.
const { createHmac } = require('node:crypto');
const levels = ['info','warning','high'];
const groups = {
  identity: 'ACCOUNT_SECURITY PASSWORD_CHANGE ACCOUNT_SETTINGS',
  access: 'ROLE_MANAGEMENT ROLE_PERMISSION_CHANGE ROLE_TEMPLATE_CHANGE DELETE_MEDICAL_STAFF ADMIN_TRANSFER_SUCCESS ADMIN_TRANSFER_FAILED ADMIN_TRANSFER_BOOTSTRAP_BYPASS ADMIN_TRANSFER_SUCCESS_BOOTSTRAP DOCUMENT_PERMISSION_TEMPLATE_CREATED DOCUMENT_PERMISSION_TEMPLATE_UPDATED',
  records: 'PATIENT_RECORD_ACCESS PATIENT_SEARCH PROFILE_UPDATE RECORD_REQUEST TICKET_STATUS_UPDATE DENTAL_HISTORY_UPDATE DENTAL_PHOTO_UPDATE DENTAL_RECORD_UPDATE EMERGENCY_CONTACT_UPDATE LIFESTYLE_UPDATE OBGYN_HISTORY_UPDATE ORAL_APPLIANCE_UPDATE VISUAL_ACUITY_UPDATE VITAL_SIGNS_UPDATE',
  consultation: 'CONSULTATION_MANAGEMENT',
  appointments: 'APPOINTMENT_MANAGEMENT',
  inventory: 'INVENTORY_MANAGEMENT MEDICINE_REQUESTS',
  documents: 'DOCUMENT_MANAGEMENT PATIENT_DOCUMENT',
  chat: 'HEALTHCHAT_ACTIVITY HEALTHCHAT_MANAGEMENT HEALTH_CHAT_ACCESS',
  reporting: 'AUDIT_LOG_ACCESS ANALYTICS_ACCESS ANALYTICS_ACCESS_DENIED ANALYTICS_EXPORT',
  communication: 'ANNOUNCEMENT_MANAGEMENT NOTICE_ACKNOWLEDGEMENT NOTICE_CENTER',
};
const byType = new Map(Object.entries(groups).flatMap(([category, names]) =>
  names.split(' ').map(name => [name,category])));
const categories = [...Object.keys(groups), 'authentication','operations','other'];
const actions = new Set([
  'HEALTHCHAT_PRIORITY_RAISE','HEALTHCHAT_PRIORITY_ACKNOWLEDGE','HEALTHCHAT_PRIORITY_CLEAR',
  'SUSPEND_CHAT_REQUESTS','RESTORE_CHAT_REQUESTS',
  'CHANGE_PASSWORD','RESET_PASSWORD','ENABLE_AUTHENTICATOR','DISABLE_AUTHENTICATOR','REQUEST_SIGN_OUT',
  'CREATE_PERMISSION_TEMPLATE','UPDATE_PERMISSION_TEMPLATE','DELETE_PERMISSION_TEMPLATE','APPLY_PERMISSION_TEMPLATE',
  'SET_STAFF_MODULE_PERMISSIONS','SET_STAFF_PERMISSIONS_STANDARD','SET_STAFF_PERMISSIONS_EXTENDED',
  'TRANSFER_ADMIN_PRIVILEGES','RECORD_APPOINTMENT_ATTENDANCE','EXPIRE_APPOINTMENT','CLINIC_QUEUE_ISSUE',
  'CLINIC_QUEUE_UPDATE','CREATE_ENGAGEMENT','UPDATE_ENGAGEMENT','RESPOND_ENGAGEMENT','VIEW_ENGAGEMENT',
  'SUBMIT_VISIT_RATING','EXPORT_SINGLE_ANALYTICS','EXPORT_ANALYTICS','DENY_ANALYTICS_ACCESS',
]);
const services = new Set(['Patient API','Staff API','Scheduler','Email worker','Redis','PostgreSQL',
  'Media storage','Socket.IO','SMTP','Email','Chatbot','Notifications','Documents','Authentication',
  'Registration','EMR','Patient records','Appointments','Clinic queue','Patient engagement',
  'Consultations','Prescriptions','Medicine requests','Inventory','Health chat','Announcements',
  'Analytics','Catalogs','Role management','Schedules','Staff operations','Dashboard','Media']);
const metrics = new Set(['DENIED','THROTTLED','STACK_EXPOSED','MISSING_NOSNIFF',
  'DELIVERY_FAILURE','HTTP_FAILURE','GRAPHQL_FAILURE','CONNECTION_FAILURE']);
const states = new Set(['Unknown','Operational','Degraded','Warning','Unavailable','Not configured','Idle']);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function project(row, config) {
  if (row.missing || typeof row.event_id !== "string" || !uuid.test(row.event_id)) return null;
  const event = {
    schemaVersion: 1, eventId: row.event_id, timestamp: new Date(row.occurred).toISOString(),
    site: config.site, service: 'audit', category: 'other', action: 'audit_recorded',
    severity: 'info', outcome: 'recorded',
  };
  if (row.source === 'login') {
    const success = row.was_successful === true;
    Object.assign(event, { service:'login', category:'authentication', action:'login_attempt',
      severity:success ? 'info' : 'warning', outcome:success ? 'success' : 'failure' });
  } else if (row.source === 'audit') {
    const type = row.event_type;
    event.category = byType.get(type) || (type === 'SCHEDULE_MANAGEMENT' ? 'operations' : 'other');
    if (actions.has(row.action)) event.action = row.action.toLowerCase();
    else if (byType.has(type) && event.category !== 'records') event.action = type.toLowerCase();
    else if (event.category === 'records') event.action = 'record_activity';
    if (event.category === 'access' || type === 'ANALYTICS_EXPORT' || row.action === 'DISABLE_AUTHENTICATOR')
      event.severity = 'warning';
    if (type === 'ANALYTICS_ACCESS_DENIED' || type === 'ADMIN_TRANSFER_FAILED') {
      event.outcome = 'failure';
      event.severity = 'high';
    }
    if (type === 'ADMIN_TRANSFER_BOOTSTRAP_BYPASS' || type === 'ADMIN_TRANSFER_SUCCESS_BOOTSTRAP')
      event.severity = 'high';
  } else if (row.source === 'schedule') {
    const success = row.status === 'Succeeded';
    Object.assign(event, { service:'scheduler',category:'operations',action:'schedule_finished',
      outcome:success ? 'success' : 'failure',severity:success ? 'info' : 'warning' });
  } else if (row.source === 'metric') {
    const count = Number(row.occurrences);
    if (!metrics.has(row.state) || !Number.isSafeInteger(count) || count < 1) return null;
    Object.assign(event, { service:services.has(row.component) ? row.component : 'monitor',
      category:['DENIED','THROTTLED'].includes(row.state) ? 'access' : 'operations',
      action:row.state.toLowerCase(), count, outcome:'failure',
      severity:row.state === 'STACK_EXPOSED' ? 'high' : 'warning' });
  } else if (row.source === 'service') {
    const state = states.has(row.state) ? row.state : 'Unknown';
    Object.assign(event, { service:services.has(row.component) ? row.component : 'monitor',
      category:'operations',action:'service_transition',state,
      severity:state === 'Unavailable' ? 'high' : ['Warning','Degraded'].includes(state) ? 'warning' : 'info' });
  } else return null;
  if (config.actorKey && Number.isInteger(row.actor) && row.actor > 0) {
    event.actorReference = createHmac('sha256',config.actorKey).update(config.site + ':' + row.actor).digest('hex');
  }
  if (typeof row.request_ref === "string" && uuid.test(row.request_ref)) event.requestId = row.request_ref;
  if (typeof row.login_ref === "string" && /^[a-f0-9]{32}$/.test(row.login_ref)) event.loginReference = row.login_ref;
  return event;
}

function allowed(event, config) {
  return config.categories.includes(event.category) && levels.indexOf(event.severity) >= levels.indexOf(config.minimum);
}

module.exports = { project, allowed, categories, levels };
