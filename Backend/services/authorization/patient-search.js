const PATIENT_RECORD_ENTRY_KEYS = Object.freeze([
  'profile_allow_view',
  'emr_allow_view',
  'dental_allow_view',
  'consultation_allow_view',
  'appointment_allow_view_records',
  'medicine_request_allow_view',
  'document_allow_view',
]);

const lookupKeys = {
  Records: PATIENT_RECORD_ENTRY_KEYS,
  Appointments: ['appointment_allow_view_records'],
  AppointmentEligibility: ['appointment_allow_eligibility'],
  Notifications: ['notification_allow_send_to_patients'],
  Inventory: ['inventory_allow_prescribe'],
};

const campuses = ['Manila', 'QuezonCity'];

function patientLookupCampuses(permissions, designation, isAdmin, purpose) {
  const keys = lookupKeys[purpose];
  if (!Array.isArray(keys)) return [];

  return campuses.filter(campus => (
    (designation === 'Both' || designation === campus) &&
    (isAdmin || permissions.some(grant => grant.enabled && keys.includes(grant.key) &&
      (grant.branch === 'Both' || grant.branch === campus)))
  ));
}

// A request for Both searches all campuses this workflow actually permits.
function resolvePatientLookupBranch(campuses, requestedBranch) {
  if (requestedBranch === 'Both') {
    return campuses.length === 2 ? 'Both' : campuses[0] ?? null;
  }
  return campuses.includes(requestedBranch) ? requestedBranch : null;
}

module.exports = { PATIENT_RECORD_ENTRY_KEYS, patientLookupCampuses, resolvePatientLookupBranch };
