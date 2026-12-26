/**
 * Initial Record / Update Ticket Service
 * Handles GraphQL queries and mutations for the staff-side EMR update ticket workflow.
 *
 * Endpoint: POST /emr/medical  (JWT guard: medical)
 *
 * Key backend operations:
 *  - getStatusUpdateTickets  — list all tickets filtered by status + branch
 *  - getUserUpdateTicket     — get a single patient's latest ticket
 *  - staffUpdateTicket       — approve / request revision for a ticket
 */

import { axiosRequest } from '../../packages-core-adapter';
import { invalidateRequestCaches, onRequestCacheInvalidated, requestCacheGeneration, requestCacheVersion } from './request-cache-session';

// ── Internal helpers ─────────────────────────────────────────────────────────

const sendGraphQL = async (query, variables = {}) => {
  const response = await axiosRequest.post('/emr/medical', { query, variables });
  if (response.data?.errors) {
    throw new Error(response.data.errors[0]?.message || 'GraphQL error occurred');
  }
  return response.data.data;
};

// Separate helper for the profile endpoint (medical resolver)
const sendProfileGraphQL = async (query, variables = {}) => {
  const response = await axiosRequest.post('/profile/medical', { query, variables });
  if (response.data?.errors) {
    throw new Error(response.data.errors[0]?.message || 'GraphQL error occurred');
  }
  return response.data.data;
};

// ── Constants ────────────────────────────────────────────────────────────────

export const BRANCH = {
  MANILA: 'Manila',
  QUEZON_CITY: 'QuezonCity',
  BOTH: 'Both',
};

export const ALL_BRANCHES = Object.values(BRANCH);

export const TICKET_STATUS = {
  IN_PROGRESS: 'InProgress',
  PENDING: 'Pending',
  REVISION: 'Revision',
  REVISION_SUBMITTED: 'RevisionSubmitted',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  CANCELLED: 'Cancelled',
  APPROVED: 'Approved',
};

// ── Queries ──────────────────────────────────────────────────────────────────

// Module-level request cache for getStatusUpdateTickets.
// Deduplicates simultaneous calls so that mounting multiple list components
// at once (e.g. "All Types" view) only sends one network request per unique
// parameter set.  Cached responses expire after 30 s; in-flight promises are
// shared so two components with identical params share a single HTTP request.
const _ticketCache   = new Map(); // cacheKey → { data, ts }
const _ticketFlight  = new Map(); // cacheKey → Promise
const _TICKET_TTL_MS = 30_000;   // 30 s
onRequestCacheInvalidated(() => { _ticketCache.clear(); _ticketFlight.clear(); });

/**
 * Fetch the latest update ticket for each patient matching the given statuses
 * and branch.
 *
 * NOTE: The backend's UpdateTicket GraphQL type currently exposes only
 * { id, patientId, status }. Additional fields (scope, created_at, patient name)
 * are present in the database via a JOIN but are not in the schema yet.
 * See backend issues table shared with the backend dev.
 *
 * @param {string[]} statuses  — subset of UpdateStatus enum values
 * @param {string}   branch    — DesignationBranch enum value
 * @param {number}   [offset]
 * @param {number}   [limit]
 * @param {{ force?: boolean }} [options] — force bypass in-memory cache
 * @returns {Promise<Array<{id, patientId, status}>>}
 */
export const getStatusUpdateTickets = async (statuses, branch, offset = 0, limit = 20, options = {}) => {
  const forceRefresh = options?.force === true;
  if (forceRefresh) invalidateRequestCaches();
  const generation = requestCacheGeneration();
  const version = requestCacheVersion();
  const cacheKey = `${[...statuses].sort().join('|')}_${branch}_${offset}_${limit}`;

  // Return a still-fresh cached result immediately unless force refresh was requested.
  if (!forceRefresh) {
    const cached = _ticketCache.get(cacheKey);
    if (cached && Date.now() - cached.ts <= _TICKET_TTL_MS) return cached.data;
  }

  // If an identical request is already in-flight, share its promise unless forced.
  if (!forceRefresh && _ticketFlight.has(cacheKey)) return _ticketFlight.get(cacheKey);

  const request = sendGraphQL(
    `query GetStatusUpdateTickets(
       $statuses: [UpdateStatus!]!
       $branch: DesignationBranch!
       $offset: Int
       $limit: Int
     ) {
       getStatusUpdateTickets(
         statuses: $statuses
         branch: $branch
         offset: $offset
         limit: $limit
       ) {
         id
         patientId
         status
         scope
         created_at
         first_name
         last_name
         email
         identifier
         profile_type
         branch
       }
     }`,
    { statuses, branch, offset, limit },
  )
    .then((data) => {
      if (generation !== requestCacheGeneration()) throw new Error('Staff session changed. Reload requests.');
      const result = data.getStatusUpdateTickets ?? [];
      if (version === requestCacheVersion()) _ticketCache.set(cacheKey, { data: result, ts: Date.now() });
      if (_ticketFlight.get(cacheKey) === request) {
        _ticketFlight.delete(cacheKey);
      }
      return result;
    })
    .catch((err) => {
      if (_ticketFlight.get(cacheKey) === request) {
        _ticketFlight.delete(cacheKey);
      }
      throw err;
    });

  _ticketFlight.set(cacheKey, request);
  return request;
};

