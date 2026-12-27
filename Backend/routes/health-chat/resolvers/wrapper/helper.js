const db = require("../../../../config/query.js");

// Chat expiry duration in days (based on last activity / message)
const CHAT_EXPIRY_DAYS = 3;

/**
 * Calculate expiry date from the last activity timestamp.
 * Expiry is based on the most recent message (from either side),
 * NOT on session_start.
 * @param {Date|string} lastActivityAt - The last message / activity timestamp
 * @returns {Date} - The expiry date
 */
function calculateExpiryDate(lastActivityAt) {
  if (!lastActivityAt) return null;
  return new Date(new Date(lastActivityAt).getTime() + CHAT_EXPIRY_DAYS * 86_400_000);
}

/**
 * Check if a chat has expired based on the last activity timestamp.
 * @param {Date|string} lastActivityAt - The last message / activity timestamp
 * @returns {boolean} - True if expired (no activity for CHAT_EXPIRY_DAYS)
 */
function isChatExpired(lastActivityAt) {
  if (!lastActivityAt) return false;
  const expiryDate = calculateExpiryDate(lastActivityAt);
  return Date.now() >= expiryDate.getTime();
}

/**
 * Get participant info (name, email) from user ID
 * @param {number} userId - User ID
 * @returns {Promise<Object|null>} - Participant info or null
 */
async function getParticipantInfo(userId, client = db) {
  if (!userId) return null;

  const result = await client.query(
    `SELECT
      uc.id,
      up.first_name,
      up.last_name,
      uc.email,
      up.identifier,
      p.profile,
      up.branch,
      up.date_of_birth,
      up.sex
     FROM "UserCredentials" uc
     LEFT JOIN "UsersPersonal" up ON up.id = uc.id
     LEFT JOIN "Patients" p ON p.id = uc.id
     WHERE uc.id = $1`,
    [userId]
  );

  if (result.rowCount === 0) return null;

  const row = result.rows[0];

  // Safely format date_of_birth
  let formattedDOB = null;
  if (row.date_of_birth) {
    if (row.date_of_birth instanceof Date) {
      formattedDOB = row.date_of_birth.toISOString().split('T')[0];
    } else if (typeof row.date_of_birth === 'string') {
      // Already a string, just extract the date part if it's ISO format
      formattedDOB = row.date_of_birth.split('T')[0];
    }
  }

  return {
    id: row.id,
    firstName: row.first_name || 'Unknown',
    lastName: row.last_name || 'User',
    email: row.email,
    identifier: row.identifier,
    profileType: row.profile || null,
    branch: row.branch || null,
    dateOfBirth: formattedDOB,
    sex: row.sex || null
  };
}

/**
 * Verify patient owns the chat ticket
 * @param {number} chatId - Chat ID
 * @param {number} patientId - Patient ID
 * @returns {Promise<boolean>}
 */
async function verifyPatientOwnsChat(chatId, patientId) {
  const result = await db.query(
    `SELECT 1 FROM "HealthChat" WHERE id = $1 AND "patientId" = $2`,
    [chatId, patientId]
  );
  return result.rowCount > 0;
}

/**
 * Verify medical staff is assigned to the chat
 * @param {number} chatId - Chat ID
 * @param {number} medicalId - Medical staff ID
 * @returns {Promise<boolean>}
 */
async function verifyMedicalAssignedToChat(chatId, medicalId) {
  const result = await db.query(
    `SELECT 1 FROM "HealthChat" WHERE id = $1 AND "medicalId" = $2`,
    [chatId, medicalId]
  );
  return result.rowCount > 0;
}

/**
 * Check if chat is active (not closed or expired)
 * @param {number} chatId - Chat ID
 * @returns {Promise<{isActive: boolean, status: string}>}
 */
