const db = require("../../../../config/query.js");
const { assertRequestAllowed } = require('../../priority');
const { throwGraphQLError } = require("../../../../utils/graphql-helper.js");
const { promoteFile, copyStagedFile, unstageFile, deleteFile } = require("../../../../config/multer.js");
const { emitToUser, emitToAuthorizedHealthChatRoom, emitToAuthorizedHealthChatStaffByPatient, emitToAuthorizedHealthChatUser, removeUserFromRoom, notifyUser } = require("../../../../config/sockets");
const {
  isMedicalAdmin,
  isMedicalPermittedPatientBased,
  permissions,
} = require("../../../../services/authorization/permit.js");
const logger = require("../../../../utils/logger.js");
const {
  verifyPatientOwnsChat,
  verifyMedicalAssignedToChat,
  checkChatStatus,
  formatChatRecord,
  formatChatRecordsBatch,
  formatMessage,
  getParticipantInfo,
  getParticipantInfoBatch,
  autoExpireTickets,
  getLastMessageInfo,
  CHAT_EXPIRY_DAYS
} = require("./helper.js");

const CLIENT_REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function auditHealthChatRead(userId, action, details, patientId = null) {
  await db.setSystemAuditLog({
    eventType: 'HEALTH_CHAT_ACCESS',
    actorId: userId,
    actorType: 'Staff',
    targetId: patientId,
    action,
    details: JSON.stringify(details),
    changedBy: 'Medical',
  });
}

function validateClientRequestId(clientRequestId, res) {
  if (clientRequestId != null && !CLIENT_REQUEST_ID_PATTERN.test(String(clientRequestId))) {
    throwGraphQLError(res).message("Invalid client request ID.").status(400).throw();
  }
  return clientRequestId == null ? null : String(clientRequestId).toLowerCase();
}

async function findMessageByClientRequest({ chatId, userId, userType, clientRequestId }) {
  if (!clientRequestId) return null;
  const result = await db.query(
    `SELECT *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor
     FROM "HealthChatPrompt"
     WHERE "consultationVirtualId" = $1 AND "userType" = $2
       AND "userId" = $3 AND "clientRequestId" = $4::uuid
     LIMIT 1`,
    [chatId, userType, userId, clientRequestId]
  );
  return result.rows[0] || null;
}

async function cleanupRetriedStagedFile(message, userId, filename) {
  if (!filename || !message.stagedFilename || String(message.stagedFilename).toLowerCase() !== String(filename).toLowerCase()) return;
  try { await unstageFile(userId, filename); }
  catch (error) {
    if (error.message !== 'FILE_NOT_FOUND') logger.warn(`[HEALTHCHAT] Staged attachment cleanup failed: ${error.message}`);
  }
}

function auditPatientChat(client, userId, action, details) {
  return db.setSystemAuditLog({
    client, eventType: 'HEALTHCHAT_ACTIVITY', actorId: userId, actorType: 'Patient',
    targetId: userId, action, changedBy: 'Patient', details: JSON.stringify(details),
  });
}

async function runPatientChatWrite(userId, action, details, sql, params) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(sql, params);
    if (result.rows.length) await auditPatientChat(client, userId, action, details);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

