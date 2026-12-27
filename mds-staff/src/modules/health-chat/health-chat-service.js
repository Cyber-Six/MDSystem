/**
 * Health Chat Service - Staff Side
 *
 * Handles all GraphQL queries and mutations for the staff health chat feature.
 * Endpoint: /healthchat/medical
 */

import { axiosRequest } from '../../packages-core-adapter';

const ENDPOINT = '/healthchat/medical';
const PENDING_TICKETS_CACHE_TTL_MS = 5_000;

const pendingTicketsCache = new Map();
const pendingTicketsInFlight = new Map();

const buildPendingTicketsCacheKey = (offset, limit, location) => `${offset}:${limit}:${location || 'Both'}`;

/**
 * Send a GraphQL request to the health chat endpoint
 */
const sendGraphQL = async (query, variables = {}) => {
  let body;
  try {
    ({ data: body } = await axiosRequest.post(ENDPOINT, { query, variables }));
  } catch (error) {
    if (error.response?.status >= 500 || !error.response?.data?.errors?.length) throw error;
    body = error.response.data;
  }

  if (body.errors?.length) {
    const error = new Error(body.errors[0]?.message || 'GraphQL error occurred');
    error.graphQLErrors = body.errors;
    if (body.data) error.data = body.data;
    throw error;
  }

  return body.data;
};

export const getChatRestrictions = async patientId =>
  (await sendGraphQL('query ($patientId: Int!) { chatRestrictions(patientId: $patientId) { scope expiresAt canLift } }', { patientId })).chatRestrictions;

export const setChatRestriction = async variables =>
  (await sendGraphQL(`mutation ($patientId: Int!, $scope: ChatRestrictionScope!, $expiresAt: String, $reason: String!) {
    setChatRestriction(patientId: $patientId, scope: $scope, expiresAt: $expiresAt, reason: $reason) { scope expiresAt canLift }
  }`, variables)).setChatRestriction;

export const updateChatPriority = async (chatId, action, reason) =>
  (await sendGraphQL(`mutation ($chatId: ID!, $action: ChatPriorityAction!, $reason: String) {
    updateChatPriority(chatId: $chatId, action: $action, reason: $reason)
  }`, { chatId, action, reason })).updateChatPriority;

// ==================== QUERIES ====================

/**
 * Get pending tickets (awaiting approval)
 */
export const getPendingTickets = async (offset = 0, limit = 50, location = 'Both') => {
  const cacheKey = buildPendingTicketsCacheKey(offset, limit, location);
  const now = Date.now();
  const cachedEntry = pendingTicketsCache.get(cacheKey);

  if (cachedEntry && now - cachedEntry.ts < PENDING_TICKETS_CACHE_TTL_MS) {
    return cachedEntry.data;
  }

  const inFlight = pendingTicketsInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const query = `
    query GetPendingTickets($location: Designation, $offset: Int, $limit: Int) {
      getPendingTickets(location: $location, offset: $offset, limit: $limit) {
        chats {
          id
          patientId
          medicalId
          purpose
          notes
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_start
          session_end
          archived_at
          expiresAt
          closedBy
          lastMessageAt
          unreadCount
          lastMessage {
            id
            text
            stamp
            userType
            promptType
          }
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
          }
        }
        total
      }
    }
  `;

  const request = sendGraphQL(query, { location, offset, limit })
    .then((data) => {
      const payload = data.getPendingTickets;
      pendingTicketsCache.set(cacheKey, { data: payload, ts: Date.now() });
      return payload;
    })
    .finally(() => {
      pendingTicketsInFlight.delete(cacheKey);
    });

  pendingTicketsInFlight.set(cacheKey, request);
  return request;
};

/**
 * Get active tickets (ongoing chats)
 */
export const getActiveTickets = async (offset = 0, limit = 50, location = 'Both') => {
  const query = `
    query GetActiveTickets($location: Designation, $offset: Int, $limit: Int) {
      getActiveTickets(location: $location, offset: $offset, limit: $limit) {
        chats {
          id
          patientId
          medicalId
          purpose
          notes
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_start
          session_end
          archived_at
          expiresAt
          closedBy
          lastMessageAt
          unreadCount
          lastMessage {
            id
            text
            stamp
            userType
            promptType
          }
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
          }
        }
        total
      }
    }
  `;

  const data = await sendGraphQL(query, { location, offset, limit });
  return data.getActiveTickets;
};