async function checkChatStatus(chatId, client = db) {
  const result = await client.query(
    `SELECT hc.status, hc.session_start::timestamptz AS session_start,
            (SELECT MAX(p.stamp)::timestamptz FROM "HealthChatPrompt" p
             WHERE p."consultationVirtualId" = hc.id) AS last_message_at
     FROM "HealthChat" hc WHERE hc.id = $1`,
    [chatId]
  );

  if (result.rowCount === 0) {
    return { isActive: false, status: null };
  }

  const { status, session_start, last_message_at } = result.rows[0];

  // Check if expired by inactivity even if status hasn't been updated yet.
  // Expiry is based on the last message, falling back to session_start.
  if (status === 'Ongoing') {
    const lastActivityAt = last_message_at || session_start;
    if (lastActivityAt && isChatExpired(lastActivityAt)) {
      return { isActive: false, status: 'Expired' };
    }
  }

  const activeStatuses = ['Open', 'Ongoing'];
  return {
    isActive: activeStatuses.includes(status),
    status
  };
}

/**
 * Format chat record with participant info and expiry
 * @param {Object} chat - Raw chat record from DB
 * @returns {Promise<Object>} - Formatted chat with participant info
 */
async function formatChatRecord(chat, client = db) {
  const patient = await getParticipantInfo(chat.patientId, client);
  const medical = await getParticipantInfo(chat.medicalId, client);
  const lastMessageData = await getLastMessageInfo(chat.id, client);

  // Compute expiry based on last message activity (only for Ongoing tickets).
  // Falls back to session_start if no messages exist yet.
  const lastActivityAt = lastMessageData?.lastMessageAt || chat.session_start;
  const expiresAt = chat.status === 'Ongoing' ? calculateExpiryDate(lastActivityAt) : null;

  return {
    ...chat,
    urgencyRemindedAt: chat.urgencyRemindedAt ? new Date(chat.urgencyRemindedAt).toISOString() : null,
    urgencyAcknowledgedAt: chat.urgencyAcknowledgedAt ? new Date(chat.urgencyAcknowledgedAt).toISOString() : null,
    patient,
    medical,
    closedBy: chat.closed_by_type === 'Medical' ? 'Staff' : chat.closed_by_type || null,
    expiresAt,
    lastMessage: lastMessageData?.lastMessage || null,
    lastMessageAt: lastMessageData?.lastMessageAt || null,
    unreadCount: lastMessageData?.unreadCount || 0
  };
}

/**
 * Get last message info for a chat
 * @param {number} chatId - Chat ID
 * @returns {Promise<{lastMessage: Object, lastMessageAt: Date, unreadCount: number}>}
 */
async function getLastMessageInfo(chatId, client = db) {
  // Single query that returns the last message row and the unread count together.
  // Uses a CTE to compute the last Medical stamp once, avoiding a correlated sub-select
  // and reducing three sequential round-trips to one.
  const result = await client.query(
    `WITH last_msg AS (
       SELECT *
       FROM "HealthChatPrompt"
       WHERE "consultationVirtualId" = $1
       ORDER BY stamp DESC, id DESC
       LIMIT 1
     ),
     last_medical AS (
       SELECT id, stamp
       FROM "HealthChatPrompt"
       WHERE "consultationVirtualId" = $1 AND "userType" = 'Medical'
       ORDER BY stamp DESC, id DESC
       LIMIT 1
     ),
     unread AS (
       SELECT COUNT(*)::int AS cnt
       FROM "HealthChatPrompt" p
       LEFT JOIN last_medical lm ON true
       WHERE p."consultationVirtualId" = $1
         AND p."userType" = 'Patient'
         AND (p.stamp, p.id) > (
           COALESCE(lm.stamp, '1970-01-01'::timestamp),
           COALESCE(lm.id, 0)
         )
     )
     SELECT lm.*, lm.stamp::timestamptz AS activity_stamp, u.cnt AS unread_count
     FROM last_msg lm
     CROSS JOIN unread u`,
    [chatId]
  );

  if (result.rowCount === 0) {
    return { lastMessage: null, lastMessageAt: null, unreadCount: 0 };
  }

  const { activity_stamp, ...row } = result.rows[0];
  // One participant lookup (null-safe for system messages with userId = null)
  const sender = await getParticipantInfo(row.userId, client);

  return {
    lastMessage: { ...row, sender },
    lastMessageAt: activity_stamp || row.stamp,
    unreadCount: row.unread_count || 0
  };
}

