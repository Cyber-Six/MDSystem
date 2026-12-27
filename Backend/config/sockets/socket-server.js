const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const logger = require('../../utils/logger');
const { createAuthMiddleware, authorizeSocket, protectSocketSession } = require('./socket-auth');
const { trackConnection, untrackConnection } = require('./socket-store');
const { bindHandlersToSocket } = require('./socket-events');
const { readPending, removePending } = require('./notification-store');
const { getClient, setSessionRevocationHandler } = require('../redis');

let io = null;

/**
 * Initialize Socket.IO and attach to an HTTP server.
 * Attaches a Redis adapter so events are fanned out across all server instances.
 * Safe to call multiple times — returns existing instance if already initialized.
 *
 * @param {import('http').Server} server - HTTP server from app.listen()
 * @param {Object} [options] - Additional Socket.IO server options
 * @returns {Promise<import('socket.io').Server>}
 */
async function initSocket(server, options = {}) {
  if (io) {
    logger.warn('[SOCKET] Socket.IO already initialized');
    return io;
  }

  const configuredCorsOrigins = process.env.SOCKET_CORS_ORIGIN;
  const corsOrigin = process.env.NODE_ENV === 'test'
    ? true
    : configuredCorsOrigins
    ? configuredCorsOrigins.split(',').map(origin => origin.trim()).filter(Boolean)
    : '*';
  const production = process.env.NODE_ENV === 'production';
  if (production && (!Array.isArray(corsOrigin) || !corsOrigin.length || corsOrigin.includes('*'))) {
    throw new Error('Set explicit SOCKET_CORS_ORIGIN values in production.');
  }
  const allowedSocketOrigins = Array.isArray(corsOrigin) && corsOrigin.length === 1
    ? corsOrigin[0]
    : corsOrigin;
  const corsMethods = (
    process.env.SOCKET_CORS_METHODS || 'GET,HEAD,PUT,PATCH,POST,DELETE'
  ).split(',');

  // Determine the Socket.IO path based on environment
  // This ensures compatibility with proxies in development
  const path = process.env.SOCKET_PATH || '/socket.io';
  const serveClientOption = process.env.NODE_ENV === 'production' ? false : true;

  io = new Server(server, {
    path,
    serveClient: serveClientOption,
    cors: {
      origin: allowedSocketOrigins,
      methods: corsMethods,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    // Tuned for low-resource servers (RPi5)
    maxHttpBufferSize: 5e5, // 500KB — enough for chat/notifications
    pingInterval: 25000,
    pingTimeout: 30000,
    ...options,
    // CORS alone does not restrict WebSocket upgrades. Native clients may omit Origin.
    ...(production && { allowRequest(req, done) {
      const origin = req.headers.origin;
      if (origin !== undefined && !corsOrigin.includes(origin)) return done(null, false);
      if (options.allowRequest) return options.allowRequest(req, done);
      return done(null, true);
    } }),
  });

  // --- Redis adapter (cross-node fan-out) ---
  // Two dedicated clients are required: one for publishing, one for subscribing.
  // They are duplicated from the main client to reuse the same connection config.
  // If Redis pub/sub permissions are unavailable, fall back to single-node mode.
  try {
    const pubClient = getClient().duplicate();
    const subClient = getClient().duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    await require('../../routes/health-chat/priority-reminders').subscribeToPriorityReminders(subClient)
      .catch(() => logger.warn('[HEALTHCHAT] Live priority reminder subscription failed'));
    logger.info('[SOCKET] Redis adapter attached (cross-node fan-out enabled)');
  } catch (err) {
    logger.warn('[SOCKET] Redis adapter failed — running in single-node mode:', err.message);
    logger.warn('[SOCKET] To enable cross-node Socket.IO, grant pub/sub permissions to your Redis user:');
    logger.warn('[SOCKET]   ACL SETUSER <username> +@pubsub &*');
    // Continue without Redis adapter — Socket.IO will work on this node only
  }

  // Wire JWT authentication
  io.use(createAuthMiddleware());
  require('../../services/scheduler/maintenance').protectSockets(io);
  setSessionRevocationHandler((tokenIds, userId) => {
    const rooms = tokenIds.map(id => `auth:jwt:${id}`);
    if (userId != null) rooms.push(`user:${userId}`);
    if (rooms.length) io.in(rooms).disconnectSockets(true);
  });

  io.engine?.on?.('connection_error', () => require('../../services/status-monitor').record('Socket.IO','CONNECTION_FAILURE'));

  // Handle new connections
  io.on('connection', async (socket) => {
    require('../../services/status-monitor').record('Socket.IO');
    const { userId, userRole } = socket;
    logger.info(`[SOCKET] Connected: ${socket.id} (user:${userId}, role:${userRole})`);

    // Join the revocation room before checking again, closing the race between
    // handshake authorization and an administrator/logout revocation.
    if (socket.authTokenId) await socket.join(`auth:jwt:${socket.authTokenId}`);
    await socket.join(`user:${userId}`);
    await socket.join(`role:${userRole}`);
    try { await authorizeSocket(socket); }
    catch { socket.disconnect(true); return; }
    if (socket.connected === false) return;
    protectSocketSession(socket);
    if (socket.connected === false) return;

    // Disconnect
    socket.on('disconnect', async (reason) => {
      logger.info(`[SOCKET] Disconnected: ${socket.id} (user:${userId}, reason:${reason})`);
      await untrackConnection(userId, socket.id);
    });

    // Track connection in-memory + Redis
    await trackConnection(userId, socket.id);
    if (socket.connected === false) { await untrackConnection(userId, socket.id); return; }

    // Bind registered event handlers from other modules
    bindHandlersToSocket(socket);

    let deliveringPending = false;
    socket.on('notification:pull-pending', async () => {
      if (deliveringPending) return;
      deliveringPending = true;
      try {
        const pending = await readPending(userId);
        await Promise.all(pending.map(async ({ id, event, data, entry }) => {
          try {
            const receipt = await socket.timeout(5000).emitWithAck('notification:pending', { id, event, data });
            if (receipt?.received === true) await removePending(userId, entry);
          } catch {
            // Keep unacknowledged entries available for the next connection.
          }
        }));
      } catch (error) {
        logger.warn('[SOCKET] Pending notification delivery failed:', error.message);
      } finally {
        deliveringPending = false;
      }
    });

    socket.emit('socket:connected', { socketId: socket.id });

    // Error
    socket.on('error', (error) => {
      logger.error(`[SOCKET] Error on ${socket.id}:`, error.message);
    });
  });

  logger.info('[SOCKET] Socket.IO initialized');
  return io;
}

/**
 * Get the Socket.IO server instance.
 * Returns null if not yet initialized.
 *
 * @returns {import('socket.io').Server|null}
 */
function getIO() {
  if (!io) {
    logger.warn('[SOCKET] Socket.IO not initialized');
  }
  return io;
}

module.exports = { initSocket, getIO };
