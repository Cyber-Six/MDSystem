const { randomUUID } = require('node:crypto');
const { statfs, access } = require('node:fs/promises');
const { constants } = require('node:fs');

const routes = {
  'auth/register': 'Registration',
  auth: 'Authentication',
  settings: 'Authentication',
  'staff/emr': 'EMR',
  emr: 'EMR',
  profile: 'Patient records',
  appointment: 'Appointments',
  'clinic-queue': 'Clinic queue',
  engagement: 'Patient engagement',
  consultation: 'Consultations',
  'medical-inventory/prescription': 'Prescriptions',
  'medical-inventory/medicine-request': 'Medicine requests',
  'medical-inventory': 'Inventory',
  healthchat: 'Health chat',
  announcement: 'Announcements',
  analytics: 'Analytics',
  'documents/service-catalogs': 'Catalogs',
  documents: 'Documents',
  'automation-inbox': 'Notifications',
  rolemanagement: 'Role management',
  schedules: 'Schedules',
  staff: 'Staff operations',
  dashboard: 'Dashboard',
  media: 'Media',
  'econsultation/chat': 'Chatbot',
};
const modules = [
  ...new Set([
    ...Object.values(routes),
    'Email',
    'SMTP',
    'Socket.IO',
    'Catalogs',
    'PostgreSQL',
    'Redis',
    'Media storage',
  ]),
];
const codes = [
  'OK',
  'HTTP_FAILURE',
  'GRAPHQL_FAILURE',
  'JOB_FAILURE',
  'DELIVERY_FAILURE',
  'CONNECTION_FAILURE',
  'DENIED',
  'THROTTLED',
  'MISSING_NOSNIFF',
  'STACK_EXPOSED',
  'DISCONNECTED',
  'UNEXPECTED',
];
let pending = new Map();
function record(module, code = 'OK', duration = 0) {
  if (!modules.includes(module) || !codes.includes(code)) return;
  const key = module + ':' + code;
  const now = new Date();
  const entry = pending.get(key) || {
    module,
    code,
    count: 0,
    duration: 0,
    first: now,
    reference: randomUUID(),
  };
  entry.count++;
  entry.duration += Math.max(0, Math.round(duration));
  entry.last = now;
  pending.set(key, entry);
}

function observe(req, res, next) {
  const path = req.path.slice(1).toLowerCase();
  const route = Object.keys(routes).find((r) => path === r || path.startsWith(r + '/'));
  if (!route) return next();
  const start = performance.now();
  // A closed response has no finish event when the transport fails.
  res.once('close', () => {
    if (!res.writableFinished) record(routes[route], 'DISCONNECTED', performance.now() - start);
  });
  let graphql = false;
  let denied = false;
  let stack = false;
  const json = res.json;
  res.json = function (body) {
    if (Array.isArray(body?.errors)) {
      denied ||= body.errors.some((e) => ['FORBIDDEN', 'UNAUTHENTICATED'].includes(e?.extensions?.code));
      stack ||= body.errors.some((e) => Array.isArray(e?.extensions?.stacktrace) && e.extensions.stacktrace.length > 0);
    }
    if (
      Array.isArray(body?.errors) &&
      body.errors.some(
        (e) =>
          e?.path &&
          !['BAD_USER_INPUT', 'FORBIDDEN', 'UNAUTHENTICATED', 'GRAPHQL_VALIDATION_FAILED'].includes(
            e.extensions?.code,
          ),
      )
    )
      graphql = true;
    return json.call(this, body);
  };
  res.once('finish', () => {
    if (res.locals?.plannedMaintenance) return;
    const status = res.statusCode;
    if (typeof res.getHeader === 'function' &&
        String(res.getHeader('X-Content-Type-Options')).toLowerCase() !== 'nosniff')
      record(routes[route], 'MISSING_NOSNIFF');
    if (stack) record(routes[route], 'STACK_EXPOSED');
    if (status >= 500 && res.locals?.statusError) {
      record(routes[route], 'UNEXPECTED', performance.now() - start);
      return;
    }
    const code =
      status === 429
        ? 'THROTTLED'
        : [401, 403].includes(status) || (denied && !graphql && status < 500)
          ? 'DENIED'
          : status >= 500
            ? 'HTTP_FAILURE'
            : graphql && status < 400
              ? 'GRAPHQL_FAILURE'
              : status < 400
                ? 'OK'
                : null;
    if (code) record(res.locals?.statusModule || routes[route], code, performance.now() - start);
  });
  next();
}

