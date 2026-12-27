const express = require('express');
const path = require('path');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
const db = require('./config/db.js');
const redis = require('./config/redis.js');
const logger = require('./utils/logger.js');

const { initMedicalEMRGraphQL } = require('./routes/emr/graphql.js');
const { initStaffEMRGraphQL } = require('./routes/staff/emr/graphql.js');
const { initMedicalProfileGraphQL } = require('./routes/profile/graphql.js');
const { initMedicalAppointmentGraphQL } = require('./routes/appointment/graphql.js');
const { initMedicalConsultationGraphQL } = require('./routes/consultation/consult/graphql.js');
const { initMedicalInventoryGraphQL } = require('./routes/medical-inventory/inventory/graphql.js');
const { initMedicalMedicineRequestGraphQL } = require('./routes/medical-inventory/medicine-request/graphql.js');
const { initPrescriptionGraphQL } = require('./routes/medical-inventory/prescription/graphql.js');
const { initMedicalHealthChatGraphQL } = require('./routes/health-chat/graphql.js');
const { initRoleManagementGraphQL } = require('./routes/admin/role-management/graphql.js');
const { initDashboardGraphQL } = require('./routes/dashboard/graphql.js');
//const initAdminPatientManagementGraphQL = require('./routes/admin/patient-management/graphql.js');

const consentRoutes = require('./routes/info/compliance/consent.js');
const AnnouncementRoutes = require('./routes/info/announcement/announcement.js');
const analyticsRoutes = require('./routes/analytics/analytics.js');

const loginRoutes = require('./routes/auth/user/login.js');
const passwordResetRoutes = require('./routes/auth/email/emailpassword-reset.js');
const staffRoutes = require('./routes/staff/profile.js');
const dashboardRestRoutes = require('./routes/dashboard/rest-endpoint.js');
const mediaRoutes = require('./routes/media/media.js');
const documentStaffRoutes = require('./routes/documents/document/document-staff.js');
const emailAuthRoutes = require('./routes/auth/email/emailauth.js');
const settingsRoutes = require('./routes/settings/settings.js');
const totpRoutes = require('./routes/settings/totp.js');
const settingsPasswordRoutes = require('./routes/settings/password.js');
const refreshAuthRoutes = require('./routes/auth/jwt/refresh.js');
const logoutAuthRoutes = require('./routes/auth/jwt/logout.js');
const googleOAuthRoutes = require('./routes/auth/oauth/google.js');


const { protectedChatbotProxy } = require('./config/middleware/chatbotProxy');
const { initSocket, getIO } = require('./config/sockets');
require('./config/sockets/health-chat-events'); // Register health chat socket handlers
require('./config/sockets/notification-events'); // Register notification socket handlers


require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const app = express();
app.use(require('./utils/log-context').requestContext('staff'));
app.locals.authPortal = 'Medical';

// Middleware
const corsOrigins = process.env.CORS_ALLOWED_ORIGINS
  ? process.env.CORS_ALLOWED_ORIGINS.split(',').map(origin => origin.trim()).filter(Boolean)
  : [];
app.use(cors({
  // In test mode, reflect each request origin so credentialed browser tests
  // work from changing local-network hosts. Production stays allow-list only.
  origin: process.env.NODE_ENV === 'test' ? true : (corsOrigins.length > 0 ? corsOrigins : false),
  credentials: true,
}));
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc:     ["'self'"],
      scriptSrc:      ["'self'", "'unsafe-inline'", "https://www.google.com", "https://accounts.google.com", "https://www.gstatic.com"],
      styleSrc:       ["'self'", "'unsafe-inline'"],
      imgSrc:         ["'self'", "data:", "https:", "blob:"],
      connectSrc:     ["'self'", "wss:", "ws:", "https://www.google.com"],
      frameSrc:       ["'self'", "https://www.google.com", "blob:"],
      fontSrc:        ["'self'", "data:"],
      objectSrc:      ["'none'"],
      baseUri:        ["'self'"],
      formAction:     ["'self'"],
      frameAncestors: ["'none'"],
      // Keep local/test runs over plain HTTP from upgrading asset/API requests
      // to HTTPS; enforce HTTPS upgrades in production only.
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false, // Required for Google Sign-In button
}));
app.use(compression());
const monitor = require('./services/status-monitor');
app.use(monitor.observe);
app.use(express.json({ limit: '1mb' }));
const trustedProxyCidrs = (process.env.TRUSTED_PROXY_CIDRS || "").split(",").map(value => value.trim()).filter(Boolean);
app.set("trust proxy", trustedProxyCidrs.length ? trustedProxyCidrs : false);