/**
 * Format message with sender info
 * @param {Object} message - Raw message record from DB
 * @returns {Promise<Object>} - Formatted message with sender info
 */
async function formatMessage(message) {
  const sender = await getParticipantInfo(message.userId);
  const { stagedFilename, clientRequestId, ...publicMessage } = message;
  return {
    ...publicMessage,
    sender
  };
}

/**
 * Batch-fetch participant info for multiple user IDs in a single query.
 * Returns a Map of userId -> participant info.
 * @param {number[]} userIds - Array of user IDs
 * @returns {Promise<Map<number, Object>>}
 */
async function getParticipantInfoBatch(userIds) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return new Map();

  const result = await db.query(
    `SELECT
      uc.id,
      up.first_name,
      up.last_name,
      uc.email,
      up.identifier,
      p.profile,
      up.branch,
      up.date_of_birth,
      up.sex
     FROM "UserCredentials" uc
     LEFT JOIN "UsersPersonal" up ON up.id = uc.id
     LEFT JOIN "Patients" p ON p.id = uc.id
     WHERE uc.id = ANY($1)`,
    [uniqueIds]
  );

  const map = new Map();
  for (const row of result.rows) {
    // Safely format date_of_birth
    let formattedDOB = null;
    if (row.date_of_birth) {
      if (row.date_of_birth instanceof Date) {
        formattedDOB = row.date_of_birth.toISOString().split('T')[0];
      } else if (typeof row.date_of_birth === 'string') {
        // Already a string, just extract the date part if it's ISO format
        formattedDOB = row.date_of_birth.split('T')[0];
      }
    }

    map.set(row.id, {
      id: row.id,
      firstName: row.first_name || 'Unknown',
      lastName: row.last_name || 'User',
      email: row.email,
      identifier: row.identifier,
      profileType: row.profile || null,
      branch: row.branch || null,
      dateOfBirth: formattedDOB,
      sex: row.sex || null
    });
  }
  return map;
}

/**
 * Batch-fetch last message info for multiple chat IDs in two queries.
 * Returns a Map of chatId -> { lastMessage, lastMessageAt, unreadCount }.
 * @param {number[]} chatIds - Array of chat IDs
 * @returns {Promise<Map<number, Object>>}
 */
async function getLastMessageInfoBatch(chatIds) {
  // Get last message per chat using DISTINCT ON
  const lastMsgResult = await db.query(
    `SELECT DISTINCT ON ("consultationVirtualId") *, stamp::timestamptz AS activity_stamp
     FROM "HealthChatPrompt"
     WHERE "consultationVirtualId" = ANY($1)
     ORDER BY "consultationVirtualId", stamp DESC, id DESC`,
    [chatIds]
  );

  // Get unread counts per chat in a single query.
  // Pre-compute the last Medical message per chat using a CTE. Including the ID
  // keeps unread counts deterministic when messages share a timestamp.
  const unreadResult = await db.query(
    `WITH LastMedicalMsg AS (
       SELECT DISTINCT ON ("consultationVirtualId") "consultationVirtualId", id, stamp
       FROM "HealthChatPrompt"
       WHERE "consultationVirtualId" = ANY($1) AND "userType" = 'Medical'
       ORDER BY "consultationVirtualId", stamp DESC, id DESC
     )
     SELECT
       p."consultationVirtualId" AS chat_id,
       COUNT(*)::int AS count
     FROM "HealthChatPrompt" p
     LEFT JOIN LastMedicalMsg lm ON lm."consultationVirtualId" = p."consultationVirtualId"
     WHERE p."consultationVirtualId" = ANY($1)
       AND p."userType" = 'Patient'
       AND (p.stamp, p.id) > (
         COALESCE(lm.stamp, '1970-01-01'::timestamp),
         COALESCE(lm.id, 0)
       )
     GROUP BY p."consultationVirtualId"`,
    [chatIds]
  );

  const unreadMap = new Map();
  for (const row of unreadResult.rows) {
    unreadMap.set(row.chat_id, row.count);
  }

  // Collect sender IDs for batch lookup
  const senderIds = lastMsgResult.rows.map(r => r.userId).filter(Boolean);
  const senderMap = await getParticipantInfoBatch(senderIds);

  const map = new Map();
  for (const chatId of chatIds) {
    const lastMsg = lastMsgResult.rows.find(r => r.consultationVirtualId === chatId);
    if (!lastMsg) {
      map.set(chatId, { lastMessage: null, lastMessageAt: null, unreadCount: 0 });
    } else {
      const { activity_stamp, ...message } = lastMsg;
      map.set(chatId, {
        lastMessage: { ...message, sender: senderMap.get(message.userId) || null },
        lastMessageAt: activity_stamp || message.stamp,
        unreadCount: unreadMap.get(chatId) || 0
      });
    }
  }
  return map;
}