/**
 * Get all tickets with optional status filter
 */
export const getAllTickets = async (status = null, offset = 0, limit = 50, location = 'Both') => {
  const query = `
    query GetAllTickets($status: ChatStatus, $location: Designation, $offset: Int, $limit: Int) {
      getAllTickets(status: $status, location: $location, offset: $offset, limit: $limit) {
        chats {
          id
          patientId
          medicalId
          purpose
          notes
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_start
          session_end
          archived_at
          expiresAt
          closedBy
          lastMessageAt
          unreadCount
          lastMessage {
            id
            text
            stamp
            userType
            promptType
          }
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
          }
        }
        total
      }
    }
  `;

  const data = await sendGraphQL(query, { status, location, offset, limit });
  return data.getAllTickets;
};

/**
 * Get archived tickets (closed or expired)
 */
export const getArchivedTickets = async (offset = 0, limit = 50, location = 'Both') => {
  // Get both closed and expired tickets
  const closedResult = await getAllTickets('Closed', offset, limit / 2, location);
  const expiredResult = await getAllTickets('Expired', offset, limit / 2, location);

  const allChats = [...closedResult.chats, ...expiredResult.chats]
    .sort((a, b) => new Date(b.session_end || b.archived_at) - new Date(a.session_end || a.archived_at));

  return {
    chats: allChats.slice(0, limit),
    total: closedResult.total + expiredResult.total
  };
};

/**
 * Get a specific ticket by ID
 */
export const getTicket = async (chatId) => {
  const query = `
    query GetTicket($chatId: ID!) {
      getTicket(chatId: $chatId) {
        id
        patientId
        medicalId
        purpose
        notes
        status
        urgent
        urgencyRequested
        urgencyRemindedAt
        urgencyAcknowledgedAt
        urgencyAcknowledgedBy
        session_start
        session_end
        archived_at
        expiresAt
        closedBy
        patient {
          id
          firstName
          lastName
          email
        }
        medical {
          id
          firstName
          lastName
          email
        }
      }
    }
  `;

  const data = await sendGraphQL(query, { chatId });
  return data.getTicket;
};

/**
 * Get messages for a ticket
 */
export const getMessages = async (chatId, offset = 0, limit = 100, before = null) => {
  const query = `
    query GetMessages($chatId: ID!, $offset: Int, $limit: Int, $before: String) {
      getMessages(chatId: $chatId, offset: $offset, limit: $limit, before: $before) {
        id
        consultationVirtualId
        text
        filename
        documentId
        promptType
        userId
        userType
        stamp
        cursor
        sender {
          id
          firstName
          lastName
          email
        }
      }
    }
  `;

  const data = await sendGraphQL(query, { chatId, offset, limit, before });
  return data.getMessages;
};

// ==================== MUTATIONS ====================

/**
 * Approve a pending ticket
 */