// ✅ Ensure req.body is always an object (prevents destructuring crashes)
app.use((req, res, next) => {
  if (req.body === undefined) {
    req.body = {}; // safe fallback
  }
  next();
});

// ✅ Global handler for malformed JSON
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: "INVALID_JSON",
      message: "The JSON body is malformed or invalid."
    });
  }
  next();
});

initMedicalEMRGraphQL(app);
initStaffEMRGraphQL(app);
initMedicalProfileGraphQL(app);
initMedicalAppointmentGraphQL(app);
initMedicalConsultationGraphQL(app);
initMedicalInventoryGraphQL(app);
initMedicalMedicineRequestGraphQL(app);
initPrescriptionGraphQL(app);
initMedicalHealthChatGraphQL(app);
initRoleManagementGraphQL(app);
initDashboardGraphQL(app);
//initAdminPatientManagementGraphQL(app);


app.use('/auth/login', loginRoutes);
app.use('/auth/password', passwordResetRoutes);
app.use('/auth/captcha', require('./routes/auth/user/captcha.js'));
app.use('/auth/email', emailAuthRoutes);
app.use('/auth/refresh', refreshAuthRoutes);
app.use('/auth/logout', logoutAuthRoutes);
app.use('/auth/oauth', googleOAuthRoutes);

app.use('/info/consent', consentRoutes);
app.use('/system-status', require('./routes/staff/system-status'));
app.use('/schedules', require('./routes/staff/schedules'));
app.use('/staff', staffRoutes);
app.use('/dashboard/rest', dashboardRestRoutes);
app.use('/media', mediaRoutes);
app.use('/announcement', AnnouncementRoutes);
app.use('/analytics', analyticsRoutes);
app.use('/documents', documentStaffRoutes);
app.use('/settings/totp', totpRoutes);
app.use('/settings/password', settingsPasswordRoutes);
app.use('/automation-inbox', require('./routes/automation-inbox')('staff'));
app.use('/settings', settingsRoutes);

// ======================================
// AI Medical Chatbot — proxied to MDS-Chatbot microservice
// Staff routes: JWT validated first, then forwarded with staff identity
// Patient routes on staff portal are also proxied (for staff-side patient chat views)
// IMPORTANT: Single mount point so Express doesn't strip the /staff prefix
app.use('/econsultation/chat', protectedChatbotProxy('medical'));
logger.info(`✅ Chatbot proxy registered at /econsultation/chat → ${process.env.CHATBOT_URL || '(not configured)'}`);

// ======================================

// Serve static assets for the React app (AFTER API routes)
app.use('/operations', require('./routes/operations'));
app.use('/engagement', require('./routes/engagement')('medical'));
app.use('/clinic-queue', require('./routes/clinic-queue')('medical'));
app.use(monitor.observeError);
app.use(express.static(path.join(__dirname, '../mds-staff/dist')));

// Handle all other routes for the React app by serving the index.html
app.get('*path', (req, res) => {
  res.sendFile(path.join(__dirname, '../mds-staff/dist', 'index.html'));
});


// =======================================
// Start server

const PORT = process.env.MEDICAL_PORT || 3001;
const HOST = process.env.HOST;

async function start() {
  await redis.initRedis();
  logger.info('✅ Redis initialized');

  const server = app.listen(PORT, HOST, () => {
    logger.info(`⚙️ Staff server running on ${HOST}:${PORT}`);
  });

  await initSocket(server);
  monitor.start('Staff API', getIO);

  // Graceful shutdown
  function shutdown(signal) {
    logger.info(`${signal} received, shutting down staff server gracefully...`);
    const io = getIO();
    if (io) io.close();
    server.close(() => {
      logger.info('Staff server closed');
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error('Failed to start staff server:', err);
  process.exit(1);
});