/**
 * Format multiple chat records in batch, avoiding N+1 queries.
 * @param {Object[]} chats - Array of raw chat records from DB
 * @returns {Promise<Object[]>} - Formatted chats with participant info
 */
async function formatChatRecordsBatch(chats) {
  if (chats.length === 0) return [];

  // Collect all unique user IDs
  const userIds = [];
  const chatIds = [];
  for (const chat of chats) {
    if (chat.patientId) userIds.push(chat.patientId);
    if (chat.medicalId) userIds.push(chat.medicalId);
    chatIds.push(chat.id);
  }

  // Batch fetch participants and last messages
  const [participantMap, lastMessageMap] = await Promise.all([
    getParticipantInfoBatch(userIds),
    getLastMessageInfoBatch(chatIds)
  ]);

  return chats.map(chat => {
    const lastMessageData = lastMessageMap.get(chat.id);
    // Compute expiry based on last message activity (only for Ongoing tickets)
    const lastActivityAt = lastMessageData.lastMessageAt || chat.session_start;
    const expiresAt = chat.status === 'Ongoing' ? calculateExpiryDate(lastActivityAt) : null;
    return {
      ...chat,
      urgencyRemindedAt: chat.urgencyRemindedAt ? new Date(chat.urgencyRemindedAt).toISOString() : null,
      urgencyAcknowledgedAt: chat.urgencyAcknowledgedAt ? new Date(chat.urgencyAcknowledgedAt).toISOString() : null,
      patient: participantMap.get(chat.patientId) || null,
      medical: participantMap.get(chat.medicalId) || null,
      closedBy: chat.closed_by_type === 'Medical' ? 'Staff' : chat.closed_by_type || null,
      expiresAt,
      lastMessage: lastMessageData.lastMessage || null,
      lastMessageAt: lastMessageData.lastMessageAt || null,
      unreadCount: lastMessageData.unreadCount || 0
    };
  });
}

// Global reads can share an expiry sweep. Patient-scoped reads and writes
// check their own tickets immediately.
let lastAutoExpireRun = 0;
let globalExpiryRun;
const AUTO_EXPIRE_COOLDOWN_MS = 30_000;