export const approveTicket = async (chatId, notes = null) => {
  const mutation = `
    mutation ApproveTicket($input: ApproveTicketInput!) {
      approveTicket(input: $input) {
        success
        message
        chat {
          id
          patientId
          medicalId
          purpose
          notes
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_start
          session_end
          archived_at
          expiresAt
          closedBy
          lastMessageAt
          unreadCount
          lastMessage {
            id
            text
            stamp
            userType
            promptType
          }
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
          }
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, {
    input: { chatId, notes }
  });
  return data.approveTicket;
};

/**
 * Reject a pending ticket
 */
export const rejectTicket = async (chatId, reason = null) => {
  const mutation = `
    mutation RejectTicket($chatId: ID!, $reason: String) {
      rejectTicket(chatId: $chatId, reason: $reason) {
        success
        message
        chat {
          id
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, { chatId, reason });
  return data.rejectTicket;
};

/**
 * Send a message as staff
 */
export const createMessageRequestId = () => globalThis.crypto.randomUUID();

export const sendMessage = async (
  chatId,
  text = null,
  filename = null,
  promptType = 'text',
  clientRequestId = createMessageRequestId(),
) => {
  const mutation = `
    mutation SendMedicalMessage($input: SendMessageInput!) {
      sendMedicalMessage(input: $input) {
        success
        message {
          id
          consultationVirtualId
          text
          filename
          promptType
          userId
          userType
          stamp
          cursor
          sender {
            id
            firstName
            lastName
            email
          }
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, {
    input: { chatId, text, filename, promptType, clientRequestId }
  });
  return data.sendMedicalMessage;
};

/**
 * Close a ticket
 */
export const closeTicket = async (chatId, notes = null) => {
  const mutation = `
    mutation CloseTicket($input: CloseTicketInput!) {
      closeTicket(input: $input) {
        success
        message
        chat {
          id
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_end
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, {
    input: { chatId, notes }
  });
  return data.closeTicket;
};

// ==================== TRANSFER & TAKEOVER ====================

/**
 * Transfer an ongoing ticket to another staff member
 */
export const transferTicket = async (chatId, toMedicalId) => {
  const mutation = `
    mutation TransferTicket($chatId: ID!, $toMedicalId: Int!) {
      transferTicket(chatId: $chatId, toMedicalId: $toMedicalId) {
        success
        message
        chat {
          id
          patientId
          medicalId
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          purpose
          session_start
          expiresAt
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
            role
          }
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, { chatId, toMedicalId: Number(toMedicalId) });
  return data.transferTicket;
};

/**
 * Admin takeover: assume control of an ongoing ticket
 */
export const takeoverOngoingTicket = async (chatId) => {
  const mutation = `
    mutation TakeoverOngoingTicket($chatId: ID!) {
      takeoverOngoingTicket(chatId: $chatId) {
        success
        message
        chat {
          id
          patientId
          medicalId
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          purpose
          session_start
          expiresAt
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
          }
          medical {
            id
            firstName
            lastName
            email
            role
          }
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, { chatId });
  return data.takeoverOngoingTicket;
};

/**
 * Get staff accounts for transfer dropdown
 * Uses health chat transfer-candidate filtering (permission + branch scoped)
 */
export const getHealthChatStaff = async (chatId) => {
  if (!chatId) return [];

  const query = `
    query GetTransferCandidates($chatId: ID!) {
      getTransferCandidates(chatId: $chatId) {
          id
          firstName
          lastName
          email
          role
          branch
          availability
        }
    }
  `;

  const data = await sendGraphQL(query, { chatId });
  return (data.getTransferCandidates || []).map((staff) => ({
    id: Number(staff.id),
    name: `${staff.firstName || ''} ${staff.lastName || ''}`.trim() || staff.email || `Staff ${staff.id}`,
    email: staff.email || '',
    role: staff.role || null,
    branch: staff.branch || null,
    availability: staff.availability,
  }));
};

// ==================== FILE HANDLING ====================

/**
 * Extend an active session by resetting the inactivity timer
 * @param {string} chatId - The ticket/chat ID
 */
export const extendSession = async (chatId) => {
  const mutation = `
    mutation ExtendSession($chatId: ID!) {
      extendSession(chatId: $chatId) {
        success
        message
        chat {
          id
          status
          urgent
          urgencyRequested
          urgencyRemindedAt
          urgencyAcknowledgedAt
          urgencyAcknowledgedBy
          session_start
          expiresAt
        }
      }
    }
  `;

  const data = await sendGraphQL(mutation, { chatId });
  return data.extendSession;
};

/**
 * Get patient conversations grouped by patient (1 row per patient)
 */
export const getPatientConversations = async (statuses = null, offset = 0, limit = 50, location = 'Both', searchTerm = null) => {
  const query = `
    query GetPatientConversations($location: Designation, $statuses: [ChatStatus], $searchTerm: String, $offset: Int, $limit: Int) {
      getPatientConversations(location: $location, statuses: $statuses, searchTerm: $searchTerm, offset: $offset, limit: $limit) {
        conversations {
          patientId
          canOpenChat
          patient {
            id
            firstName
            lastName
            email
            identifier
            profileType
            branch
            dateOfBirth
            sex
          }
          latestTicket {
            id
            patientId
            medicalId
            purpose
            notes
            status
            urgent
            urgencyRequested
            urgencyRemindedAt
            urgencyAcknowledgedAt
            urgencyAcknowledgedBy
            session_start
            session_end
            archived_at
            expiresAt
            closedBy
            medical {
              id
              firstName
              lastName
              email
              role
            }
          }
          lastMessage {
            id
            text
            stamp
            userType
            promptType
          }
          lastMessageAt
          unreadCount
          activeTicketCount
          totalTicketCount
          tickets {
            id
            medicalId
            medical { id firstName lastName email role }
            expiresAt
            purpose
            status
            urgent
            urgencyRequested
            urgencyRemindedAt
            urgencyAcknowledgedAt
            urgencyAcknowledgedBy
            session_start
            session_end
            archived_at
            closedBy
          }
        }
        total
      }
    }
  `;

  const data = await sendGraphQL(query, { location, statuses, searchTerm: searchTerm || null, offset, limit });
  return data.getPatientConversations;
};

/**
 * Get all messages for a patient across all their tickets
 */
export const getPatientMessages = async (patientId, { before, limit = 50 } = {}) => {
  const query = `
    query GetPatientMessages($patientId: Int!, $limit: Int, $before: String) {
      getPatientMessages(patientId: $patientId, limit: $limit, before: $before) {
        id
        consultationVirtualId
        text
        filename
        documentId
        promptType
        userId
        userType
        stamp
        cursor
        sender {
          id
          firstName
          lastName
          email
        }
      }
    }
  `;

  const data = await sendGraphQL(query, { patientId, limit, before });
  return data.getPatientMessages;
};

/**
 * Upload a file to staging area
 */
export const uploadFile = async (file) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await axiosRequest.post('/media/stage/', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  });

  return response.data.fileId;
};

/**
 * Remove a staged file
 */
export const unstageFile = async (fileId) => {
  await axiosRequest.delete(`/media/unstage/${fileId}`);
};

/**
 * Get the URL for a file
 */
const normalizeTemplateType = (templateType = '') =>
  String(templateType).trim().toLowerCase().replace(/\s+/g, '-');

const resolveStaffDocumentRoute = (documentId, templateType = '', mode = 'view') => {
  const normalizedType = normalizeTemplateType(templateType);
  const normalizedMode = String(mode).trim().toLowerCase() === 'download' ? 'download' : 'view';
  if (normalizedType === 'prescription') {
    return `/documents/prescription/${normalizedMode}/${documentId}`;
  }
  if (normalizedType === 'medical-certificate') {
    return `/documents/medical-certificate/${normalizedMode}/${documentId}`;
  }
  return `/documents/generated/download/${documentId}`;
};

export const getFileUrl = (fileId) => {
  // Virtual IDs are used for generated documents (e.g. prescription, medical certificate).
  if (typeof fileId === 'string' && fileId.startsWith('document:')) {
    // Backward compatible formats:
    // - document:<documentId>
    // - document:<templateType>:<documentId>
    const [, segmentA, segmentB] = fileId.split(':');
    if (segmentA && segmentB) {
      return resolveStaffDocumentRoute(segmentB, segmentA, 'view');
    }

    if (segmentA) {
      return resolveStaffDocumentRoute(segmentA, '', 'view');
    }
  }
  return `/media/record/eConsultation/${fileId}`;
};

// ==================== HELPER FUNCTIONS ====================

/**
 * Format patient name
 */
export const formatPatientName = (patient) => {
  if (!patient) return 'Unknown';
  const { firstName, lastName } = patient;
  if (!lastName && !firstName) return 'Unknown';
  return `${firstName || ''} ${lastName || ''}`.trim();
};

/**
 * Get patient initials
 */
export const getPatientInitials = (patient) => {
  if (!patient) return '?';
  const f = patient.firstName?.[0] || '';
  const l = patient.lastName?.[0] || '';
  return (f + l).toUpperCase() || '?';
};

/**
 * Get status badge class
 */
export const getStatusBadgeClass = (status) => {
  const map = {
    Open: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
    Ongoing: 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300',
    Closed: 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400',
    Expired: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300'
  };
  return map[status] || 'bg-neutral-100 text-neutral-600';
};

/**
 * Format relative time
 */
export const formatRelativeTime = (dateStr) => {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
};