/**
 * Get an update ticket by ID, or the patient's latest ticket when no ID is provided.
 *
 * @param {string} userId
 * @param {string} [ticketId]
 * @returns {Promise<{id, patientId, status} | null>}
 */
export const getUserUpdateTicket = async (userId, ticketId = null) => {
  const data = await sendGraphQL(
    `query GetUserUpdateTicket($userId: ID!, $ticketId: ID) {
       getUserUpdateTicket(userId: $userId, ticketId: $ticketId) {
         id
         patientId
         status
       }
     }`,
    { userId, ticketId },
  );
  return data.getUserUpdateTicket ?? null;
};

// ── Mutations ────────────────────────────────────────────────────────────────

/**
 * Staff action on a patient's update ticket.
 *
 * Allowed status transitions for an initial record submission:
 *   Pending / RevisionSubmitted → Approved    (accept the submission)
 *   Pending / RevisionSubmitted → Revision    (send back for corrections)
 *
 * @param {string} userId  — the patient's ID (ticket.patientId)
 * @param {'Approved'|'Revision'} status
 * @returns {Promise<string>}  new UpdateStatus
 */
export const staffUpdateTicket = async (userId, status, notes, ticketId) => {
  const data = await sendGraphQL(
    `mutation StaffUpdateTicket($userId: ID!, $status: UpdateStatus!, $notes: String, $ticketId: ID) {
       staffUpdateTicket(userId: $userId, status: $status, notes: $notes, ticketId: $ticketId)
     }`,
    { userId, status, notes: notes || null, ...(ticketId == null ? {} : { ticketId }) },
  ).catch(error => {
    if (error.response?.status === 409) {
      invalidateRequestCaches();
      throw new Error(error.response.data?.errors?.[0]?.message || 'This request changed. Close it and reopen the latest version.');
    }
    throw error;
  });
  invalidateRequestCaches();
  return data.staffUpdateTicket;
};

/**
 * Approve / set the status of the patient's personal record log.
 * Must be called on /profile/medical (staff medical resolver).
 *
 * @param {string} userId  — the patient's ID
 * @param {'Approved'|'Revision'|string} status
 * @returns {Promise<string>}  new UpdateStatus
 */
export const setPersonalRecordLog = async (userId, status) => {
  const data = await sendProfileGraphQL(
    `mutation SetPersonalRecordLog($userId: ID!, $status: UpdateStatus!) {
       setPersonalRecordLog(userId: $userId, status: $status)
     }`,
    { userId, status },
  );
  return data.setPersonalRecordLog;
};

/**
 * Atomically approve both the personal record and the EMR update ticket.
 *
 * Order of operations:
 *  1. setPersonalRecordLog → Approved   (/profile/medical)
 *  2. staffUpdateTicket    → Approved   (/emr/medical)    — only runs if step 1 succeeds
 *
 * If step 1 fails, step 2 is **not** called and the error is re-thrown so
 * the caller can surface it to the staff UI without any partial state.
 *
 * @param {string} userId  — ticket.patientId
 * @returns {Promise<string>}  final UpdateStatus from step 2
 */
export const approveInitialRecord = async (userId, ticketId) => {
  // Step 1 — personal record must be committed first
  await setPersonalRecordLog(userId, TICKET_STATUS.APPROVED);

  // Step 2 — EMR ticket approval (medical + dental records)
  return staffUpdateTicket(userId, TICKET_STATUS.APPROVED, null, ticketId);
};

export const approveReviewedRecord = (userId, isInitial = true, ticketId) => isInitial
  ? approveInitialRecord(userId, ticketId)
  : staffUpdateTicket(userId, TICKET_STATUS.APPROVED, null, ticketId);