async function expireTickets(patientId) {
  const inactivityHours = CHAT_EXPIRY_DAYS * 24;
  const expiryCandidates = `
    SELECT hc.id, CASE
      WHEN hc.status = 'Ongoing'
        AND COALESCE(activity.last_stamp, hc.session_start) + INTERVAL '${inactivityHours} hours' <= clock_timestamp()
        THEN 'This ticket has been automatically closed by the system after ${CHAT_EXPIRY_DAYS} days of inactivity.'
      WHEN hc.status = 'Open' AND uc.credentials_status = 'Inactive'
        THEN 'This ticket has been automatically closed because the patient account is inactive.'
      WHEN hc.status = 'Open' AND activity.last_stamp IS NULL
        THEN 'This ticket has been automatically closed (no activity recorded).'
      WHEN hc.status = 'Open' AND activity.last_stamp + INTERVAL '${inactivityHours} hours' <= clock_timestamp()
        THEN 'This consultation request was automatically closed by the system after ${CHAT_EXPIRY_DAYS} days without a staff response.'
    END AS reason
    FROM "HealthChat" hc
    LEFT JOIN "UserCredentials" uc ON uc.id = hc."patientId"
    CROSS JOIN LATERAL (
      SELECT MAX(stamp) AS last_stamp FROM "HealthChatPrompt"
      WHERE "consultationVirtualId" = hc.id
    ) activity
    WHERE hc.status IN ('Open', 'Ongoing')`;
  const client = await db.connect();

  try {
    await client.query('BEGIN');
    const candidates = await client.query(
      `SELECT hc.id FROM "HealthChat" hc
       JOIN (${expiryCandidates}${patientId == null ? '' : ' AND hc."patientId" = $1'}) candidate
         ON candidate.id = hc.id
       WHERE candidate.reason IS NOT NULL
       ORDER BY hc.id FOR UPDATE OF hc`,
      patientId == null ? [] : [patientId]
    );

    let expiredCount = 0;
    if (candidates.rowCount > 0) {
      // Re-read activity under the lock. An extension or message may have
      // committed while the first statement waited for the ticket.
      const result = await client.query(
        `WITH candidates AS (${expiryCandidates} AND hc.id = ANY($1)),
         expired AS (
           UPDATE "HealthChat" hc
           SET status = 'Expired', session_end = clock_timestamp(), closed_by_type = 'System'
           FROM candidates
           WHERE hc.id = candidates.id AND candidates.reason IS NOT NULL
           RETURNING hc.id, candidates.reason
         )
         INSERT INTO "HealthChatPrompt" ("consultationVirtualId", "text", "promptType", "userId", "userType")
         SELECT id, reason, 'system', NULL, 'Medical' FROM expired`,
        [candidates.rows.map(({ id }) => id)]
      );
      expiredCount = result.rowCount;
    }

    await client.query('COMMIT');
    return expiredCount;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function autoExpireTickets(patientId = null) {
  if (patientId != null) return expireTickets(patientId);
  if (globalExpiryRun) return globalExpiryRun;
  if (Date.now() - lastAutoExpireRun < AUTO_EXPIRE_COOLDOWN_MS) return 0;

  globalExpiryRun = expireTickets(null);
  try {
    const count = await globalExpiryRun;
    lastAutoExpireRun = Date.now();
    return count;
  } finally {
    globalExpiryRun = null;
  }
}

/**
 * Check if patient has an active (non-closed/expired) ticket
 * Also handles auto-expiry check for ongoing tickets
 * @param {number} patientId - Patient ID
 * @returns {Promise<boolean>}
 */
async function hasActiveTicket(patientId) {
  // First, auto-expire any expired ongoing tickets for this patient
  await autoExpireTickets(patientId);

  const result = await db.query(
    `SELECT 1 FROM "HealthChat"
     WHERE "patientId" = $1
     AND status IN ('Open', 'Ongoing')
     LIMIT 1`,
    [patientId]
  );
  return result.rowCount > 0;
}

async function getPatientIdFromChatId(chatId) {
  const result = await db.query(
    `SELECT "patientId" FROM "HealthChat"
     WHERE id = $1`,
    [chatId]
  );
  return result.rowCount > 0 ? result.rows[0].patientId : null;
}

module.exports = {
  CHAT_EXPIRY_DAYS,
  calculateExpiryDate,
  isChatExpired,
  getParticipantInfo,
  getParticipantInfoBatch,
  verifyPatientOwnsChat,
  verifyMedicalAssignedToChat,
  checkChatStatus,
  formatChatRecord,
  formatChatRecordsBatch,
  formatMessage,
  hasActiveTicket,
  autoExpireTickets,
  getLastMessageInfo,
  getPatientIdFromChatId,
};
