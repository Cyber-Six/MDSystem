const logger = require('../../utils/logger');
const { isConnectedAnywhere } = require('./socket-store');
const { pushPending, getPushToken } = require('./notification-store');
const { enqueueNotificationEmail } = require('../../services/email/emailservice');
const { sendExpoPushNotification, eventToPushContent } = require('./push-notification');
const { resolveChannelsForEvent } = require('./notification-preferences');
const query = require('../query');
const {
  getInventoryViewersForLocations,
  isMedicalAdmin,
  isMedicalPermittedPatientBased,
  permissions,
} = require('../../services/authorization/permit');
const {
  verifyPatientOwnsChat,
  verifyMedicalAssignedToChat,
  getPatientIdFromChatId,
} = require('../../routes/health-chat/resolvers/wrapper/helper');

const BROADCAST_NOTIFICATION_EVENTS = new Set(['admin:notification', 'staff:notification']);

// Lazy-loaded to avoid circular dependency with socket-server.js
let _getIO;
function getIO() {
  if (!_getIO) {
    _getIO = require('./socket-server').getIO;
  }
  return _getIO();
}

function formatEventNameAsTitle(eventName) {
  const source = String(eventName || 'notification');
  const normalized = source
    .replace(/[:._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return 'Notification';

  return normalized.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function tryParseBroadcastMessage(rawMessage) {
  if (typeof rawMessage !== 'string') return null;

  const trimmed = rawMessage.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed);
    const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
    const body = typeof parsed.body === 'string' ? parsed.body.trim() : '';

    if (!title && !body) {
      return null;
    }

    return { title, body };
  } catch {
    return null;
  }
}

function sanitizeEmailSubject(value) {
  return String(value)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveEmailContent(eventName, data, emailNotif, userId) {
  const fallbackTitle =
    typeof emailNotif?.title === 'string' && emailNotif.title.trim()
      ? emailNotif.title.trim()
      : formatEventNameAsTitle(eventName);

  const fallbackMessage =
    typeof emailNotif?.message === 'string' && emailNotif.message.trim()
      ? emailNotif.message.trim()
      : (typeof data?.message === 'string' && data.message.trim()
        ? data.message.trim()
        : `You have a new notification: ${eventName}`);

  let resolvedTitle = fallbackTitle;
  let resolvedMessage = fallbackMessage;

  if (!emailNotif?.title && !emailNotif?.message && BROADCAST_NOTIFICATION_EVENTS.has(eventName)) {
    const structured = tryParseBroadcastMessage(data?.message);
    if (structured) {
      resolvedTitle = structured.title || fallbackTitle;
      resolvedMessage = structured.body || fallbackMessage;
      logger.debug(`[NOTIF] Parsed structured broadcast email content for user:${userId} event:${eventName}`);
    } else if (typeof data?.message === 'string') {
      const trimmed = data.message.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        logger.warn(`[NOTIF] Invalid structured broadcast payload for user:${userId} event:${eventName}; using fallback text`);
      }
    }
  }

  return {
    title: sanitizeEmailSubject(resolvedTitle),
    message: resolvedMessage,
    notes: emailNotif?.notes ?? null,
    ctaText: emailNotif?.ctaText ?? null,
    ctaLink: emailNotif?.ctaLink ?? null,
  };
}

/**
 * Emit an event to a specific user (all their connected sockets).
 *
 * @param {string} userId
 * @param {string} eventName
 * @param {*} data
 * @returns {boolean} true if emitted, false if socket not initialized
 */
function emitToUser(userId, eventName, data) {
  const io = getIO();
  if (!io) {
    logger.warn(`[SOCKET_EMIT] Not initialized, dropping: ${eventName} -> user:${userId}`);
    return false;
  }
  if (eventName === 'accountUpdated') {
    const obsoleteRooms = ['Arlegui', 'Casal', 'QuezonCity'].flatMap(location =>
      ['appointments', 'records', 'inventory'].map(module => `branch:${location}:${module}`)
    );
    for (const branch of ['Manila', 'QuezonCity', 'Both']) {
      obsoleteRooms.push(`role:${branch}::staff`, `notif:healthchat:${branch}`);
    }
    io.in(`user:${userId}`).socketsLeave(obsoleteRooms);
  }
  io.to(`user:${userId}`).emit(eventName, data);
  logger.debug(`[SOCKET_EMIT] ${eventName} -> user:${userId}`);
  return true;
}

/**
 * Emit an event to multiple users.
 *
 * @param {string[]} userIds
 * @param {string} eventName
 * @param {*} data
 * @returns {boolean}
 */
function emitToUsers(userIds, eventName, data) {
  const io = getIO();
  if (!io) {
    logger.warn(`[SOCKET_EMIT] Not initialized, dropping: ${eventName} -> ${userIds.length} users`);
    return false;
  }
  for (const userId of userIds) emitToUser(userId, eventName, data);
  logger.debug(`[SOCKET_EMIT] ${eventName} -> ${userIds.length} users`);
  return true;
}

async function emitInventoryStockChanged(locations) {
  const io = getIO();
  if (!io || !locations.length) return false;
  // Recheck current grants even for sockets connected before a staff reassignment.
  const viewers = await getInventoryViewersForLocations(locations);
  if (!viewers.length) return false;
  io.to(viewers.map(id => `user:${id}`)).emit('inventory:stock-changed', {});
  return true;
}

/**
 * Broadcast an event to all connected clients.
 *
 * @param {string} eventName
 * @param {*} data
 * @returns {boolean}
 */
function emitToAll(eventName, data) {
  const io = getIO();
  if (!io) {
    logger.warn(`[SOCKET_EMIT] Not initialized, dropping broadcast: ${eventName}`);
    return false;
  }
  io.emit(eventName, data);
  logger.debug(`[SOCKET_EMIT] ${eventName} -> broadcast`);
  return true;
}

/**
 * Emit an event to a specific Socket.IO room.
 *
 * @param {string} room - Room name
 * @param {string} eventName
 * @param {*} data
 * @returns {boolean}
 */
function emitToRoom(room, eventName, data) {
  const io = getIO();
  if (!io) {
    logger.warn(`[SOCKET_EMIT] Not initialized, dropping: ${eventName} -> room:${room}`);
    return false;
  }
  io.to(room).emit(eventName, data);
  logger.debug(`[SOCKET_EMIT] ${eventName} -> room:${room}`);
  return true;
}

async function removeUserFromRoom(room, userId) {
  const io = getIO();
  if (!io) return 0;
  try {
    const sockets = await io.in(room).fetchSockets();
    let removed = 0;
    for (const socket of sockets) {
      if (String(socket.userId ?? socket.data?.userId) === String(userId)) {
        await socket.leave(room);
        removed += 1;
      }
    }
    return removed;
  } catch (error) {
    logger.error(`[SOCKET_EMIT] Failed to remove user:${userId} from room:${room}: ${error.message}`);
    return 0;
  }
}

async function canReceiveHealthChat(socket, chatId) {
  const userId = Number(socket.userId ?? socket.data?.userId);
  if (!Number.isSafeInteger(userId) || userId <= 0) return false;
  if (socket.userRole === 'patient' || socket.data?.userRole === 'patient') {
    return verifyPatientOwnsChat(chatId, userId);
  }
  if (socket.userRole !== 'medical' && socket.data?.userRole !== 'medical') return false;
  const patientId = await getPatientIdFromChatId(chatId);
  if (!patientId) return false;
  if (await isMedicalAdmin(userId)) return true;
  if (!await isMedicalPermittedPatientBased(userId, permissions.health_chat_allow_read, patientId)) return false;
  return verifyMedicalAssignedToChat(chatId, userId);
}

/**
 * Deliver sensitive Health Chat payloads only after checking each connected
 * socket against current patient ownership, staff permission, and assignment.
 * Room eviction is best-effort, so a room's membership is never authorization.
 */
async function emitToAuthorizedHealthChatRoom(chatId, eventName, data, { excludeSocketId } = {}) {
  const io = getIO();
  if (!io) return false;
  const room = `healthchat:${chatId}`;
  let sockets;
  try {
    sockets = await io.in(room).fetchSockets();
  } catch (error) {
    logger.error(`[HEALTHCHAT_SOCKET] Could not verify room recipients for chat:${chatId}; event dropped: ${error.message}`);
    return false;
  }
  const authorizationCache = new Map();
  await Promise.all(sockets.map(async (socket) => {
    if (excludeSocketId && socket.id === excludeSocketId) return;
    try {
      const userId = socket.userId ?? socket.data?.userId;
      const role = socket.userRole ?? socket.data?.userRole;
      const principalKey = `${role}:${userId}`;
      if (!authorizationCache.has(principalKey)) {
        authorizationCache.set(principalKey, canReceiveHealthChat(socket, chatId));
      }
      if (await authorizationCache.get(principalKey)) socket.emit(eventName, data);
      else await socket.leave(room);
    } catch (error) {
      // Fail closed for this recipient if authorization lookup fails.
      logger.warn(`[HEALTHCHAT_SOCKET] Authorization unavailable for recipient in chat:${chatId}; delivery denied: ${error.message}`);
    }
  }));
  return true;
}

async function emitToAuthorizedHealthChatStaffByPatient(patientId, eventName, data, { localOnly = false } = {}) {
  const io = getIO();
  if (!io) return false;
  let sockets;
  try {
    let branches = ['Manila', 'QuezonCity', 'Both'];
    if (eventName === 'healthchat:priority-changed' || data?.urgentActionNeeded) {
      const { rows: [patient] } = await query.query('SELECT branch FROM "UsersPersonal" WHERE id = $1', [patientId]);
      if (!branches.includes(patient?.branch)) return false;
      if (patient.branch !== 'Both') branches = [patient.branch, 'Both'];
    }
    const audience = localOnly ? io.local : io;
    sockets = await audience.in(branches.map(branch => `notif:healthchat:${branch}`)).fetchSockets();
  } catch (error) {
    logger.error(`[HEALTHCHAT_SOCKET] Could not verify staff recipients for patient:${patientId}; event dropped: ${error.message}`);
    return false;
  }
  const authorizationCache = new Map();
  await Promise.all(sockets.map(async (socket) => {
    if (socket.userRole !== 'medical' && socket.data?.userRole !== 'medical') return;
    const userId = Number(socket.userId ?? socket.data?.userId);
    if (!Number.isSafeInteger(userId) || userId <= 0) return;
    try {
      if (!authorizationCache.has(userId)) {
        authorizationCache.set(userId, (async () => await isMedicalAdmin(userId) || await isMedicalPermittedPatientBased(
          userId, permissions.health_chat_allow_read, patientId
        ))());
      }
      if (await authorizationCache.get(userId)) socket.emit(eventName, data);
    } catch (error) {
      logger.warn(`[HEALTHCHAT_SOCKET] Staff authorization unavailable for patient:${patientId}; delivery denied: ${error.message}`);
    }
  }));
  return true;
}

async function emitToAuthorizedHealthChatUser(chatId, userId, eventName, data) {
  const io = getIO();
  if (!io) return false;
  let sockets;
  try {
    sockets = await io.in(`user:${userId}`).fetchSockets();
  } catch (error) {
    logger.error(`[HEALTHCHAT_SOCKET] Could not verify user recipient for chat:${chatId}; event dropped: ${error.message}`);
    return false;
  }
  await Promise.all(sockets.map(async (socket) => {
    try {
      if (Number(socket.userId ?? socket.data?.userId) === Number(userId) && await canReceiveHealthChat(socket, chatId)) {
        socket.emit(eventName, data);
      }
    } catch (error) {
      logger.warn(`[HEALTHCHAT_SOCKET] User authorization unavailable for chat:${chatId}; delivery denied: ${error.message}`);
    }
  }));
  return true;
}

/**
 * Emit an event to all users with a specific role.
 * Uses the role-based room that socket-server.js auto-joins on connection.
 *
 * @param {string} role - 'patient' or 'medical'
 * @param {string} eventName
 * @param {*} data
 * @returns {boolean}
 */
function emitToRole(role, eventName, data) {
  return emitToRoom(`role:${role}`, eventName, data);
}

/**
 * Deliver an event to a user if they are currently connected (on any cluster node).
 * If they are offline, the notification is persisted in Redis and will be delivered
 * automatically the next time they connect.
 *
 * Respects the user's notification channel preferences:
 *   - web: true/false — controls socket delivery + offline queue
 *   - email: true/false — always send email regardless of online status
 *   - emailFallback: true/false — send email only when user is offline
 *
 * Optionally, pass `emailNotif` to provide email content.  If `emailNotif` is not
 * supplied, the system will attempt to build one automatically when email delivery
 * is needed, using the user's registered email address.
 *
 * This is the preferred API for any notification that must not be lost.
 *
 * @param {string} userId
 * @param {string} eventName
 * @param {*}      data
 * @param {{ email: string, title: string, message: string, notes?: string, ctaText?: string, ctaLink?: string } | null} [emailNotif]
 * @param {{ forceEmail?: boolean, skipEmail?: boolean }} [options]
 * @returns {Promise<string|{status: string, deliveryMethods: string[]}>}
 */
async function notifyUser(userId, eventName, data, emailNotif = null, options = {}) {
  const forceEmail = options?.forceEmail === true;
  const skipEmail = options?.skipEmail === true;
  const deliveryMethods = [];
  const outcome = status => options?.detailed ? { status, deliveryMethods } : status;

  // ── Resolve channel preferences for this event ────────────────────────────
  let channelPrefs;
  try {
    channelPrefs = await resolveChannelsForEvent(userId, eventName, options?.moduleKey);
  } catch (err) {
    logger.warn(`[NOTIF] Failed to resolve channel prefs for user:${userId}, using defaults: ${err.message}`);
    channelPrefs = { web: true, email: false, emailFallback: true };
  }

  // If both web and all email channels are off, suppress entirely
  if (!forceEmail && !channelPrefs.web && !channelPrefs.email && !channelPrefs.emailFallback) {
    logger.debug(`[NOTIF] Suppressed "${eventName}" for user:${userId} — all channels disabled`);
    return outcome('suppressed');
  }

  const online = await isConnectedAnywhere(userId);

  // ── Web delivery (socket) ─────────────────────────────────────────────────
  if (channelPrefs.web) {
    if (online && emitToUser(userId, eventName, data)) {
      deliveryMethods.push('socket');
      logger.debug(`[NOTIF] Delivered "${eventName}" to active user:${userId}`);
    } else {
      // Queue for delivery when user reconnects
      if (await pushPending(userId, eventName, data)) deliveryMethods.push('pending');
      logger.debug(`[NOTIF] Queued "${eventName}" for offline user:${userId}`);

      // Send Expo remote push notification so the device receives it even when app is killed
      const pushContent = eventToPushContent(eventName, data);
      if (pushContent) {
        const pushToken = await getPushToken(String(userId));
        if (pushToken) {
          const pushAccepted = await sendExpoPushNotification(
            pushToken,
            pushContent.title,
            pushContent.body,
            pushContent.data || {},
            String(userId),
            pushContent.channelId,
          );
          if (pushAccepted) deliveryMethods.push('push');
        }
      }
    }
  }

  // ── Email delivery ────────────────────────────────────────────────────────
  // Three scenarios:
  //   1. email = true  → always send email
  //   2. emailFallback = true && user offline → send email
  //   3. otherwise → no email
  const shouldEmail =
    !skipEmail && (
      forceEmail ||
      channelPrefs.email ||
      (channelPrefs.emailFallback && !online)
    );

  if (shouldEmail) {
    try {
      let email = emailNotif?.email;
      if (!email) {
        // Auto-resolve user email from DB
        email = await query.findEmailByUserId(userId);
      }
      if (email) {
        const {
          title,
          message,
          notes,
          ctaText,
          ctaLink,
        } = resolveEmailContent(eventName, data, emailNotif, userId);

        await enqueueNotificationEmail(email, title, message, notes, ctaText, ctaLink);
        deliveryMethods.push('email');
        logger.debug(`[NOTIF] Enqueued email for user:${userId} (${channelPrefs.email ? 'always' : 'fallback'}) with subject:"${title}"`);
      } else {
        logger.warn(`[NOTIF] No email found for user:${userId}, skipping email delivery`);
      }
    } catch (err) {
      require('../../services/status-monitor').record('Notifications','DELIVERY_FAILURE');
      logger.error(`[NOTIF] Failed to enqueue email for user:${userId}: ${err.message}`);
    }
  }

  if (deliveryMethods.length) require('../../services/status-monitor').record('Notifications');
  if (deliveryMethods.includes('socket')) return outcome('delivered');
  return outcome(deliveryMethods.length ? 'queued' : 'unconfirmed');
}

/**
 * Deliver an event to multiple users, queuing for any that are offline.
 *
 * @param {string[]} userIds
 * @param {string}   eventName
 * @param {*}        data
 * @param {{ email: string, title: string, message: string, notes?: string, ctaText?: string, ctaLink?: string } | null} [emailNotif]
 * @param {{ forceEmail?: boolean, skipEmail?: boolean }} [options]
 * @returns {Promise<{delivered: string[], queued: string[], suppressed: string[], unconfirmed: string[], methodsByUser: object}>}
 */
async function notifyUsers(userIds, eventName, data, emailNotif = null, options = {}) {
  const results = await Promise.all(
    userIds.map(async userId => {
      try {
        return { userId, ...await notifyUser(userId, eventName, data, emailNotif, { ...options, detailed: true }) };
      } catch {
        return { userId, status: 'unconfirmed', deliveryMethods: [] };
      }
    })
  );
  return results.reduce(
    (acc, { userId, status, deliveryMethods }) => {
      acc[status].push(userId);
      acc.methodsByUser[userId] = deliveryMethods;
      return acc;
    },
    { delivered: [], queued: [], suppressed: [], unconfirmed: [], methodsByUser: {} }
  );
}

/**
 * Emit an event to a user and wait for acknowledgement from at least one of their sockets.
 * Uses Socket.IO's built-in timeout + ack mechanism (v4.5+).
 *
 * The CLIENT must call the ack callback in their event handler, e.g.:
 *   socket.on('medicine:prescription:issued', (data, ack) => { / handle / ack(); });
 *
 * Returns true  → at least one socket acknowledged within the timeout.
 * Returns false → user not connected, or no socket acked in time (app backgrounded, tab inactive, etc.).
 * Callers should send an email when this returns false.
 *
 * Timeout is configurable via SOCKET_ACK_TIMEOUT_MS env var (default: 5000ms).
 *
 * @param {string} userId
 * @param {string} eventName
 * @param {*}      data
 * @param {number} [timeoutMs]
 * @returns {Promise<boolean>}
 */
async function emitToUserWithAck(userId, eventName, data, timeoutMs = Number(process.env.SOCKET_ACK_TIMEOUT_MS) || 5000) {
  const io = getIO();
  if (!io) {
    logger.warn(`[SOCKET_EMIT] Not initialized, dropping ack emit: ${eventName} -> user:${userId}`);
    return false;
  }
  try {
    const responses = await io.timeout(timeoutMs).to(`user:${userId}`).emitWithAck(eventName, data);
    // responses = array of acks from every socket in the room
    const acked = responses.length > 0;
    logger.debug(`[SOCKET_EMIT] ${eventName} -> user:${userId} ack=${acked}`);
    return acked;
  } catch (err) {
    // Timeout before all sockets responded — check if any acked before the deadline
    const partialAck = Array.isArray(err.responses) && err.responses.length > 0;
    logger.debug(`[SOCKET_EMIT] ${eventName} -> user:${userId} timeout, partial_ack=${partialAck}`);
    return partialAck;
  }
}

module.exports = {
  emitInventoryStockChanged,
  emitToUser,
  emitToUsers,
  emitToAll,
  emitToRoom,
  removeUserFromRoom,
  emitToAuthorizedHealthChatRoom,
  emitToAuthorizedHealthChatStaffByPatient,
  emitToAuthorizedHealthChatUser,
  emitToRole,
  emitToUserWithAck,
  notifyUser,
  notifyUsers,
};
