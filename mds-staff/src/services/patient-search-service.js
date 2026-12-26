import { axiosRequest } from '../packages-core-adapter';
import {
  formatStudentYearLevel,
  getPatientYearLevelLabel,
  getPatientProfileLabel,
} from '../utils/patient-year-level';

// ── GraphQL ─────────────────────────────────────────────────────────────────────
const SEARCH_PATIENTS_QUERY = `
  query SearchPatients(
    $searchTerm: String!
    $branch: DesignationBranch
    $identities: [PATIENT_IDENTITY!]
    $limit: Int
    $includeLatestTicket: Boolean! = false
    $purpose: PatientLookupPurpose = Records
  ) {
    searchPatients(
      searchTerm: $searchTerm
      branch: $branch
      identities: $identities
      limit: $limit
      includeLatestTicket: $includeLatestTicket
      purpose: $purpose
    ) {
      id
      identifier
      branch
      sex
      first_name
      last_name
      middle_name
      suffix
      profile_type
      program
      year
      department
      role
      credentials_status
      latest_ticket_id
      latest_status
      latest_scope
      latest_updated_at
      activity @include(if: $includeLatestTicket) { module label tone expiresAt }
      access_denied
    }
  }
`;

/**
 * Search patients by name, student/employee ID, or email.
 * @param {string} searchTerm - The text to search for (name / ID / email).
 * @param {number} [limit=15] - Maximum results to return.
 * @param {string} [branch] - Staff branch to scope results ('Manila'|'QuezonCity'|'Both').
 * @param {string[]|null} [identities] - Optional PATIENT_IDENTITY filter array.
 * @param {boolean} [includeLatestTicket=false] - Include latest EMR ticket fields when true.
 * @param {string} [purpose='Records'] - Workflow that needs to look up the patient.
 * @returns {Promise<Array>} Array of patient result objects.
 */
export async function searchPatients(
  searchTerm,
  limit = 15,
  branch = null,
  identities = null,
  includeLatestTicket = false,
  purpose = 'Records',
) {
  const response = await axiosRequest.post('/emr/medical', {
    query: SEARCH_PATIENTS_QUERY,
    variables: { searchTerm, limit, branch, identities, includeLatestTicket, purpose },
  });
  if (response.data.errors) {
    throw new Error(response.data.errors[0]?.message || 'Search failed');
  }
  return response.data.data.searchPatients || [];
}

// ── Display helpers ─────────────────────────────────────────────────────────────

/** Format patient name as "Last, First M. Suffix" */
export function formatPatientName(patient) {
  if (!patient.last_name && !patient.first_name) return 'Unknown';
  if (!patient.last_name) return patient.first_name;
  return `${patient.last_name}, ${patient.first_name}${
    patient.middle_name ? ' ' + patient.middle_name[0] + '.' : ''
  }${patient.suffix ? ' ' + patient.suffix : ''}`;
}

/** Get uppercase initials from first + last name */
export function getPatientInitials(patient) {
  const f = patient.first_name?.[0] || '';
  const l = patient.last_name?.[0] || '';
  return (f + l).toUpperCase() || '?';
}

/** Get a profile label like "BSIT · Freshman" or "Employee" */
export function getProfileLabel(patient) {
  return getPatientProfileLabel(patient);
}

export { formatStudentYearLevel, getPatientYearLevelLabel };
