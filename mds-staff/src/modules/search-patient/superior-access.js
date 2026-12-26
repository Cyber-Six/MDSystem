export const SUPERIOR_DETAILS_DENIED_CUE = 'Not allowed to access Protected patient records.';

export function isSuperiorPatient(patient) {
  return String(patient?.profile_type || '').toLowerCase() === 'superior';
}

/**
 * Backend access_denied is authoritative when present.
 * Fallback to local permission state when a row has no explicit flag.
 */
export function canExpandPatientDetails(patient, canViewSuperiorDetails) {
  if (!isSuperiorPatient(patient)) return true;

  // Local permission is mandatory for any Superior expansion attempt.
  if (!canViewSuperiorDetails) return false;

  if (typeof patient?.access_denied === 'boolean') {
    return !patient.access_denied;
  }

  return true;
}

export function firstPatientSection(branch, can) {
  const sections = [
    ['personal', 'profile_allow_view'],
    ['medical', 'emr_allow_view'],
    ['dental', 'dental_allow_view'],
    ['consultation', 'consultation_allow_view'],
    ['appointments', 'appointment_allow_view_records'],
    ['medicines', 'medicine_request_allow_view'],
    ['documents', 'document_allow_view'],
  ];
  return sections.find(([, key]) => can(key, branch))?.[0];
}