function configuration(source, env, upload) {
  const settings = [];
  const findings = [];
  const api = source === 'Staff API' || source === 'Patient API';
  const add = (name, value, state = 'Configured') => settings.push({ name, value, state });
  const warn = (severity, title, action) => findings.push({ severity, title, action });
  const mode = ['development', 'production', 'test'].includes(env.NODE_ENV) ? env.NODE_ENV : 'Unknown';
  add('Runtime', mode, mode !== 'Unknown' ? 'Configured' : env.NODE_ENV ? 'Invalid' : 'Missing');
  add('Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone, env.TZ ? 'Configured' : 'Using default');
  if (mode !== 'production')
    warn('Medium', 'Non-production runtime', 'Verify the deployment mode before serving real accounts.');
  if (api) {
    for (const [name, raw, fallback, parse] of [
      ['Chatbot timeout (ms)', env.CHATBOT_PROXY_TIMEOUT_MS, 300000, (s) => parseInt(s, 10)],
      ['Socket acknowledgement (ms)', env.SOCKET_ACK_TIMEOUT_MS, 5000, Number],
    ]) {
      const value = parse(raw);
      add(
        name,
        Number.isSafeInteger(value) ? value || fallback : fallback,
        !raw ? 'Using default' : value > 0 && Number.isSafeInteger(value) ? 'Configured' : 'Invalid',
      );
    }
    add('Upload limit (MiB)', upload, env.MEDIA_FILE ? 'Configured' : 'Using default');
    add(
      'Chatbot',
      env.CHATBOT_URL ? 'Enabled' : 'Not configured',
      env.CHATBOT_URL ? 'Configured' : 'Missing',
    );
    const staff = source === 'Staff API';
    if (staff && env.ALLOW_BOOTSTRAP_ADMIN === 'true')
      warn(
        'Critical',
        'Admin bootstrap mode enabled',
        'Remove ALLOW_BOOTSTRAP_ADMIN or set it to false, then restart the Staff API.',
      );
    const limit = staff ? env.STAFF_AUTH_RATE_LIMIT_MAX_REQUESTS : env.PATIENT_AUTH_RATE_LIMIT_MAX_REQUESTS;
    const max = Number(limit) || (staff ? 30 : 40);
    add(
      'Authentication request limit',
      Number.isSafeInteger(max) ? max : 'Invalid',
      !limit ? 'Using default' : Number.isSafeInteger(max) && max > 0 ? 'Configured' : 'Invalid',
    );
    if (max < 1 || max > 100 || !Number.isSafeInteger(max))
      warn(
        'Medium',
        'Unusual authentication limit',
        'Review the maximum authentication requests per window.',
      );
    if (!env.JWT_SECRET)
      warn('Critical', 'Missing signing configuration', 'Check the service secret configuration.');
    if ((!env.JWT_STAFF_ACCESS_EXPIRATION && staff) || (!env.JWT_PATIENT_ACCESS_EXPIRATION && !staff))
      warn('Medium', 'Access token lifetime missing', 'Verify the session expiration policy.');
    const lifetime = Number(staff ? env.JWT_STAFF_ACCESS_EXPIRATION : env.JWT_PATIENT_ACCESS_EXPIRATION);
    if (lifetime > 3600)
      warn('Medium', 'Long access token lifetime', 'Review session duration and account revocation policy.');
    add('Storage', 'Local volume', env.MEDIA_PATH ? 'Configured' : 'Missing');
    const captcha =
      Boolean(env.RECAPTCHA_SECRET_KEY?.trim()) && !(mode === 'test' && env.RECAPTCHA_TEST_MODE === 'true');
    add('CAPTCHA', captcha ? 'Enabled' : 'Disabled', captcha ? 'Configured' : 'Disabled');
    if (!captcha && mode !== 'test')
      warn(
        'Medium',
        'CAPTCHA disabled',
        'Verify that authentication abuse controls match the deployment policy.',
      );
    if (mode === 'test') {
      warn('High', 'CORS reflects request origins', 'Restrict test deployments to isolated networks.');
      if (env.DEBUG_BYPASS_OTP === 'true') warn('Critical', 'OTP bypass active', 'Disable test OTP bypass.');
      if (env.RECAPTCHA_TEST_MODE === 'true')
        warn('High', 'CAPTCHA test mode active', 'Disable CAPTCHA test mode.');
    }
    if (/(^|,)\s*(0\.0\.0\.0\/0|::\/0)\s*(,|$)/.test(env.TRUSTED_PROXY_CIDRS || ''))
      warn('High', 'Broad trusted proxy range', 'Restrict trusted proxies to your reverse proxy addresses.');
  }
  if (source === 'Scheduler') add('Worker poll interval (ms)', 5000, 'Using default');
  if (source === 'Email worker' && !(env.SMTP_USER && env.SMTP_PASS))
    warn('High', 'Email credentials missing', 'Verify the email worker configuration.');
  if (source === 'Email worker')
    add('SMTP transport', env.SMTP_SECURE === 'true' ? 'Implicit TLS' : 'STARTTLS negotiation');
  // Only presence crosses the monitoring boundary for these allowlisted keys.
  function presence(group, keys) {
    for (const name of keys.split(' ')) {
      const state = env[name]?.trim() ? 'Configured' : 'Not set';
      settings.push({ group, name, state, value: null });
    }
  }
  function flag(name, enabled, applicable = true) {
    const set = Boolean(env[name]?.trim());
    const value = enabled && !applicable ? 'On (inactive)' : enabled ? 'On' : 'Off';
    settings.push({ group: 'Feature and development flags', name, value, state: set ? 'Explicit' : 'Default' });
  }
  if (api) {
    const documentKey = env.DOCUMENT_ENCRYPTION_KEY;
    const { isDocumentKeyValid } = require('./doc-generate-module/issuance');
    settings.push({
      group: 'Credentials', name: 'DOCUMENT_ENCRYPTION_KEY', value: null,
      state: !documentKey ? 'Not set' : isDocumentKeyValid(documentKey) ? 'Configured' : 'Invalid',
    });
    presence('Network and storage', 'DOMAIN_BASE_URL');
    flag('DEBUG_BYPASS_OTP', env.DEBUG_BYPASS_OTP === 'true', mode === 'test');
    flag('RECAPTCHA_TEST_MODE', env.RECAPTCHA_TEST_MODE === 'true', mode === 'test');
    if (source === 'Staff API') flag('ALLOW_BOOTSTRAP_ADMIN', env.ALLOW_BOOTSTRAP_ADMIN === 'true');
    flag('GOOGLE_OAUTH_ENABLED', env.GOOGLE_OAUTH_ENABLED !== 'false');
    presence('Credentials', 'JWT_SECRET TOTP_ENCRYPTION_KEY GOOGLE_OAUTH_CLIENT_ID CLIENT_ID CLIENT_SECRET RECAPTCHA_SECRET_KEY RECAPTCHA_SITE_KEY CHATBOT_API_KEY');
    presence('Network and storage', 'HOST CORS_ALLOWED_ORIGINS TRUSTED_PROXY_CIDRS RECAPTCHA_ALLOWED_HOSTNAMES CHATBOT_URL MEDIA_PATH');
    presence('Authentication', 'JWT_ISSUER JWT_REFRESH_EXPIRATION OTP_GLOBAL_ATTEMPT_LIMIT OTP_GLOBAL_LOCKOUT_SECONDS VERIFICATION_SESSION_EXPIRATION RESET_PW_FAIL_TTL RESET_PW_LOCK_THRESHOLD RESET_PW_LOCK_TTL RT_FAIL_TTL RT_LOCK_THRESHOLD RT_LOCK_TTL');
    const prefix = source === 'Staff API' ? 'STAFF' : 'PATIENT';
    presence('Authentication', 'JWT_' + prefix + '_ACCESS_EXPIRATION');
    for (const suffix of ['AUTH_RATE_LIMIT_WINDOW', 'FAILED_LOGIN_THRESHOLD', 'LOGIN_FAIL_LOCKDOWN_SECONDS', 'LOGIN_FAIL_TTL', 'EMAIL_ATTEMPTS_2FA', 'EMAIL_ATTEMPTS_EMAILV', 'EMAIL_COOLDOWN_2FA', 'EMAIL_COOLDOWN_EMAILV'])
      presence('Authentication', prefix + '_' + suffix);
    if (source === 'Staff API')
      presence('Administration', 'ADMIN_TRANSFER_COOLDOWN ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT ADMIN_TRANSFER_PASSWORD_FAIL_THRESHOLD ADMIN_TRANSFER_PASSWORD_FAIL_TTL ROLE_MANAGEMENT_RATE_LIMIT_MAX_REQUESTS ROLE_MANAGEMENT_RATE_LIMIT_WINDOW');
    presence('Application settings', 'DATA_CONSENT_VERSION EMR_UPDATE_LOCK_HOURS ICD_RELEASE MEDIA_MAX_FILES_STAGING MEDIA_MAX_FILES_STAGING_EXP NOTIF_ACK_TTL NOTIF_MAX_PENDING NOTIF_PENDING_TTL SOCKET_CORS_METHODS SOCKET_CORS_ORIGIN SOCKET_PATH SOCKET_SESSION_TTL UPDATE_TICKET_EXPIRY_SEC');
  }
  presence('Credentials', 'POSTGRES_USER POSTGRES_PASSWORD');
  presence('Network and storage', 'POSTGRES_DB POSTGRES_HOST POSTGRES_PORT POSTGRES_MAX_CONN LOGGER_DIR LOG_LEVEL');
  if (source !== 'Scheduler') {
    presence('Credentials', 'REDIS_USERNAME REDIS_PASSWORD');
    presence('Network and storage', 'REDIS_HOST REDIS_PORT REDIS_DB');
  }
  if (source === 'Email worker') {
    presence('Credentials', 'SMTP_USER SMTP_PASS');
    presence('Network and storage', 'SMTP_HOST SMTP_PORT');
  }
  return { settings, findings };
}

async function flush(pool, source) {
  if (!pending.size) return;
  const batch = [...pending.values()];
  pending = new Map();
  await pool.query(
    `INSERT INTO status_metric
    SELECT date_trunc('minute',last),$1,module,code,count,duration,first,last,reference
    FROM jsonb_to_recordset($2::jsonb) AS x(module text,code text,count bigint,duration bigint,
      first timestamptz,last timestamptz,reference uuid)
    ON CONFLICT (bucket,source,module,code) DO UPDATE SET
      count=status_metric.count+excluded.count,duration_ms=status_metric.duration_ms+excluded.duration_ms,
      last_seen=excluded.last_seen`,
    [source, JSON.stringify(batch)],
  );
}

async function snapshot(pool, source, payload) {
  await pool.query(
    `INSERT INTO status_snapshot VALUES ($1,now(),$2)
    ON CONFLICT(source) DO UPDATE SET seen=now(),payload=excluded.payload`,
    [source, payload],
  );
}

function start(source, getIO, worker) {
  try {
    initialize(source, getIO, worker);
  } catch {
    console.warn('System status monitoring could not start.');
  }
}

function emailPool() {
  const { Pool } = require('pg');
  const { db } = require('../config/config');
  const pool = new Pool({
    host: db.host,
    port: db.port,
    user: db.user,
    password: db.password,
    database: db.name,
    max: 1,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
    allowExitOnIdle: true,
  });
  pool.on('error', () => record('PostgreSQL', 'CONNECTION_FAILURE'));
  return pool;
}

async function redisMetrics(worker, staff) {
  const redis = require('../config/redis').getClient();
  if (!redis.isReady) throw Error();
  const before = Date.now();
  await redis.ping();
  const metrics = { latency: Date.now() - before };
  if (worker) metrics.backlog = await redis.lLen('bull:emailQueue:wait');
  if (staff) {
    const info = await redis.info('memory').catch(() => '');
    metrics.memory = Number(info.match(/used_memory:(\d+)/)?.[1]) || null;
  }
  return metrics;
}

function initialize(source, getIO, worker) {
  // The email process does not otherwise use PostgreSQL. Keep its reporting
  // connection independent of the API pool's fatal idle-error handler.
  const pool = worker ? emailPool() : require('../config/db');
  const config = configuration(
    source,
    process.env,
    getIO ? require('../config/media-upload-limit').fileSizeMB : undefined,
  );
  for (const finding of config.findings) finding.first = new Date();
  const version = require('../package.json').version;
  const previous = new Map();
  let running = false;
  let cleanup = 0;
  async function report() {
    if (running) return;
    running = true;
    try {
      const payload = { ...config, version, uptime: Math.floor(process.uptime()) };
      if (getIO) payload.connections = getIO()?.engine?.clientsCount;
      if (worker) payload.running = worker.isRunning();
      const started = Date.now();
      await pool.query('SELECT 1');
      record('PostgreSQL', 'OK', Date.now() - started);
      payload.database = {
        latency: Date.now() - started,
        active: pool.totalCount - pool.idleCount,
        waiting: pool.waitingCount,
      };
      if (source !== 'Scheduler') {
        let timer;
        try {
          payload.redis = await Promise.race([
            redisMetrics(worker, source === 'Staff API'),
            new Promise((_, reject) => {
              timer = setTimeout(reject, 2500);
            }),
          ]);
          payload.backlog = payload.redis.backlog;
          record('Redis', 'OK', payload.redis.latency);
        } catch {
          payload.redis = null;
          record('Redis', 'CONNECTION_FAILURE');
        } finally {
          clearTimeout(timer);
        }
      }
      if (source === 'Staff API') {
        try {
          await access(process.env.MEDIA_PATH, constants.R_OK | constants.W_OK);
          const disk = await statfs(process.env.MEDIA_PATH);
          payload.storage = {
            percent: Math.round(100 * (1 - disk.bavail / disk.blocks)),
            bytes: disk.blocks * disk.bsize,
          };
          record('Media storage');
        } catch {
          payload.storage = null;
          record('Media storage', 'CONNECTION_FAILURE');
        }
      }
      // Persist each heartbeat even if an earlier metric batch was lost.
      await snapshot(pool, source, payload);
      if (source === 'Staff API') {
        await require('./status-report').track(pool, previous);
        if (Date.now() >= cleanup) {
          await pool.query("DELETE FROM status_metric WHERE bucket < now()-interval '30 days'");
          await pool.query("DELETE FROM status_transition WHERE seen < now()-interval '30 days'");
          cleanup = Date.now() + 3600000;
        }
      }
    } catch {
      // Do not log the exception or let a monitoring failure interrupt application work.
      record('PostgreSQL', 'CONNECTION_FAILURE');
    } finally {
      running = false;
    }
  }
  // Drain counters independently of slower health probes. Skip empty batches and overlapping writes.
  let flushing = false;
  setInterval(async () => {
    if (flushing || !pending.size) return;
    flushing = true;
    try {
      await flush(pool, source);
    } catch {
      record('PostgreSQL', 'CONNECTION_FAILURE');
    } finally {
      flushing = false;
    }
  }, 2000).unref();
  report();
  setInterval(report, 30000).unref();
}

function observeError(err, req, res, next) {
  res.locals.statusError = true;
  next(err);
}

module.exports = { observeError, observe, record, start, configuration, modules, flush };