async function persistMessageWithClientRequest({
  chatId, userId, userType, text, filename, promptType, clientRequestId, res, isAdmin = false,
}) {
  const client = await db.connect();
  let copiedFilename = null;
  let commitAttempted = false;
  try {
    await client.query('BEGIN');
    const lockKey = `${chatId}:${userType}:${userId}:${clientRequestId}`;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lockKey]);

    const existing = await client.query(
      `SELECT *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor
       FROM "HealthChatPrompt"
       WHERE "consultationVirtualId" = $1 AND "userType" = $2
         AND "userId" = $3 AND "clientRequestId" = $4::uuid
       LIMIT 1`,
      [chatId, userType, userId, clientRequestId]
    );
    if (existing.rows[0]) {
      await client.query('COMMIT');
      await cleanupRetriedStagedFile(existing.rows[0], userId, filename);
      return { row: existing.rows[0], created: false };
    }

    const eligible = userType === 'Patient'
      ? await client.query(
        `SELECT id FROM "HealthChat"
         WHERE id = $1 AND "patientId" = $2 AND status IN ('Open', 'Ongoing')
         FOR UPDATE`,
        [chatId, userId]
      )
      : await client.query(
        `SELECT id FROM "HealthChat"
         WHERE id = $1 AND status = 'Ongoing'
           AND ($2::boolean OR "medicalId" = $3)
         FOR UPDATE`,
        [chatId, isAdmin, userId]
      );
    if (!eligible.rows[0]) {
      throwGraphQLError(res).message("The chat is no longer active or assigned to this user.").status(409).throw();
    }

    const { isActive, status } = await checkChatStatus(chatId, client);
    if (!isActive) {
      throwGraphQLError(res).message(`Cannot send message. Chat is ${status || 'not active'}.`).status(409).throw();
    }

    const finalFilename = filename && promptType === 'file'
      ? (copiedFilename = await copyStagedFile(userId, filename, 'eConsultation'))
      : filename || null;
    const inserted = await client.query(
      `INSERT INTO "HealthChatPrompt"
       ("consultationVirtualId", "text", "filename", "promptType", "userId", "userType", "clientRequestId", "stagedFilename", stamp)
       VALUES ($1, $2, $3, $4, $5, $6, $7::uuid, $8::uuid, clock_timestamp())
       RETURNING *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor`,
      [chatId, text || null, finalFilename, promptType, userId, userType, clientRequestId, copiedFilename ? filename : null]
    );
    if (userType === 'Patient') {
      await auditPatientChat(client, userId, 'SEND_PATIENT_CHAT_MESSAGE', { chatId, messageId: inserted.rows[0].id });
    }
    commitAttempted = true;
    await client.query('COMMIT');
    if (copiedFilename) {
      try { await unstageFile(userId, filename); }
      catch (error) { logger.warn(`[HEALTHCHAT] Staged attachment cleanup failed: ${error.message}`); }
    }
    return { row: inserted.rows[0], created: true };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    if (copiedFilename && !commitAttempted) {
      try { await deleteFile('eConsultation', copiedFilename); }
      catch (cleanupError) { logger.warn(`[HEALTHCHAT] Attachment cleanup failed: ${cleanupError.message}`); }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function getPatientBranch(patientId) {
  if (!patientId) return 'Both';

  const result = await db.query(
    `SELECT branch
     FROM "UsersPersonal"
     WHERE id = $1
     LIMIT 1`,
    [patientId]
  );

  return result.rows[0]?.branch || 'Both';
}

function branchAllowsPatient(staffBranch, patientBranch) {
  return staffBranch === 'Both' || patientBranch === 'Both' || staffBranch === patientBranch;
}

async function recordHandoff(client, chatId, actorId, fromId, toId, action) {
  const names = await client.query(
    'SELECT id, first_name, last_name FROM "UsersPersonal" WHERE id = ANY($1::int[])',
    [[...new Set([actorId, fromId, toId].filter(Boolean).map(Number))]]
  );
  const label = (id) => {
    const person = names.rows.find(row => Number(row.id) === Number(id));
    return [person?.first_name, person?.last_name].filter(Boolean).join(' ') || (id ? `Staff #${id}` : 'Unassigned');
  };
  const text = action === 'takeover'
    ? `${label(actorId)} took over this conversation from ${label(fromId)}.`
    : `${label(actorId)} transferred this conversation from ${label(fromId)} to ${label(toId)}.`;
  const result = await client.query(
    `INSERT INTO "HealthChatPrompt" ("consultationVirtualId", "text", "promptType", "userId", "userType") VALUES ($1, $2, 'system', $3, 'Medical') RETURNING *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor`,
    [chatId, text, actorId]
  );
  return result.rows[0];
}

async function emitHealthChatStaffEventByPatient(patientId, eventName, payload) {
  await emitToAuthorizedHealthChatStaffByPatient(patientId, eventName, payload);
}

const Query = {
  // ==================== PATIENT QUERIES ====================

  /**
   * Get patient's tickets with optional status filter
   */
  _getMyTickets: async (_, { status, offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Auto-expire any expired ongoing tickets for this patient
    await autoExpireTickets(user.id);

    let query = `
      SELECT * FROM "HealthChat"
      WHERE "patientId" = $1
    `;
    const params = [user.id];

    if (status) {
      query += ` AND status = $2`;
      params.push(status);
    }

    query += ` ORDER BY id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit || 10, offset || 0);

    const result = await db.query(query, params);

    // Get total count
    let countQuery = `SELECT COUNT(*)::int AS total FROM "HealthChat" WHERE "patientId" = $1`;
    const countParams = [user.id];
    if (status) {
      countQuery += ` AND status = $2`;
      countParams.push(status);
    }
    const countResult = await db.query(countQuery, countParams);

    const chats = await formatChatRecordsBatch(result.rows);
    return {
      chats,
      total: countResult.rows[0]?.total || 0
    };
  },

  /**
   * Get a specific ticket owned by patient
   */
  _getMyTicket: async (_, { chatId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Auto-expire any expired ongoing tickets for this patient
    await autoExpireTickets(user.id);

    const result = await db.query(
      `SELECT * FROM "HealthChat" WHERE id = $1 AND "patientId" = $2`,
      [chatId, user.id]
    );

    if (result.rowCount === 0) {
      return null;
    }

    return await formatChatRecord(result.rows[0]);
  },

  /**
   * Get messages for a ticket (patient view)
   */
  _getTicketMessages: async (_, { chatId, offset, limit, before }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Verify patient owns this chat
    const owns = await verifyPatientOwnsChat(chatId, user.id);
    if (!owns) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    const pageSize = Math.min(100, Math.max(1, Number.isInteger(limit) ? limit : 50));
    let result;
    if (before) {
      const match = String(before).match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,6}(?:Z|[+-]\d\d:\d\d))\|(\d+)$/);
      const cursorId = Number(match?.[2]);
      if (!match || !Number.isSafeInteger(cursorId) || cursorId <= 0 || !Number.isFinite(Date.parse(match[1]))) {
        throwGraphQLError(res).message("Invalid message cursor").status(400).throw();
      }
      result = await db.query(
        `SELECT page.*, to_char(page.stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || page.id::text AS cursor
         FROM (
           SELECT * FROM "HealthChatPrompt"
           WHERE "consultationVirtualId" = $1 AND (stamp, id) < ($2::timestamptz, $3::int)
           ORDER BY stamp DESC, id DESC
           LIMIT $4
         ) page
         ORDER BY stamp ASC, id ASC`,
        [chatId, match[1], cursorId, pageSize]
      );
    } else {
      // Keep offset for older clients during rollout; new clients use before cursors.
      const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
      result = await db.query(
        `SELECT page.*, to_char(page.stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || page.id::text AS cursor
         FROM (
           SELECT * FROM "HealthChatPrompt"
           WHERE "consultationVirtualId" = $1
           ORDER BY stamp DESC, id DESC
           LIMIT $2 OFFSET $3
         ) page
         ORDER BY stamp ASC, id ASC`,
        [chatId, pageSize, safeOffset]
      );
    }

    // Batch-fetch all sender info in one query to avoid N+1
    const senderIds = result.rows.map(r => r.userId).filter(Boolean);
    const senderMap = await getParticipantInfoBatch(senderIds);
    return result.rows.map(row => ({ ...row, sender: senderMap.get(row.userId) || null }));
  },

  // ==================== MEDICAL QUERIES ====================

  /**
   * Get pending tickets awaiting approval, filtered by location
   */
  _getPendingTickets: async (_, { location = 'Both', offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Auto-expire any expired ongoing tickets
    await autoExpireTickets();

    let query = `SELECT * FROM "HealthChat" WHERE status = 'Open'`;
    const params = [];

    // Filter by location if not 'Both'
    if (location && location !== 'Both') {
      query += ` AND "patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $1
      )`;
      params.push(location);
    }

    query += ` ORDER BY (urgent AND "urgencyRequested" AND "urgencyAcknowledgedAt" IS NULL) DESC, ("urgencyRequested" AND "urgencyAcknowledgedAt" IS NULL AND "urgencyRemindedAt" IS NOT NULL) DESC, id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit || 10, offset || 0);

    const result = await db.query(query, params);

    // Get count
    let countQuery = `SELECT COUNT(*)::int AS total FROM "HealthChat" WHERE status = 'Open'`;
    const countParams = [];
    if (location && location !== 'Both') {
      countQuery += ` AND "patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $1
      )`;
      countParams.push(location);
    }

    const countResult = await db.query(countQuery, countParams);

    const chats = await formatChatRecordsBatch(result.rows);
    await auditHealthChatRead(user.id, 'LIST_PENDING_HEALTH_CHAT_TICKETS', { location: location || 'Both', resultCount: chats.length });

    return {
      chats,
      total: countResult.rows[0]?.total || 0
    };
  },

  /**
   * Get active (ongoing) tickets assigned to any medical staff, filtered by location
   */
  _getActiveTickets: async (_, { location = 'Both', offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Auto-expire any expired ongoing tickets (critical for this query)
    await autoExpireTickets();

    let query = `SELECT * FROM "HealthChat" WHERE status = 'Ongoing'`;
    const params = [];

    // Filter by location if not 'Both'
    if (location && location !== 'Both') {
      query += ` AND "patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $1
      )`;
      params.push(location);
    }

    // One-staff policy: non-admin users can only see ongoing chats assigned to them.
    if (!isAdmin) {
      query += ` AND "medicalId" = $${params.length + 1}`;
      params.push(user.id);
    }

    query += ` ORDER BY session_start DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit || 10, offset || 0);

    const result = await db.query(query, params);

    // Get count
    let countQuery = `SELECT COUNT(*)::int AS total FROM "HealthChat" WHERE status = 'Ongoing'`;
    const countParams = [];
    if (location && location !== 'Both') {
      countQuery += ` AND "patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $1
      )`;
      countParams.push(location);
    }

    if (!isAdmin) {
      countQuery += ` AND "medicalId" = $${countParams.length + 1}`;
      countParams.push(user.id);
    }

    const countResult = await db.query(countQuery, countParams);

    const chats = await formatChatRecordsBatch(result.rows);
    await auditHealthChatRead(user.id, 'LIST_ACTIVE_HEALTH_CHAT_TICKETS', { location: location || 'Both', resultCount: chats.length });

    return {
      chats,
      total: countResult.rows[0]?.total || 0
    };
  },

  /**
   * Get all tickets with optional status and location filter
   */
  _getAllTickets: async (_, { location = 'Both', status, offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Auto-expire any expired ongoing tickets
    await autoExpireTickets();

    let query = `SELECT * FROM "HealthChat"`;
    const params = [];
    const conditions = [];

    if (status) {
      conditions.push(`status = $${params.length + 1}`);
      params.push(status);
    }

    // Filter by location if not 'Both'
    if (location && location !== 'Both') {
      conditions.push(`"patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $${params.length + 1}
      )`);
      params.push(location);
    }

    // One-staff policy: non-admin users can see all Open tickets (pending queue)
    // and only their own non-Open tickets.
    if (!isAdmin) {
      conditions.push(`(status = 'Open' OR "medicalId" = $${params.length + 1})`);
      params.push(user.id);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ` ORDER BY id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit || 10, offset || 0);

    const result = await db.query(query, params);

    // Get total count
    let countQuery = `SELECT COUNT(*)::int AS total FROM "HealthChat"`;
    const countParams = [];
    const countConditions = [];

    if (status) {
      countConditions.push(`status = $${countParams.length + 1}`);
      countParams.push(status);
    }

    if (location && location !== 'Both') {
      countConditions.push(`"patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $${countParams.length + 1}
      )`);
      countParams.push(location);
    }

    if (!isAdmin) {
      countConditions.push(`(status = 'Open' OR "medicalId" = $${countParams.length + 1})`);
      countParams.push(user.id);
    }

    if (countConditions.length > 0) {
      countQuery += ` WHERE ${countConditions.join(' AND ')}`;
    }

    const countResult = await db.query(countQuery, countParams);

    const chats = await formatChatRecordsBatch(result.rows);
    await auditHealthChatRead(user.id, 'LIST_HEALTH_CHAT_TICKETS', { location: location || 'Both', status: status || null, resultCount: chats.length });

    return {
      chats,
      total: countResult.rows[0]?.total || 0
    };
  },

  /**
   * Get a specific ticket (medical view - can see any)
   */
  _getTicket: async (_, { chatId }, { user, res, patientId }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Auto-expire any expired ongoing tickets
    await autoExpireTickets(patientId);

    const result = await db.query(
      `SELECT *
       FROM "HealthChat"
       WHERE id = $1
         AND ($2::boolean = true OR status = 'Open' OR "medicalId" = $3)`,
      [chatId, isAdmin, user.id]
    );

    if (result.rowCount === 0) {
      return null;
    }

    await auditHealthChatRead(user.id, 'VIEW_HEALTH_CHAT_TICKET', { chatId: Number(chatId), status: result.rows[0].status }, result.rows[0].patientId ?? null);
    return await formatChatRecord(result.rows[0]);
  },

  /**
   * Get messages for any ticket (medical view)
   */
  _getMessages: async (_, { chatId, offset, limit, before }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    const chatResult = await db.query(
      `SELECT status, "medicalId", "patientId"
       FROM "HealthChat"
       WHERE id = $1`,
      [chatId]
    );

    if (chatResult.rowCount === 0) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    const chat = chatResult.rows[0];
    if (!isAdmin && chat.status !== 'Open' && Number(chat.medicalId) !== Number(user.id)) {
      throwGraphQLError(res).message("Access denied").status(403).throw();
    }

    const pageSize = Math.min(100, Math.max(1, Number.isInteger(limit) ? limit : 50));
    const cursorMatch = before && String(before).match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,6}(?:Z|[+-]\d\d:\d\d))\|(\d+)$/);
    const cursorId = Number(cursorMatch?.[2]);
    if (before && (!cursorMatch || !Number.isSafeInteger(cursorId) || cursorId <= 0 || !Number.isFinite(Date.parse(cursorMatch[1])))) {
      throwGraphQLError(res).message("Invalid message cursor").status(400).throw();
    }
    const result = await db.query(
      `SELECT page.*, to_char(page.stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || page.id::text AS cursor
       FROM (
         SELECT * FROM "HealthChatPrompt"
         WHERE "consultationVirtualId" = $1
           AND ($2::timestamptz IS NULL OR (stamp, id) < ($2::timestamptz, $3::int))
         ORDER BY stamp DESC, id DESC
         LIMIT $4 OFFSET $5
       ) page
       ORDER BY stamp ASC, id ASC`,
      [chatId, cursorMatch ? cursorMatch[1] : null, cursorMatch ? cursorId : 0,
        pageSize, cursorMatch ? 0 : (Number.isInteger(offset) && offset >= 0 ? offset : 0)]
    );

    // Batch-fetch all sender info in one query to avoid N+1
    const senderIds = result.rows.map(r => r.userId).filter(Boolean);
    const senderMap = await getParticipantInfoBatch(senderIds);
    await auditHealthChatRead(user.id, 'VIEW_HEALTH_CHAT_MESSAGES', { chatId: Number(chatId), resultCount: result.rows.length }, chat.patientId ?? null);
    return result.rows.map(row => ({ ...row, sender: senderMap.get(row.userId) || null }));
  },

  /**
   * Get conversations grouped by patient (1 row per patient), filtered by location
   * Returns patients with their latest ticket and last message info
   */
  _getPatientConversations: async (_, { location = 'Both', statuses, searchTerm, offset, limit }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Auto-expire any expired ongoing tickets
    await autoExpireTickets();

    const params = [];
    const whereConditions = [];

    if (statuses && statuses.length > 0) {
      whereConditions.push(`status = ANY($${params.length + 1})`);
      params.push(statuses);
    }

    const normalizedSearchTerm = typeof searchTerm === 'string' ? searchTerm.trim() : '';
    const hasSearchTerm = normalizedSearchTerm.length >= 2;
    if (hasSearchTerm) {
      const prefixTerm = `${normalizedSearchTerm}%`;
      const anyTerm = `%${normalizedSearchTerm}%`;
      const tokens = normalizedSearchTerm.split(/\s+/).filter(Boolean);
      const hasTwoTokens = tokens.length >= 2;
      const token1Any = hasTwoTokens ? `%${tokens[0]}%` : null;
      const token2Any = hasTwoTokens ? `%${tokens[1]}%` : null;
      const baseIndex = params.length + 1;

      whereConditions.push(`EXISTS (
        SELECT 1
        FROM "UsersPersonal" up
        JOIN "UserCredentials" uc ON uc.id = up.id
        LEFT JOIN LATERAL (
          SELECT l.first_name, l.last_name
          FROM "UsersPersonalLog" l
          WHERE l.user_id = up.id
          ORDER BY l.created_at DESC
          LIMIT 1
        ) upl ON true
        WHERE up.id = "HealthChat"."patientId"
          AND (
            up.identifier::text ILIKE $${baseIndex}
            OR (COALESCE(upl.first_name, up.first_name, '') || ' ' || COALESCE(upl.last_name, up.last_name, '')) ILIKE $${baseIndex + 1}
            OR (COALESCE(upl.last_name, up.last_name, '') || ', ' || COALESCE(upl.first_name, up.first_name, '')) ILIKE $${baseIndex + 1}
            OR COALESCE(upl.first_name, up.first_name, '') ILIKE $${baseIndex + 1}
            OR COALESCE(upl.last_name, up.last_name, '') ILIKE $${baseIndex + 1}
            OR COALESCE(uc.email, '') ILIKE $${baseIndex + 1}
            OR (
              $${baseIndex + 4}::boolean = true AND (
                (COALESCE(upl.first_name, up.first_name, '') ILIKE $${baseIndex + 2} AND COALESCE(upl.last_name, up.last_name, '') ILIKE $${baseIndex + 3})
                OR
                (COALESCE(upl.last_name, up.last_name, '') ILIKE $${baseIndex + 2} AND COALESCE(upl.first_name, up.first_name, '') ILIKE $${baseIndex + 3})
              )
            )
          )
      )`);
      params.push(prefixTerm, anyTerm, token1Any, token2Any, hasTwoTokens);
    }

    if (location && location !== 'Both') {
      whereConditions.push(`"patientId" IN (
        SELECT up.id FROM "UsersPersonal" up
        WHERE up.branch = $${params.length + 1}
      )`);
      params.push(location);
    }

    const whereClause = whereConditions.length > 0
      ? `WHERE ${whereConditions.join(' AND ')}`
      : '';

    // Get unique patients with their latest ticket
    // Use ROW_NUMBER to get one row per patient, ordered by priority (Ongoing > Open > others)
    const query = `
      WITH RankedTickets AS (
        SELECT
          *,
          ROW_NUMBER() OVER (
            PARTITION BY "patientId"
            ORDER BY
              CASE
                WHEN status = 'Ongoing' THEN 0
                WHEN status = 'Open' THEN 1
                ELSE 2
              END,
              COALESCE(session_start, NOW()) DESC,
              id DESC
          ) as rn
        FROM "HealthChat"
        ${whereClause}
      ),
      LatestTickets AS (
        SELECT * FROM RankedTickets WHERE rn = 1
      ),
      TicketCounts AS (
        SELECT
          "patientId",
          COUNT(*) FILTER (WHERE status IN ('Open', 'Ongoing')) as active_count,
          COUNT(*) as total_count
        FROM "HealthChat"
        ${whereClause}
        GROUP BY "patientId"
      )
      SELECT
        lt.*,
        tc.active_count,
        tc.total_count
      FROM LatestTickets lt
      LEFT JOIN TicketCounts tc ON lt."patientId" = tc."patientId"
      ORDER BY
        (lt.urgent AND lt."urgencyRequested" AND lt."urgencyAcknowledgedAt" IS NULL AND lt.status IN ('Open', 'Ongoing')) DESC,
        (lt.urgent AND lt."urgencyRequested" AND lt."urgencyAcknowledgedAt" IS NULL AND lt."urgencyRemindedAt" IS NOT NULL AND lt.status IN ('Open', 'Ongoing')) DESC,
        CASE
          WHEN lt.status = 'Ongoing' THEN 0
          WHEN lt.status = 'Open' THEN 1
          ELSE 2
        END,
        COALESCE(lt.session_start, NOW()) DESC,
        lt.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    const queryParams = [...params, limit || 50, offset || 0];

    try {
      const result = await db.query(query, queryParams);

      // Get count of unique patients
      const countQuery = `
        SELECT COUNT(DISTINCT "patientId")::int as total
        FROM "HealthChat"
        ${whereClause}
      `;
      const countResult = await db.query(countQuery, params);

      // Format conversations using batch lookups to avoid N+1 queries
      // 1. Batch-format the latest tickets from the main query
      const latestTickets = await formatChatRecordsBatch(result.rows);

      // 2. Fetch ALL tickets for each patient regardless of status filter.
      // This ensures the frontend has complete ticket history for dividers and
      // initial-context (purposeSynth) even when archive filter is off.
      const patientIds = result.rows.map(r => r.patientId);

      if (patientIds.length === 0) {
        await auditHealthChatRead(user.id, 'LIST_HEALTH_CHAT_CONVERSATIONS', { location: location || 'Both', statuses: statuses || [], resultCount: 0 });
        return {
          conversations: [],
          total: countResult.rows[0]?.total || 0,
        };
      }

      let allTicketsQuery = `SELECT * FROM "HealthChat"
         WHERE "patientId" = ANY($1)`;
      const allTicketsParams = [patientIds];

      if (!isAdmin) {
        allTicketsQuery += ` AND (status = 'Open' OR "medicalId" = $2)`;
        allTicketsParams.push(user.id);
      }

      allTicketsQuery += ` ORDER BY id DESC`;

      const allTicketsResult = await db.query(allTicketsQuery, allTicketsParams);
      const allTicketsFormatted = await formatChatRecordsBatch(allTicketsResult.rows);

      // Group tickets by patientId
      const ticketsByPatient = new Map();
      for (const ticket of allTicketsFormatted) {
        if (!ticketsByPatient.has(ticket.patientId)) {
          ticketsByPatient.set(ticket.patientId, []);
        }
        ticketsByPatient.get(ticket.patientId).push(ticket);
      }

      // 3. Build conversations
      const conversations = latestTickets.map((latestTicket, i) => {
        const row = result.rows[i];
        const canOpenChat = isAdmin || row.status === 'Open' || Number(row.medicalId) === Number(user.id);
        if (!canOpenChat) {
          const { id, firstName, lastName, profileType } = latestTicket.patient || {};
          const medical = latestTicket.medical;
          return {
            patientId: row.patientId,
            canOpenChat,
            patient: { id: id ?? row.patientId, firstName, lastName, profileType },
            latestTicket: {
              id: row.id,
              patientId: row.patientId,
              medicalId: row.medicalId,
              medical: medical ? { id: medical.id, firstName: medical.firstName, lastName: medical.lastName } : null,
              status: row.status,
              purpose: '',
              session_start: row.session_start,
              session_end: row.session_end,
              archived_at: row.archived_at,
            },
            tickets: [],
          };
        }

        return {
          patientId: row.patientId,
          canOpenChat,
          patient: latestTicket.patient,
          latestTicket,
          lastMessage: latestTicket.lastMessage,
          lastMessageAt: latestTicket.lastMessageAt,
          unreadCount: latestTicket.unreadCount,
          activeTicketCount: row.active_count || 0,
          totalTicketCount: row.total_count || 0,
          tickets: ticketsByPatient.get(row.patientId) || []
        };
      });

      await auditHealthChatRead(user.id, 'LIST_HEALTH_CHAT_CONVERSATIONS', { location: location || 'Both', statuses: statuses || [], resultCount: conversations.length });
      return {
        conversations,
        total: countResult.rows[0]?.total || 0
      };
    } catch (error) {
      console.error('[_getPatientConversations] SQL Error:', error);
      throwGraphQLError(res).message(`Failed to fetch conversations: ${error.message}`).status(500).throw();
    }
  },

  /**
   * Get all messages for a patient across all their tickets
   * Messages are ordered by stamp ASC with ticket dividers inserted
   */
  _getPatientMessages: async (_, { patientId, offset, limit, before }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Effective page size
    const pageSize = Math.min(100, Math.max(1, Number.isInteger(limit) ? limit : 50));

    let result;
    if (before) {
      const cursorMatch = String(before).match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{1,6}(?:Z|[+-]\d\d:\d\d))\|(\d+)$/);
      const beforeStamp = cursorMatch?.[1];
      const beforeId = cursorMatch?.[2];
      const cursorId = Number(beforeId);
      if (!cursorMatch || !Number.isSafeInteger(cursorId) || cursorId <= 0 || !Number.isFinite(Date.parse(cursorMatch[1]))) {
        throwGraphQLError(res).message("Invalid message cursor").status(400).throw();
      }
      const params = [patientId, beforeStamp, cursorId, pageSize];
      const ownershipFilter = isAdmin
        ? ''
        : ` AND (hc.status = 'Open' OR hc."medicalId" = $5)`;
      if (!isAdmin) {
        params.push(user.id);
      }

      // Cursor-based: fetch up to pageSize messages OLDER than the given timestamp.
      // Return them in ASC order so the frontend can prepend correctly.
      result = await db.query(
        `SELECT * FROM (
           SELECT
             p.*, to_char(p.stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || p.id::text AS cursor,
             hc.purpose  AS ticket_purpose,
             hc.status   AS ticket_status,
             hc.session_end AS ticket_session_end,
             hc.closed_by_type AS ticket_closed_by
           FROM "HealthChatPrompt" p
           JOIN "HealthChat" hc ON hc.id = p."consultationVirtualId"
            WHERE hc."patientId" = $1 AND (p.stamp, p.id) < ($2::timestamptz, $3::int)${ownershipFilter}
            ORDER BY p.stamp DESC, p.id DESC
            LIMIT $4
         ) sub
          ORDER BY stamp ASC, id ASC`,
        params
      );
    } else {
      const params = [patientId, pageSize];
      const ownershipFilter = isAdmin
        ? ''
        : ` AND (hc.status = 'Open' OR hc."medicalId" = $3)`;
      if (!isAdmin) {
        params.push(user.id);
      }

      // Initial load: return the LATEST pageSize messages in ASC order.
      // DESC subquery + outer ASC gives newest-N ordered oldest-first for display.
      result = await db.query(
        `SELECT * FROM (
           SELECT
             p.*, to_char(p.stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || p.id::text AS cursor,
             hc.purpose  AS ticket_purpose,
             hc.status   AS ticket_status,
             hc.session_end AS ticket_session_end,
             hc.closed_by_type AS ticket_closed_by
           FROM "HealthChatPrompt" p
           JOIN "HealthChat" hc ON hc.id = p."consultationVirtualId"
           WHERE hc."patientId" = $1${ownershipFilter}
           ORDER BY p.stamp DESC, p.id DESC
           LIMIT $2
         ) sub
         ORDER BY stamp ASC, id ASC`,
        params
      );
    }

    // Batch-fetch all sender info in one query to avoid N+1 (one query per message).
    // System messages have userId=null, getParticipantInfoBatch skips null IDs.
    const senderIds = result.rows.map(r => r.userId).filter(Boolean);
    const senderMap = await getParticipantInfoBatch(senderIds);
    await auditHealthChatRead(user.id, 'VIEW_PATIENT_HEALTH_CHAT_HISTORY', { patientId: Number(patientId), resultCount: result.rows.length }, Number(patientId));

    return result.rows.map(row => ({
      ...row,
      sender: senderMap.get(row.userId) || null,
      // Include ticket info for divider rendering
      ticketPurpose: row.ticket_purpose,
      ticketStatus: row.ticket_status,
      ticketSessionEnd: row.ticket_session_end,
      ticketClosedBy: row.ticket_closed_by
    }));
  },

  /**
   * List transfer-eligible medical staff for a specific ongoing ticket.
   * Eligibility: has health chat access for this patient's branch (or is admin).
   */
  _getTransferCandidates: async (_, { chatId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const chatResult = await db.query(
      `SELECT id, "patientId", "medicalId", status
       FROM "HealthChat"
       WHERE id = $1`,
      [chatId]
    );

    if (chatResult.rowCount === 0) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    const chat = chatResult.rows[0];
    if (chat.status !== 'Ongoing') {
      throwGraphQLError(res).message("Only ongoing tickets can be transferred").status(400).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);
    if (!isAdmin && Number(chat.medicalId) !== Number(user.id)) {
      throwGraphQLError(res).message("You are not allowed to transfer this ticket").status(403).throw();
    }

    const patientResult = await db.query(
      `SELECT up.branch, p.profile AS identity
       FROM "UsersPersonal" up
       LEFT JOIN "Patients" p ON p.id = up.id
       WHERE up.id = $1
       LIMIT 1`,
      [chat.patientId]
    );

    const patientBranch = patientResult.rows[0]?.branch || 'Both';
    const patientIdentity = patientResult.rows[0]?.identity || null;

    const staffResult = await db.query(
      `SELECT
         mp.id,
         mp.designation AS branch,
         mp.role,
         (SELECT appearance->>'availability' FROM "UsersPreferences" WHERE id = mp.id) AS availability,
         up.first_name,
         up.last_name,
         uc.email
       FROM "MedicalPersonnel" mp
       JOIN "UsersPersonal" up ON up.id = mp.id
       JOIN "UserCredentials" uc ON uc.id = mp.id
       WHERE uc.credentials_status = 'Active'
         AND mp.id <> $1
         AND (
           EXISTS (
             SELECT 1
             FROM "rolesMap" rm
             JOIN "rolesTable" rt ON rt.id = rm."rolesId"
             WHERE rm."personnelId" = mp.id
               AND rt.label = $2
           )
           OR (
             EXISTS (
               SELECT 1
               FROM "rolesMap" rm
               JOIN "rolesTable" rt ON rt.id = rm."rolesId"
               WHERE rm."personnelId" = mp.id
                 AND rt.label = $3
                   AND (
                     rm.branch = 'Both'::"UserDesignation"
                     OR $4::"UserDesignation" = 'Both'::"UserDesignation"
                     OR rm.branch = $4::"UserDesignation"
                   )
             )
               AND (
                 mp.designation = 'Both'::"UserDesignation"
                 OR $4::"UserDesignation" = 'Both'::"UserDesignation"
                 OR mp.designation = $4::"UserDesignation"
               )
           )
         )
         AND (
           $5::text <> 'Superior'
           OR EXISTS (
             SELECT 1
             FROM "rolesMap" rm
             JOIN "rolesTable" rt ON rt.id = rm."rolesId"
             WHERE rm."personnelId" = mp.id
               AND rt.label = $2
           )
           OR EXISTS (
             SELECT 1
             FROM "rolesMap" rm
             JOIN "rolesTable" rt ON rt.id = rm."rolesId"
             WHERE rm."personnelId" = mp.id
               AND rt.label = $6
           )
         )
       ORDER BY up.first_name ASC, up.last_name ASC, mp.id ASC`,
      [
        chat.medicalId,
        permissions.is_admin,
        permissions.health_chat_allow_read,
        patientBranch,
        patientIdentity,
        permissions.privileged_to_perform_on_superior,
      ]
    );

    return staffResult.rows.map((staff) => ({
      id: staff.id,
      firstName: staff.first_name || null,
      lastName: staff.last_name || null,
      email: staff.email || null,
      branch: staff.branch || null,
      role: staff.role || null,
      availability: ['Online', 'Away', 'Busy'].includes(staff.availability) ? staff.availability : null,
    }));
  }
};

const Mutation = {
  // ==================== PATIENT MUTATIONS ====================

  /**
   * Create a new ticket
   */
  _createTicket: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    await autoExpireTickets(user.id);
    const client = await db.connect();
    let created;
    try {
      await client.query('BEGIN');
      // Serialize ticket creation for this patient across all app instances.
      await client.query('SELECT pg_advisory_xact_lock(41027, $1::int)', [user.id]);
      const urgent = input.urgent === true;
      await assertRequestAllowed(user.id, urgent, res, client);
      const activeTicket = await client.query(
        `SELECT 1 FROM "HealthChat"
         WHERE "patientId" = $1 AND status IN ('Open', 'Ongoing')
         LIMIT 1`,
        [user.id]
      );
      if (activeTicket.rowCount > 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res)
          .message("You already have an active ticket. Please wait for it to be resolved.")
          .status(400)
          .throw();
      }

      const result = await client.query(
        `INSERT INTO "HealthChat" ("patientId", "purpose", "notes", "status", urgent, "urgencyRequested", "urgencyRaisedAt")
         VALUES ($1, $2, $3, 'Open', $4, $4, CASE WHEN $4 THEN clock_timestamp() END) RETURNING *`,
        [user.id, input.purpose, input.notes || null, urgent]
      );
      created = result.rows[0];
      if (!created) throw new Error('Failed to create ticket');

      await client.query(
        `INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "promptType", "userId", "userType")
         VALUES ($1, 'Consultation request submitted. Waiting for staff response.', 'system', NULL, 'Medical')`,
        [created.id]
      );
      await auditPatientChat(client, user.id, 'OPEN_HEALTHCHAT_TICKET', { chatId: created.id, urgent });
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }

    // Dispatch patient flags immediately after commit, before participant and message lookups.
    if (created.urgent) {
      await emitHealthChatStaffEventByPatient(created.patientId, 'healthchat:ticket-created', {
        chat: { id: created.id, patientId: created.patientId, urgent: true },
        urgentActionNeeded: true,
      });
    }
    const chat = await formatChatRecord(created);
    if (!created.urgent) {
      await emitHealthChatStaffEventByPatient(chat.patientId, 'healthchat:ticket-created', { chat });
    }

    return {
      success: true,
      chat,
      message: "Ticket created successfully. Please wait for staff approval."
    };
  },

  /**
   * Send a message as patient
   */
  _sendPatientMessage: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const { chatId, text, filename, promptType } = input;
    const clientRequestId = validateClientRequestId(input.clientRequestId, res);

    if (!['text', 'file'].includes(promptType)) {
      throwGraphQLError(res).message("Invalid message type.").status(400).throw();
    }

    // Validate that at least text or filename is provided
    const hasText = text && text.trim().length > 0;
    const hasFile = filename && promptType === 'file';

    if (!hasText && !hasFile) {
      throwGraphQLError(res)
        .message("Message must contain either text or a file.")
        .status(400)
        .throw();
    }

    // Verify patient owns this chat
    const owns = await verifyPatientOwnsChat(chatId, user.id);
    if (!owns) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    const priorMessage = await findMessageByClientRequest({
      chatId, userId: user.id, userType: 'Patient', clientRequestId,
    });
    if (priorMessage) {
      await cleanupRetriedStagedFile(priorMessage, user.id, filename);
      return { success: true, message: await formatMessage(priorMessage) };
    }

    // Auto-expire any expired tickets before checking status
    await autoExpireTickets(user.id);

    // Check chat status
    const { isActive, status } = await checkChatStatus(chatId);
    if (!isActive) {
      throwGraphQLError(res)
        .message(`Cannot send message. Chat is ${status || 'not active'}.`)
        .status(400)
        .throw();
    }

    let result;
    let created = true;
    if (clientRequestId) {
      const persisted = await persistMessageWithClientRequest({
        chatId, userId: user.id, userType: 'Patient', text, filename, promptType, clientRequestId, res,
      });
      result = { rows: [persisted.row], rowCount: 1 };
      created = persisted.created;
    } else {
      // Keep support for older clients that do not yet send an idempotency key.
      let finalFilename = filename;
      if (filename && promptType === 'file') {
        finalFilename = await promoteFile(user.id, filename, "eConsultation");
      }
      result = await runPatientChatWrite(user.id, 'SEND_PATIENT_CHAT_MESSAGE', { chatId },
        `WITH eligible AS (
           SELECT id FROM "HealthChat" hc
           WHERE id = $1 AND "patientId" = $5 AND status IN ('Open', 'Ongoing')
             AND (status = 'Open' OR COALESCE(
               (SELECT MAX(stamp) FROM "HealthChatPrompt" WHERE "consultationVirtualId" = hc.id),
               session_start
             ) + INTERVAL '${CHAT_EXPIRY_DAYS * 24} hours' > clock_timestamp())
           FOR UPDATE
         )
         INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "filename", "promptType", "userId", "userType", stamp)
         SELECT eligible.id, $2, $3, $4, $5, 'Patient', clock_timestamp() FROM eligible
         RETURNING *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor`,
        [chatId, text || null, finalFilename || null, promptType, user.id]
      );
    }

    if (result.rowCount === 0) {
      throwGraphQLError(res).message("The chat is no longer active or assigned to this user.").status(409).throw();
    }

    const message = await formatMessage(result.rows[0]);

    if (!created) return { success: true, message };

    // Emit to chat room for real-time delivery
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', {
      chatId,
      message,
      senderType: 'Patient'
    });

    // Also notify the assigned medical staff if they're offline
    const chatInfo = await db.query(
      `SELECT "medicalId" FROM "HealthChat" WHERE id = $1`,
      [chatId]
    );
    if (chatInfo.rows[0]?.medicalId) {
      emitToAuthorizedHealthChatUser(chatId, chatInfo.rows[0].medicalId, 'healthchat:new-message', {
        chatId,
        message,
        senderType: 'Patient'
      }).catch(err => logger.error(`[HEALTHCHAT] authorized delivery failed: ${err.message}`));
    }

    return {
      success: true,
      message
    };
  },

  /**
   * Patient closes their own ticket
   */
  _closeMyTicket: async (_, { chatId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Verify patient owns this chat
    const owns = await verifyPatientOwnsChat(chatId, user.id);
    if (!owns) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    await autoExpireTickets(user.id);
    const result = await runPatientChatWrite(user.id, 'CLOSE_HEALTHCHAT_TICKET', { chatId },
      `WITH closed AS (
         UPDATE "HealthChat"
         SET status = 'Closed', session_end = clock_timestamp(), closed_by_type = 'Patient'
         WHERE id = $1 AND "patientId" = $2 AND status IN ('Open', 'Ongoing')
         RETURNING *
       ), history AS (
         INSERT INTO "HealthChatPrompt" ("consultationVirtualId", "text", "promptType", "userId", "userType")
         SELECT id, 'Patient closed this ticket.', 'system', $2, 'Patient' FROM closed
         RETURNING "consultationVirtualId"
       )
       SELECT closed.* FROM closed JOIN history ON history."consultationVirtualId" = closed.id`,
      [chatId, user.id]
    );

    if (result.rowCount === 0) {
      throwGraphQLError(res).message("Cannot close this ticket. It may already be closed or expired.").status(400).throw();
    }

    const chat = await formatChatRecord(result.rows[0]);

    // Emit to chat room about ticket closure
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:ticket-closed', {
      chatId,
      closedBy: 'Patient',
      chat
    });

    // Also notify health-chat permitted staff so their conversation list updates
    // (staff may not be in the chat room if viewing a different patient)
    await emitHealthChatStaffEventByPatient(chat.patientId, 'healthchat:ticket-closed', {
      chatId,
      closedBy: 'Patient',
      chat
    });

    return {
      success: true,
      chat,
      message: "Ticket closed successfully."
    };
  },

  // ==================== MEDICAL MUTATIONS ====================

  /**
   * Approve a ticket and start chat session
   */
  _approveTicket: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const { chatId, notes } = input;

    // Check if ticket is still pending
    const checkResult = await db.query(
      `SELECT status, "patientId" FROM "HealthChat" WHERE id = $1`,
      [chatId]
    );

    if (checkResult.rowCount === 0) {
      throwGraphQLError(res).message(`Ticket with ID ${chatId} not found`).status(404).throw();
    }

    const currentStatus = checkResult.rows[0].status;
    if (currentStatus !== 'Open') {
      throwGraphQLError(res)
        .message(`Ticket cannot be approved. Current status: ${currentStatus}. Only tickets with status 'Open' can be approved.`)
        .status(400)
        .throw();
    }

    await autoExpireTickets(checkResult.rows[0].patientId);
    const client = await db.connect();
    let result;
    try {
      await client.query('BEGIN');

      result = await client.query(
        `UPDATE "HealthChat"
         SET status = 'Ongoing',
             "medicalId" = $1,
             session_start = NOW(),
             notes = COALESCE($2, notes)
         WHERE id = $3 AND status = 'Open'
         RETURNING *`,
        [user.id, notes, chatId]
      );

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res)
          .message("Ticket is no longer pending. Another staff may have already handled it.")
          .status(409)
          .throw();
      }

      // Add system message inside transaction
      await client.query(
        `INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "promptType", "userId", "userType")
         VALUES ($1, 'Staff has approved this consultation. Chat session started. Session will expire after ${CHAT_EXPIRY_DAYS} days of inactivity.', 'system', $2, 'Medical')`,
        [chatId, user.id]
      );

      // Audit log (targetId = patientId)
      const patientId = result.rows[0].patientId || null;
      await db.setSystemAuditLog({
        client,
        eventType: "HEALTHCHAT_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "APPROVE_TICKET",
        details: JSON.stringify({ chatId, patientId: patientId || null, approvedBy: user.id }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release();
      throw err;
    }

    client.release();

    const chat = await formatChatRecord(result.rows[0]);

    // Notify patient about ticket approval
    if (chat.patientId) {
      notifyUser(chat.patientId, 'healthchat:ticket-approved', { chat })
        .catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    // Notify health-chat permitted staff about ticket status change (so other staff can update their UI)
    await emitHealthChatStaffEventByPatient(chat.patientId, 'healthchat:ticket-status-changed', {
      chatId: chat.id,
      patientId: chat.patientId,
      status: 'Ongoing',
      approvedBy: user.id,
      medicalId: chat.medicalId,
    });

    return {
      success: true,
      chat,
      message: "Ticket approved. Chat session started."
    };
  },

  /**
   * Reject a ticket
   */
  _rejectTicket: async (_, { chatId, reason }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Check if ticket is still pending
    const checkResult = await db.query(
      `SELECT status, "patientId" FROM "HealthChat" WHERE id = $1`,
      [chatId]
    );

    if (checkResult.rowCount === 0) {
      throwGraphQLError(res).message("Ticket not found").status(404).throw();
    }

    if (checkResult.rows[0].status !== 'Open') {
      throwGraphQLError(res)
        .message("Ticket is not in pending state")
        .status(400)
        .throw();
    }

    await autoExpireTickets(checkResult.rows[0].patientId);
    const client = await db.connect();
    let result;
    try {
      await client.query('BEGIN');

      result = await client.query(
        `UPDATE "HealthChat"
         SET status = 'Closed',
             "medicalId" = $1,
             notes = $2,
             session_end = NOW(),
             closed_by_type = 'Staff'
         WHERE id = $3 AND status = 'Open'
         RETURNING *`,
        [user.id, reason || 'Ticket rejected by staff.', chatId]
      );

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res)
          .message("Ticket is no longer pending. Another staff may have already handled it.")
          .status(409)
          .throw();
      }

      // Add system message
      await client.query(
        `INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "promptType", "userId", "userType")
         VALUES ($1, $2, 'system', $3, 'Medical')`,
        [chatId, `Ticket rejected. Reason: ${reason || 'Not specified'}`, user.id]
      );

      const patientId = result.rows[0].patientId || null;
      await db.setSystemAuditLog({
        client,
        eventType: "HEALTHCHAT_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "REJECT_TICKET",
        details: JSON.stringify({ chatId, patientId: patientId || null, reason: reason || null }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release();
      throw err;
    }

    client.release();

    const chat = await formatChatRecord(result.rows[0]);

    // Notify patient about ticket rejection
    if (chat.patientId) {
      notifyUser(chat.patientId, 'healthchat:ticket-rejected', {
        chat,
        reason: reason || 'Not specified'
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    // Notify health-chat permitted staff about ticket status change (so other staff can update their UI)
    await emitHealthChatStaffEventByPatient(chat.patientId, 'healthchat:ticket-status-changed', {
      chatId: chat.id,
      patientId: chat.patientId,
      status: 'Closed',
      rejectedBy: user.id,
      reason: reason || 'Not specified',
      medicalId: chat.medicalId,
    });

    return {
      success: true,
      chat,
      message: "Ticket rejected."
    };
  },

  /**
   * Send a message as medical staff
   */
  _sendMedicalMessage: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    const { chatId, text, filename, promptType } = input;
    const clientRequestId = validateClientRequestId(input.clientRequestId, res);

    if (!['text', 'file'].includes(promptType)) {
      throwGraphQLError(res).message("Invalid message type.").status(400).throw();
    }

    // Validate that at least text or filename is provided
    const hasText = text && text.trim().length > 0;
    const hasFile = filename && promptType === 'file';

    if (!hasText && !hasFile) {
      throwGraphQLError(res)
        .message("Message must contain either text or a file.")
        .status(400)
        .throw();
    }

    // Verify the chat exists and enforce one-staff ownership policy.
    const chatResult = await db.query(
      `SELECT "medicalId", "patientId", status FROM "HealthChat" WHERE id = $1`,
      [chatId]
    );

    if (chatResult.rowCount === 0) {
      throwGraphQLError(res).message("Chat not found").status(404).throw();
    }

    const chat = chatResult.rows[0];
    if (!isAdmin && Number(chat.medicalId) !== Number(user.id)) {
      throwGraphQLError(res).message("Only the assigned staff can send messages to this ticket.").status(403).throw();
    }

    const priorMessage = await findMessageByClientRequest({
      chatId, userId: user.id, userType: 'Medical', clientRequestId,
    });
    if (priorMessage) {
      await cleanupRetriedStagedFile(priorMessage, user.id, filename);
      return { success: true, message: await formatMessage(priorMessage) };
    }

    // Auto-expire any expired tickets before checking status
    await autoExpireTickets(chat.patientId);

    // Check chat status
    const { isActive, status } = await checkChatStatus(chatId);
    if (!isActive) {
      throwGraphQLError(res)
        .message(`Cannot send message. Chat is ${status || 'not active'}.`)
        .status(400)
        .throw();
    }

    if (chat.status !== 'Ongoing') {
      throwGraphQLError(res).message("Only ongoing tickets can receive staff messages.").status(400).throw();
    }

    let result;
    let created = true;
    if (clientRequestId) {
      const persisted = await persistMessageWithClientRequest({
        chatId, userId: user.id, userType: 'Medical', text, filename, promptType, clientRequestId, res, isAdmin,
      });
      result = { rows: [persisted.row], rowCount: 1 };
      created = persisted.created;
    } else {
      // Keep support for older clients that do not yet send an idempotency key.
      let finalFilename = filename;
      if (filename && promptType === 'file') {
        finalFilename = await promoteFile(user.id, filename, "eConsultation");
      }
      result = await db.query(
        `WITH eligible AS (
           SELECT id FROM "HealthChat" hc
           WHERE id = $1 AND status = 'Ongoing'
             AND ($6::boolean OR "medicalId" = $5)
             AND COALESCE(
               (SELECT MAX(stamp) FROM "HealthChatPrompt" WHERE "consultationVirtualId" = hc.id),
               session_start
             ) + INTERVAL '${CHAT_EXPIRY_DAYS * 24} hours' > clock_timestamp()
           FOR UPDATE
         )
         INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "filename", "promptType", "userId", "userType", stamp)
         SELECT eligible.id, $2, $3, $4, $5, 'Medical', clock_timestamp() FROM eligible
         RETURNING *, to_char(stamp::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id::text AS cursor`,
        [chatId, text || null, finalFilename || null, promptType, user.id, isAdmin]
      );
    }

    if (result.rowCount === 0) {
      throwGraphQLError(res).message("The chat is no longer active or assigned to this user.").status(409).throw();
    }

    const message = await formatMessage(result.rows[0]);

    if (!created) return { success: true, message };

    await db.setSystemAuditLog({
      eventType: 'HEALTHCHAT_ACTIVITY', actorId: user.id, actorType: 'Staff', targetId: Number(chat.patientId),
      action: 'SEND_MEDICAL_CHAT_MESSAGE', details: JSON.stringify({ chatId: Number(chatId), promptType, hasAttachment: Boolean(filename) }), changedBy: 'Medical',
    });

    // Emit to chat room for real-time delivery
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', {
      chatId,
      message,
      senderType: 'Medical'
    });

    // Also notify the patient if they're offline
    const patientId = chat.patientId;
    if (patientId) {
      notifyUser(String(patientId), 'healthchat:new-message', {
        chatId,
        message,
        senderType: 'Medical'
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    return {
      success: true,
      message
    };
  },

  /**
   * Medical staff closes a ticket
   */
  _closeTicket: async (_, { input }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    const { chatId, notes } = input;

    let closeQuery =
      `UPDATE "HealthChat"
       SET status = 'Closed',
           session_end = NOW(),
           notes = COALESCE($1, notes),
           closed_by_type = 'Staff'
       WHERE id = $2 AND status IN ('Open', 'Ongoing')`;

    const closeParams = [notes, chatId];

    // One-staff policy: only assigned staff can close their own ongoing ticket.
    if (!isAdmin) {
      closeQuery += ` AND "medicalId" = $3`;
      closeParams.push(user.id);
    }

    closeQuery += ` RETURNING *`;

    const client = await db.connect();
    let result;
    try {
      await client.query('BEGIN');

      result = await client.query(closeQuery, closeParams);

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Ticket not found, already closed/expired, or not assigned to you").status(400).throw();
      }

      // Add system message
      await client.query(
        `INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "promptType", "userId", "userType")
         VALUES ($1, 'Staff closed this ticket.', 'system', $2, 'Medical')`,
        [chatId, user.id]
      );

      const patientId = result.rows[0].patientId || null;
      await db.setSystemAuditLog({
        client,
        eventType: "HEALTHCHAT_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "CLOSE_TICKET",
        details: JSON.stringify({ chatId, patientId: patientId || null, closedBy: user.id }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release();
      throw err;
    }

    client.release();

    const chat = await formatChatRecord(result.rows[0]);

    // Emit to chat room about ticket closure
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:ticket-closed', {
      chatId,
      closedBy: 'Medical',
      chat
    });

    // Also notify patient if they're offline
    if (chat.patientId) {
      notifyUser(chat.patientId, 'healthchat:ticket-closed', {
        chatId,
        closedBy: 'Medical',
        chat
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    // Update pending/active lists in real-time for eligible staff.
    await emitHealthChatStaffEventByPatient(chat.patientId, 'healthchat:ticket-status-changed', {
      chatId: chat.id,
      patientId: chat.patientId,
      status: 'Closed',
      closedBy: user.id,
      medicalId: chat.medicalId,
    });

    return {
      success: true,
      chat,
      message: "Ticket closed successfully."
    };
  },

  _transferTicket: async (_, { chatId, toMedicalId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isAdmin = await isMedicalAdmin(user.id);

    // Verify the chat exists and is ongoing
    const chatResult = await db.query(
      `SELECT * FROM "HealthChat" WHERE id = $1 AND status = 'Ongoing'`,
      [chatId]
    );

    if (chatResult.rowCount === 0) {
      throwGraphQLError(res).message("Active chat session not found").status(404).throw();
    }

    const chat = chatResult.rows[0];
    const fromMedicalId = chat.medicalId;

    if (!isAdmin && Number(chat.medicalId) !== Number(user.id)) {
      throwGraphQLError(res).message(`You are not the assigned medical staff for this ticket`).status(403).throw();
    }

    if (Number(toMedicalId) === Number(fromMedicalId)) {
      throwGraphQLError(res).message("Ticket is already assigned to this staff member").status(400).throw();
    }

    const [targetStaffResult, patientBranch, isTargetPermitted] = await Promise.all([
      db.query(
        `SELECT mp.designation, uc.credentials_status
         FROM "MedicalPersonnel" mp
         JOIN "UserCredentials" uc ON uc.id = mp.id
         WHERE mp.id = $1
         LIMIT 1`,
        [toMedicalId]
      ),
      getPatientBranch(chat.patientId),
      isMedicalPermittedPatientBased(
        toMedicalId,
        permissions.health_chat_allow_read,
        chat.patientId
      ),
    ]);

    if (targetStaffResult.rowCount === 0 || targetStaffResult.rows[0]?.credentials_status !== 'Active') {
      throwGraphQLError(res).message("Target staff account is not active").status(400).throw();
    }

    if (!isTargetPermitted) {
      throwGraphQLError(res)
        .message("Target staff lacks health chat permission for this patient branch")
        .status(403)
        .throw();
    }

    const targetDesignation = targetStaffResult.rows[0]?.designation || 'Both';
    if (!branchAllowsPatient(targetDesignation, patientBranch)) {
      throwGraphQLError(res)
        .message("Target staff designation does not match the patient's branch scope")
        .status(403)
        .throw();
    }

    // Update the medicalId to the new medical staff
    const client = await db.connect();
    let result;
    let handoffMessage;
    try {
      await client.query('BEGIN');

      result = await client.query(
        `UPDATE "HealthChat"
         SET "medicalId" = $1
         WHERE id = $2 AND status = 'Ongoing' AND "medicalId" IS NOT DISTINCT FROM $3
         RETURNING *`,
        [toMedicalId, chatId, fromMedicalId]
      );

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Failed to transfer ticket").status(500).throw();
      }

      handoffMessage = await recordHandoff(client, chatId, user.id, fromMedicalId, toMedicalId, 'transfer');
      const patientId = result.rows[0].patientId || null;
      await db.setSystemAuditLog({
        client,
        eventType: "HEALTHCHAT_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "TRANSFER_TICKET",
        details: JSON.stringify({ chatId, fromMedicalId, toMedicalId, patientId: patientId || null }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release();
      throw err;
    }

    client.release();

    const updatedChat = await formatChatRecord(result.rows[0]);

    if (fromMedicalId && Number(fromMedicalId) !== Number(toMedicalId)) {
      await removeUserFromRoom(`healthchat:${chatId}`, fromMedicalId);
    }

    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', { chatId, message: await formatMessage(handoffMessage), senderType: 'Medical' });
    // Notify the entire chat room about the transfer
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:ticket-transferred', {
      chatId,
      patientId: updatedChat.patientId,
      fromMedicalId,
      toMedicalId,
      chat: updatedChat
    });

    // Staff list update: remove from previous assignee, add to new assignee.
    await emitHealthChatStaffEventByPatient(updatedChat.patientId, 'healthchat:ticket-status-changed', {
      chatId: updatedChat.id,
      patientId: updatedChat.patientId,
      status: 'Ongoing',
      medicalId: toMedicalId,
      transferredBy: user.id,
    });

    // Directly notify the previous assignee so they can immediately drop the thread.
    if (fromMedicalId && Number(fromMedicalId) !== Number(toMedicalId)) {
      emitToUser(String(fromMedicalId), 'healthchat:ticket-transferred', { assignmentChanged: true });
    }

    // Also notify the patient if they're offline
    if (updatedChat.patientId) {
      notifyUser(String(updatedChat.patientId), 'healthchat:ticket-transferred', {
        chatId,
        patientId: updatedChat.patientId,
        fromMedicalId,
        toMedicalId,
        chat: updatedChat
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    return {
      success: true,
      chat: updatedChat,
      message: "Ticket transferred successfully."
    };
  },

  _takeoverOngoingTicket: async (_, { chatId }, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }
    
    // Verify the chat exists and is ongoing
    const chatResult = await db.query(
      `SELECT * FROM "HealthChat" WHERE id = $1 AND status = 'Ongoing'`,
      [chatId]
    );

    if (chatResult.rowCount === 0) {
      throwGraphQLError(res).message("Active chat session not found").status(404).throw();
    }

    const chat = chatResult.rows[0];
    const previousMedicalId = chat.medicalId;

    // Update the medicalId to the current user
    const client = await db.connect();
    let result;
    let handoffMessage;
    try {
      await client.query('BEGIN');

      result = await client.query(
        `UPDATE "HealthChat"
         SET "medicalId" = $1
         WHERE id = $2 AND status = 'Ongoing' AND "medicalId" IS NOT DISTINCT FROM $3
         RETURNING *`,
        [user.id, chatId, previousMedicalId]
      );

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        throwGraphQLError(res).message("Failed to take over ticket").status(500).throw();
      }

      handoffMessage = await recordHandoff(client, chatId, user.id, previousMedicalId, user.id, 'takeover');
      const patientId = result.rows[0].patientId || null;
      await db.setSystemAuditLog({
        client,
        eventType: "HEALTHCHAT_MANAGEMENT",
        actorId: user.id,
        actorType: "Staff",
        targetId: patientId != null && Number.isInteger(Number(patientId)) ? Number(patientId) : null,
        action: "TAKEOVER_TICKET",
        details: JSON.stringify({ chatId, fromMedicalId: previousMedicalId, toMedicalId: user.id, patientId: patientId || null }),
        changedBy: "Medical",
      });

      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release();
      throw err;
    }

    client.release();

    const updatedChat = await formatChatRecord(result.rows[0]);

    if (previousMedicalId && Number(previousMedicalId) !== Number(user.id)) {
      await removeUserFromRoom(`healthchat:${chatId}`, previousMedicalId);
    }

    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:new-message', { chatId, message: await formatMessage(handoffMessage), senderType: 'Medical' });
    // Notify the entire chat room about the takeover
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:ticket-taken-over', {
      chatId,
      patientId: updatedChat.patientId,
      fromMedicalId: previousMedicalId,
      toMedicalId: user.id,
      chat: updatedChat
    });

    // Update conversation visibility for all eligible staff in real-time.
    await emitHealthChatStaffEventByPatient(updatedChat.patientId, 'healthchat:ticket-status-changed', {
      chatId: updatedChat.id,
      patientId: updatedChat.patientId,
      status: 'Ongoing',
      medicalId: user.id,
      takenOverBy: user.id,
    });

    // Notify previous assignee so their active thread disappears immediately.
    if (previousMedicalId && Number(previousMedicalId) !== Number(user.id)) {
      emitToUser(String(previousMedicalId), 'healthchat:ticket-taken-over', { assignmentChanged: true });
    }

    // Also notify the patient if they're offline
    if (updatedChat.patientId) {
      notifyUser(String(updatedChat.patientId), 'healthchat:ticket-taken-over', {
        chatId,
        patientId: updatedChat.patientId,
        fromMedicalId: previousMedicalId,
        toMedicalId: user.id,
        chat: updatedChat
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    return {
      success: true,
      chat: updatedChat,
      message: "You have taken over this ticket."
    };
  },

  /**
   * Reset the inactivity timer for an ongoing session in its last 48 hours.
   */
  _extendSession: async (_, { chatId }, { user, res, extenderUserType }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    const isPatient = extenderUserType === 'Patient';
    const client = await db.connect();
    let updatedChat;
    try {
      await client.query('BEGIN');
      const { rows: [chat] } = await client.query(
        `SELECT * FROM "HealthChat" WHERE id = $1 FOR UPDATE`,
        [chatId]
      );
      if (!chat) {
        throwGraphQLError(res).message("Chat session not found").status(404).throw();
      }
      const participantId = isPatient ? chat.patientId : chat.medicalId;
      if (participantId == null || Number(participantId) !== Number(user.id)) {
        throwGraphQLError(res).message("Not authorized to extend this session").status(403).throw();
      }

      let rejection;
      if (chat.status === 'Expired') {
        rejection = "This session has expired. The patient can start a new consultation request.";
      } else if (chat.status !== 'Ongoing') {
        rejection = "Only ongoing sessions can be extended.";
      } else {
        // Read the latest activity after acquiring the same lock used by expiry and message sends.
        const { rows: [{ remaining_ms }] } = await client.query(
          `SELECT EXTRACT(EPOCH FROM (
             COALESCE(MAX(stamp), $2::timestamptz) + INTERVAL '${CHAT_EXPIRY_DAYS * 24} hours'
             - clock_timestamp()
           )) * 1000 AS remaining_ms
           FROM "HealthChatPrompt" WHERE "consultationVirtualId" = $1`,
          [chatId, chat.session_start]
        );
        if (remaining_ms == null || Number(remaining_ms) <= 0) {
          rejection = "This session has expired. The patient can start a new consultation request.";
        } else if (Number(remaining_ms) > 48 * 3_600_000) {
          rejection = "You can extend this session within 48 hours of expiry.";
        }
      }

      if (rejection) {
        await client.query('ROLLBACK');
        return { success: false, chat: null, message: rejection };
      }

      await client.query(
        `INSERT INTO "HealthChatPrompt"
         ("consultationVirtualId", "text", "promptType", "userId", "userType", stamp)
         VALUES ($1, 'Chat session extended. Inactivity timer has been reset.', 'system', $2, $3, clock_timestamp())`,
        [chatId, user.id, extenderUserType]
      );
      await db.setSystemAuditLog({
        client, eventType: 'HEALTHCHAT_ACTIVITY', actorId: user.id, actorType: isPatient ? 'Patient' : 'Staff',
        targetId: Number(chat.patientId), action: 'EXTEND_HEALTHCHAT_SESSION',
        details: JSON.stringify({ chatId: Number(chatId), actorType: extenderUserType }), changedBy: extenderUserType,
      });
      updatedChat = await formatChatRecord(chat, client);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }

    // Notify the entire chat room (real-time update for both sides)
    emitToAuthorizedHealthChatRoom(chatId, 'healthchat:session-extended', {
      chatId,
      expiresAt: updatedChat.expiresAt,
      extendedBy: isPatient ? 'Patient' : 'Medical',
      chat: updatedChat
    });

    // Also push to offline party
    if (isPatient && updatedChat.medicalId) {
      emitToAuthorizedHealthChatUser(chatId, updatedChat.medicalId, 'healthchat:session-extended', {
        chatId,
        expiresAt: updatedChat.expiresAt,
        extendedBy: 'Patient',
        chat: updatedChat
      }).catch(err => logger.error(`[HEALTHCHAT] authorized delivery failed: ${err.message}`));
    } else if (!isPatient && updatedChat.patientId) {
      notifyUser(String(updatedChat.patientId), 'healthchat:session-extended', {
        chatId,
        expiresAt: updatedChat.expiresAt,
        extendedBy: 'Medical',
        chat: updatedChat
      }).catch(err => logger.error(`[HEALTHCHAT] notifyUser failed: ${err.message}`));
    }

    return {
      success: true,
      chat: updatedChat,
      message: "Session extended. Inactivity timer has been reset."
    };
  },

  /**
   * Expire old tickets (self-sufficient, no background process required)
   * Can be called by admin or automated job
   */
  _expireOldTickets: async (_, __, { user, res }) => {
    if (!user) {
      throwGraphQLError(res).message("Unauthorized").status(401).throw();
    }

    // Use the self-sufficient autoExpireTickets helper
    const count = await autoExpireTickets();

    return count;
  }
};

module.exports = { Query, Mutation };
