// config/redis.js
const redis = require("redis");
const { hashOTP, generateRandomKey, delayRandom } = require("../utils/security.js");
const query = require("./query.js");
const { redis: redisConfig } = require('./config');
const logger = require("../utils/logger.js");

const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

let client;
async function initRedis(options = {}) {
  if (client) return client; // reuse if already initialized

  client = redis.createClient({
    socket: {
      host: redisConfig.host,
      port: redisConfig.port,
    },
    username: redisConfig.username,
    password: redisConfig.password,
    database: redisConfig.database,
    ...options, // allow overrides
  });

  client.on("connect", () => {
    logger.info("✅ Connected to Redis");
  });

  client.on("error", (err) => {
    logger.error(`Redis Client Error: ${err.message}`); 
  });

  await client.connect();
  return client;
}

// ------------------------------------------------
// Generic key helpers
async function setKey(key, value, expireSeconds) {
  if (!client) throw new Error("Redis client not initialized");

  const safeValue = String(value);

  if (expireSeconds) {
    await client.set(key, safeValue, { EX: expireSeconds });
  } else {
    await client.set(key, safeValue);
  }
}


async function getKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.get(key);
}

async function delKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  await client.del(key);
}

// --- Set key helpers (for socket tracking) ---

async function sAddKey(key, member, expireSeconds) {
  if (!client) throw new Error("Redis client not initialized");
  if (expireSeconds) {
    // Single round trip via pipeline
    await client.multi()
      .sAdd(key, member)
      .expire(key, expireSeconds)
      .exec();
  } else {
    await client.sAdd(key, member);
  }
}

async function sMembersKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.sMembers(key);
}

async function sRemKey(key, member) {
  if (!client) throw new Error("Redis client not initialized");
  await client.sRem(key, member);
}

async function sCardKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.sCard(key);
}

// --- List key helpers (for notification queuing) ---

async function rPushKey(key, value) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.rPush(key, value);
}

async function lRangeKey(key, start, stop) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.lRange(key, start, stop);
}

async function lTrimKey(key, start, stop) {
  if (!client) throw new Error("Redis client not initialized");
  await client.lTrim(key, start, stop);
}

async function lLenKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  return await client.lLen(key);
}

/**
 * Atomically read the entire list and delete it in a single MULTI/EXEC transaction.
 * Prevents double-delivery when two connections flush the same user simultaneously.
 *
 * @param {string} key
 * @returns {Promise<string[]>}
 */
async function lRangeDelKey(key) {
  if (!client) throw new Error("Redis client not initialized");
  const results = await client.multi()
    .lRange(key, 0, -1)
    .del(key)
    .exec();
  return results[0] ?? [];
}

// ------------------------------------------------

async function incrementExpiringCounter(key, windowSeconds) {
  return client.eval(`
    local count = redis.call('INCR', KEYS[1])
    if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
    return count
  `, { keys: [key], arguments: [String(windowSeconds)] });
}

async function rateLimitIP(ip, route = "", limit = 10, windowSeconds = 60) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `rl:${route}:ip:${ip}`; // rate-limit "route"
  const current = await incrementExpiringCounter(key, windowSeconds);

  // Return true if over the limit (meaning: BLOCK)
  return current > limit;
}

async function rateLimitIPCount(ip, route = "") {
  if (!client) throw new Error("Redis client not initialized");
  const key = `rl:${route}:ip:${ip}`;
  const val = await client.get(key);
  return val ? parseInt(val, 10) : 0;
}

async function getIPRateLimitTTL(ip, route = "") {
  if (!client) throw new Error("Redis client not initialized");
  const key = `rl:${route}:ip:${ip}`;
  const ttl = await client.ttl(key);
  return ttl > 0 ? ttl : 0;
}


async function rateLimitEmailCooldown(email, portal = "", route = "", cooldownSeconds = 30) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `rl:${portal}:${route}:ec:${email.toLowerCase()}`; // rate limit "email cooldown"
  return (await client.set(key, "1", { EX: cooldownSeconds, NX: true })) !== "OK";
}

async function rateLimitEmailCooldownTTL(email, portal = "", route = "") {
  if (!client) throw new Error("Redis client not initialized");
  const key = `rl:${portal}:${route}:ec:${email.toLowerCase()}`;
  const ttl = await client.ttl(key);

  return ttl > 0 ? ttl : 0;
}

async function createPasswordResetResendToken(email, portal, ttl) {
  const token = generateRandomKey();
  const key = `resetpw:resend:${portal}:${email.toLowerCase()}:${hashOTP(token)}`;
  await getClient().set(key, "1", { EX: ttl });
  return token;
}

async function consumePasswordResetResendToken(email, portal, token) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return -1;
  const normalizedEmail = email.toLowerCase();
  const tokenKey = `resetpw:resend:${portal}:${normalizedEmail}:${hashOTP(token)}`;
  const cooldownKey = `rl:${portal}:resetpw:ec:${normalizedEmail}`;
  return getClient().eval(
    `if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
     local ttl = redis.call('TTL', KEYS[2])
     if ttl >= 0 then return math.max(1, ttl) end
     redis.call('DEL', KEYS[1])
     return 0`,
    { keys: [tokenKey, cooldownKey], arguments: [] }
  );
}

async function deleteEmailCooldown(email, portal = "", route = "") {
  if (!client) throw new Error("Redis client not initialized");

  const key = `rl:${portal}:${route}:ec:${email.toLowerCase()}`;
  const deleted = await client.del(key);

  return deleted > 0; // true if key existed and was removed
}


async function rateLimitEmailAttempts(email, portal = "", route = "", limit = 5, windowSeconds = 300) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `rl:${portal}:${route}:ea:${email.toLowerCase()}`; // rate limit "email attempts"

  const current = await incrementExpiringCounter(key, windowSeconds);

  return current > limit; // true = block
}

async function deleteEmailAttempts(email, portal = "", route = "") {
  if (!client) throw new Error("Redis client not initialized");

  const key = `rl:${portal}:${route}:ea:${email.toLowerCase()}`;
  const deleted = await client.del(key);

  return deleted > 0;
}


// ------------------------------------------------
// Validation OTP helpers 
// ------------------------------------------------

const OTPMatrix = {
  email2FA: {
    purpose: "email2FA",
    expiration: Number(process.env.EMAIL_2FA_EXPIRATION) || 300, // fallback
    },
  emailVerification: {
    purpose: "emailVerification",
    expiration: Number(process.env.EMAIL_VERIF_EXPIRATION) || 600, // fallback, // absolute one-time verification
    },
  settingsAction: {
    purpose: "settingsAction",
    expiration: Number(process.env.EMAIL_2FA_EXPIRATION) || 300, // same TTL as 2FA
    },
  };

async function setOTP(email, otp, code, portal) {
  if (!client) throw new Error("Redis client not initialized");
  const config = OTPMatrix[code];
  if (!config) throw new Error(`Unknown OTP code type: ${code}`);

  const hashedOtp = hashOTP(otp);
  const key = `otp:${portal}:${config.purpose}:${email}`;

  await client.set(key, hashedOtp, {
    EX: config.expiration,
  });
}


const DEBUG_BYPASS_OTP = process.env.NODE_ENV === "test" && process.env.DEBUG_BYPASS_OTP === "true";

async function verifyOTP(email, code, otpInput, portal) {
  if (!client) throw new Error("Redis client not initialized");

  const config = OTPMatrix[code];
  if (!config) throw new Error(`Unknown OTP code type: ${code}`);

  const purpose = config.purpose;

  // ✅ 1. Check lockout
  if (await isOTPLocked(email, purpose)) {
    return "LOCKED_OUT";
  }

  const key = `otp:${portal}:${purpose}:${email}`;
  const storedHashedOtp = await client.get(key);
  const bypass = DEBUG_BYPASS_OTP
    && (code === "email2FA" || code === "emailVerification")
    && (code === "email2FA" || Boolean(storedHashedOtp))
    && typeof otpInput === "string" && /^\d{6}$/.test(otpInput);

  // ✅ 2. If OTP does not exist → count as failure
  if (!storedHashedOtp && !bypass) {
    const failures = await incrementOTPFailure(email, purpose);

    if (failures > OTP_GLOBAL_ATTEMPT_LIMIT) {
      await lockOTP(email, purpose);
      return "LOCKED_OUT";
    }

    // ✅ Progressive delay
    if (failures <= 3) await delayRandom(500, 1500,1, 0);
    else await delayRandom(500, 2500, failures, 0.5);

    return false;
  }

  // ✅ 3. Correct OTP
  if ((storedHashedOtp && storedHashedOtp === hashOTP(otpInput)) || bypass) {
    if (bypass) {
      logger.warn(`[AUTH] Debug OTP comparison skipped for ${purpose}`);
    }
    if (code === "settingsAction") {
      const consumed = await client.eval(
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        { keys: [key], arguments: [storedHashedOtp] }
      );
      if (consumed !== 1) return false;
    } else {
      await client.del(key);
    }
    await client.del(`otp:fail:${purpose}:${email}`); // reset failures
    return true;
  }

  // ✅ 4. Wrong OTP → increment failure
  const failures = await incrementOTPFailure(email, purpose);

  if (failures > OTP_GLOBAL_ATTEMPT_LIMIT) {
    await lockOTP(email, purpose);
    return "LOCKED_OUT";
  }

  // ✅ Progressive delay
  if (failures <= 3) await new Promise(r => setTimeout(r, 1000));
  else await new Promise(r => setTimeout(r, 3000));

  return false;
}


async function deleteOTP(email, code, portal) {
  if (!client) throw new Error("Redis client not initialized");

  const config = OTPMatrix[code];
  if (!config) throw new Error(`Unknown OTP code type: ${code}`);

  const key = `otp:${portal}:${config.purpose}:${email}`;
  await client.del(key);
}

// ------------------------------------------------
// OTP Failure + Lockout System (Progressive Delay)
// ------------------------------------------------

const OTP_GLOBAL_ATTEMPT_LIMIT =
  Number(process.env.OTP_GLOBAL_ATTEMPT_LIMIT) || 5;

const OTP_GLOBAL_LOCKOUT_SECONDS =
  Number(process.env.OTP_GLOBAL_LOCKOUT_SECONDS) || 3600;

async function getOTPFailureCount(email, purpose) {
  const key = `otp:fail:${purpose}:${email}`;

  const count = await client.get(key);
  return Number(count) || 0;
}

async function incrementOTPFailure(email, purpose) {
  const key = `otp:fail:${purpose}:${email}`;
  const count = await incrementExpiringCounter(key, OTP_GLOBAL_LOCKOUT_SECONDS);

  return count;
}

async function lockOTP(email, purpose) {
  const key = `otp:lock:${purpose}:${email}`;
  await client.set(key, "1", { EX: OTP_GLOBAL_LOCKOUT_SECONDS });
}

async function isOTPLocked(email, purpose) {
  const key = `otp:lock:${purpose}:${email}`;
  return (await client.exists(key)) === 1;
}

async function getOTPLockoutTTL(email, purpose) {
  const key = `otp:lock:${purpose}:${email}`;
  const ttl = await client.ttl(key);
  return ttl > 0 ? ttl : 0;
}


// ------------------------------------------------
// Verification session keys (post-OTP)
// ------------------------------------------------

// purpose [verification, 2fa, resetpasswd]
async function createVerificationSession(email, purpose, account_type = "patient") {
  if (!client) throw new Error("Redis client not initialized");

  const token = generateRandomKey();
  const key = `verify:${purpose}:${token}`;

  // ✅ Fetch user from DB (returns row OR null)
  const user = await query.getUserConsentStateByEmail(email);
  if (user) { // account do exist
    await client.hSet(key, {
      allow_email_2fa: user.allow_email_2fa ? "true" : "false",
      totp_enabled: user.totp_enabled ? "true" : "false",
      email_2fa_verified: "false",
      totp_2fa_verified: "false",
      user_exists: "true",
      user_id: user.id.toString(),       // ✅ internal only
      email,
      account_type,                      // ✅ NEW: store role for login/register flows
      data_consent: user.data_consent ? "true" : "false",
      data_consent_version: user.data_consent_version || "",
      data_consent_agreed: user.data_consent_agreed
        ? new Date(user.data_consent_agreed).toISOString()
        : "",
    });
  } else { // account doesnt exist
    await client.hSet(key, {
      user_exists: "false",
      user_id: "",                       // ✅ consistent field
      email,
      account_type,                              // ✅ still store role even if user doesn't exist
      data_consent: "false",
      data_consent_version: "",
      data_consent_agreed: "",
    });
  }

  await client.expire(
    key,
    Number(process.env.VERIFICATION_SESSION_EXPIRATION) || 900
  );

  return token; // ✅ safe to return to user
}


async function getVerificationSession(token, purpose) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `verify:${purpose}:${token}`;
  const session = await client.hGetAll(key);

  if (!session || !session.email) return null;

  return session;
  }


async function updateConsentInSession(token, purpose) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `verify:${purpose}:${token}`;
  const agreedAt = new Date().toISOString();

  const exists = await client.exists(key);
  if (!exists) return false;

  await client.hSet(key, {
    data_consent: "true",
    data_consent_version: process.env.DATA_CONSENT_VERSION,
    data_consent_agreed: agreedAt,
    data_consent_timestamp: Date.now().toString(),
  });

  const userId = await getUserIdFromVerificationSession(token, purpose);
  if (userId) {
    const consent = {
      data_consent: true,
      data_consent_version: process.env.DATA_CONSENT_VERSION,
      data_consent_agreed: agreedAt,
    };
    if (await client.hGet(key, 'account_type') === 'patient') {
      const { withPatientAudit } = require('../services/patient-audit');
      await withPatientAudit(userId, 'ACCOUNT_SETTINGS', 'ACCEPT_DATA_CONSENT', async (transaction) => {
        const result = await query.updateUserConsent(userId, consent, transaction);
        return { result, details: result ? { consentVersion: consent.data_consent_version } : null };
      });
    } else {
      const { withStaffAudit } = require('../services/staff-audit');
      await withStaffAudit(userId, 'ACCOUNT_SETTINGS', 'ACCEPT_DATA_CONSENT', async (transaction) => {
        const result = await query.updateUserConsent(userId, consent, transaction);
        return { result, details: result ? { consentVersion: consent.data_consent_version } : null };
      });
    }
  }
  return true;
}
  
async function update2FAInSession(token, email, purpose) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `verify:${purpose}:${token}`;

  // ✅ 1. Check if session exists
  const exists = await client.exists(key);
  if (!exists) return false;

  // ✅ 2. Fetch stored email from Redis
  const storedEmail = await client.hGet(key, "email");
  if (!storedEmail || storedEmail.toLowerCase() !== email.toLowerCase()) {
    return false; // ❌ Email mismatch → invalid attempt
  }

  // ✅ 3. Mark 2FA as verified
  await client.hSet(key, {
    email_2fa_verified: "true"
  });

  return true;
}

async function updateTotp2FAInSession(token, userId, step) {
  if (!client) throw new Error("Redis client not initialized");
  // Keep the claim for the full previous/current/next acceptance window.
  const result = await client.eval(`
    if redis.call('HGET', KEYS[1], 'user_id') ~= ARGV[1] then return 'expired' end
    local claimedBy = redis.call('GET', KEYS[2])
    if claimedBy and claimedBy ~= KEYS[1] then return 'reused' end
    if not claimedBy then redis.call('SET', KEYS[2], KEYS[1], 'EX', 90) end
    redis.call('HSET', KEYS[1], 'totp_2fa_verified', 'true')
    return 'verified'
  `, {
    keys: [`verify:2fa:${token}`, `totp:login:${userId}:${step}`],
    arguments: [String(userId)],
  });
  return result;
}

async function claimAdminTransferTotpStep(userId, step) {
  return (await getClient().set(`totp:login:${userId}:${step}`, 'admin-transfer', { NX: true, EX: 90 })) === 'OK';
}

async function deleteVerificationSession(token, purpose) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `verify:${purpose}:${token}`;
  await client.del(key);

  return true;
}


async function getUserIdFromVerificationSession(token, purpose) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `verify:${purpose}:${token}`;

  const exists = await client.exists(key);
  if (!exists) return null;

  // ✅ Fetch only the user_id field
  const userId = await client.hGet(key, "user_id");

  // Normalize: empty string → null
  return userId || null;
}

// ------------------------------------------------
// Refresh Token Storage Helpers
// ------------------------------------------------

// You already have these:
async function saveRefreshSession(userId, deviceId, data, ttlSeconds) {
  if (!userId || !deviceId) {
    throw new Error("saveRefreshSession: userId and deviceId are required");
  }

  const key = `rt:${userId}:${deviceId}`;

  await setKey(
    key,
    JSON.stringify(data),
    ttlSeconds
  );

  return key;
}

const REFRESH_EXP = parseInt(process.env.JWT_REFRESH_EXPIRATION, 10) || 604800;
async function saveStaffAnchor(userId, sessionId, ttlSeconds=REFRESH_EXP) {
  if (!userId || !sessionId) {
    throw new Error("saveStaffAnchor: userId and sessionId are required");
  }

  const key = `staff:anchor:${String(userId)}`;
  const value = String(sessionId);

  await setKey(key, value, ttlSeconds);
  await notifySessionRevocation([], userId);

  return key;
}


async function getStaffAnchor(userId) {
  if (!userId) throw new Error("getStaffAnchor: userId is required");

  const key = `staff:anchor:${String(userId)}`;
  return await getKey(key); // string or null
}

/**
 * List all refresh sessions for a user (scans rt:${userId}:* keys)
 * @param {string|number} userId
 * @returns {Promise<Array>} Array of session objects with deviceId
 */
async function listUserSessions(userId) {
  if (!client) throw new Error("Redis client not initialized");
  if (!userId) throw new Error("listUserSessions: userId is required");

  const pattern = `rt:${userId}:*`;
  const sessions = [];

  // Use SCAN to find all matching keys
  for await (const key of client.scanIterator({ match: pattern, count: 100 })) {
    const raw = await client.get(key);
    if (raw) {
      try {
        const session = JSON.parse(raw);
        sessions.push(session);
      } catch (e) {
        // Skip invalid JSON
      }
    }
  }

  return sessions;
}

/**
 * List refresh sessions for a specific user with Redis key and TTL metadata.
 * Uses batched mGet + pipelined TTL for efficiency.
 *
 * @param {string|number} userId
 * @returns {Promise<Array<{key: string, ttlSeconds: number, session: object}>>}
 */
async function listUserSessionsWithMeta(userId) {
  if (!client) throw new Error("Redis client not initialized");
  if (!userId) throw new Error("listUserSessionsWithMeta: userId is required");

  const pattern = `rt:${String(userId)}:*`;
  const keys = [];

  const normalizeExecNumber = (value) => {
    if (Array.isArray(value)) {
      if (value.length === 2) return Number(value[1]);
      if (value.length === 1) return Number(value[0]);
    }
    return Number(value);
  };

  const normalizeScanIteratorItem = (raw) => {
    if (raw === null || raw === undefined) return [];

    if (Array.isArray(raw)) {
      return raw.flatMap((item) => normalizeScanIteratorItem(item));
    }

    if (Buffer.isBuffer(raw)) {
      const key = raw.toString().trim();
      return key ? [key] : [];
    }

    const key = String(raw).trim();
    return key ? [key] : [];
  };

  for await (const rawItem of client.scanIterator({ match: pattern, count: 100 })) {
    const scannedKeys = normalizeScanIteratorItem(rawItem);
    for (const key of scannedKeys) {
      keys.push(key);
    }
  }

  if (keys.length === 0) {
    return [];
  }

  const rawValues = await client.mGet(keys);
  const normalizedRawValues = Array.isArray(rawValues)
    ? rawValues
    : keys.map(() => null);

  const ttlPipeline = client.multi();
  for (const key of keys) {
    ttlPipeline.ttl(key);
  }
  const ttlValues = await ttlPipeline.exec();
  const normalizedTtlValues = Array.isArray(ttlValues)
    ? ttlValues
    : keys.map(() => null);

  const records = [];

  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    const raw = normalizedRawValues[index];
    if (!raw) continue;

    const ttlSeconds = normalizeExecNumber(normalizedTtlValues[index]);
    if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) continue;

    try {
      const session = JSON.parse(raw);
      if (!session || typeof session !== 'object') continue;

      records.push({
        key,
        ttlSeconds,
        session,
      });
    } catch {
      logger.error('Skipping refresh session with invalid JSON', { key });
    }
  }

  return records;
}

/**
 * Delete all refresh sessions for a user
 * @param {string|number} userId
 * @returns {Promise<number>} Number of sessions deleted
 */
async function deleteAllUserSessions(userId) {
  if (!client) throw new Error("Redis client not initialized");
  if (!userId) throw new Error("deleteAllUserSessions: userId is required");

  const prefix = `rt:${String(userId)}:`;
  const normalizeKeys = item => Array.isArray(item) ? item.flatMap(normalizeKeys)
    : Buffer.isBuffer(item) ? [item.toString()] : typeof item === 'string' ? [item] : [];
  const keysToDelete = new Set();
  for await (const item of client.scanIterator({ match: `${prefix}*`, count: 100 })) {
    for (const key of normalizeKeys(item)) {
      if (key.startsWith(prefix) && key.length > prefix.length) keysToDelete.add(key);
    }
  }
  for (const key of keysToDelete) {
    await revokeRefreshSession(userId, key.slice(prefix.length), null, true);
  }

  return keysToDelete.size;
}

/**
 * Delete the staff anchor (forces re-login for all devices)
 * @param {string|number} userId
 */
async function deleteStaffAnchor(userId) {
  if (!client) throw new Error("Redis client not initialized");
  if (!userId) throw new Error("deleteStaffAnchor: userId is required");

  const key = `staff:anchor:${String(userId)}`;
  await client.del(key);
}

/**
 * Scan ALL refresh sessions across all users with key metadata.
 * Includes Redis key and TTL so callers can enforce active-session checks.
 *
 * @returns {Promise<Array<{key: string, ttlSeconds: number, session: object}>>}
 */
async function scanAllRefreshSessionsWithMeta() {
  if (!client) throw new Error("Redis client not initialized");

  const pattern = `rt:*`;
  const records = [];
  const batchSize = 100;

  let batch = [];

  const normalizeScanIteratorItem = (raw) => {
    if (raw === null || raw === undefined) return [];

    if (Array.isArray(raw)) {
      return raw.flatMap((item) => normalizeScanIteratorItem(item));
    }

    if (Buffer.isBuffer(raw)) {
      const key = raw.toString().trim();
      return key ? [key] : [];
    }

    if (typeof raw === "string") {
      const key = raw.trim();
      return key ? [key] : [];
    }

    const key = String(raw).trim();
    return key ? [key] : [];
  };

  const parseRefreshSessionKey = (key) => {
    // The caller filters keys to the rt: refresh-session namespace and skips
    // limiter keys before adding them to the batch.

    const parts = key.split(":");
    if (parts.length !== 3) return null;

    const [, keyUserId, keyDeviceId] = parts;
    if (!keyUserId || !keyDeviceId) return null;

    return { keyUserId, keyDeviceId };
  };

  const normalizeExecNumber = (value) => {
    // Some Redis clients/modes may surface pipeline replies as [err, value].
    if (Array.isArray(value)) {
      if (value.length === 2) {
        return Number(value[1]);
      }
      if (value.length === 1) {
        return Number(value[0]);
      }
    }
    return Number(value);
  };

  const flushBatch = async () => {
    if (batch.length === 0) return;

    const keys = batch;
    batch = [];

    const rawValues = await client.mGet(keys);
    const normalizedRawValues = Array.isArray(rawValues)
      ? rawValues
      : keys.map(() => null);

    const ttlPipeline = client.multi();
    for (const key of keys) {
      ttlPipeline.ttl(key);
    }
    const ttlValues = await ttlPipeline.exec();
    const normalizedTtlValues = Array.isArray(ttlValues)
      ? ttlValues
      : keys.map(() => null);

    for (let index = 0; index < keys.length; index += 1) {
      const key = keys[index];
      const parsedKey = parseRefreshSessionKey(key);
      if (!parsedKey) {
        logger.error('Skipping refresh session with missing userId/deviceId', { key });
        continue;
      }

      const { keyUserId, keyDeviceId } = parsedKey;

      const raw = normalizedRawValues[index];
      if (!raw) continue;

      const ttlSeconds = normalizeExecNumber(normalizedTtlValues[index]);
      if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
        logger.error('Skipping refresh session due to expired TTL', { key, ttlSeconds });
        continue;
      }

      try {
        const session = JSON.parse(raw);
        if (!session || typeof session !== 'object') {
          logger.error('Skipping refresh session with invalid JSON', { key });
          continue; // Skip if not an object
        }

        const sessionUserId = session.userId !== undefined && session.userId !== null
          ? String(session.userId)
          : null;

        if (!sessionUserId) {
          logger.error('Skipping refresh session with missing userId', { key });
          continue;
        }

        if (sessionUserId !== String(keyUserId)) {
          logger.error('Skipping refresh session due to key/userId mismatch', {
            key,
            keyUserId,
            sessionUserId,
          });
          continue;
        }

        const sessionRefreshToken = typeof session.refreshToken === 'string'
          ? session.refreshToken.trim()
          : '';
        const sessionDeviceId = session.deviceId !== undefined && session.deviceId !== null
          ? String(session.deviceId)
          : null;

        if (!sessionDeviceId) {
          logger.error('Skipping refresh session with missing userId/deviceId', { key, userId: sessionUserId });
          continue;
        }

        if (sessionDeviceId !== String(keyDeviceId)) {
          logger.error('Skipping refresh session due to key/deviceId mismatch', {
            key,
            keyDeviceId,
            sessionDeviceId,
          });
          continue;
        }

        // Refresh tokens are UUIDs, not JWTs. Keep only non-empty string tokens.
        if (!sessionRefreshToken) {
          continue;
        }
        
        records.push({
          key,
          ttlSeconds,
          session,
        });
      } catch {
        logger.error('Skipping refresh session with invalid JSON', { key });
      }
    }
  };

  for await (const rawScanItem of client.scanIterator({ match: pattern, count: batchSize })) {
    const scannedKeys = normalizeScanIteratorItem(rawScanItem);

    for (const key of scannedKeys) {
      logger.debug('Scanning Redis key', { key });
      // Explicitly skip limiter families only; all other rt:* keys are parsed in flushBatch.
      if (key.startsWith('rt:fail:') || key.startsWith('rt:lock:')) continue;
      if (!key.startsWith('rt:')) continue;

      batch.push(key);
      if (batch.length >= batchSize) {
        await flushBatch();
      }
    }
  }

  await flushBatch();
  return records;
}

/**
 * Scan ALL refresh sessions across all users (for system-wide queries)
 * @returns {Promise<Array>} Array of session objects with userId and deviceId
 */
async function scanAllRefreshSessions() {
  const records = await scanAllRefreshSessionsWithMeta();
  return records.map((record) => record.session);
}


// New: load refresh session
async function getRefreshSession(userId, deviceId) {
  if (!userId || !deviceId) {
    throw new Error("getRefreshSession: userId and deviceId are required");
  }

  const key = `rt:${userId}:${deviceId}`;
  const raw = await getKey(key);
  if (!raw) return null;
  return JSON.parse(raw);
}

// Access-token revocation and refresh updates are atomic so a concurrent
// refresh cannot restore a revoked session or lose an issued token ID.
const SESSION_BLACKLIST_TOKEN_PREFIX = "blacklist:token:";

async function getSessionBlacklist(tokenId) {
  if (!client) throw new Error("Redis client not initialized");
  if (typeof tokenId !== "string" || !tokenId.trim()) throw new Error("tokenId is required");
  return Boolean(await client.exists(`${SESSION_BLACKLIST_TOKEN_PREFIX}${tokenId}`));
}

async function saveLoginSession(userId, deviceId, session, ttlSeconds) {
  if (!client) throw new Error("Redis client not initialized");
  const raw = await client.eval(`
    local incoming = cjson.decode(ARGV[1])
    local now = tonumber(ARGV[2])
    local history = {}
    local seen = {}
    local function add(record)
      local expires = tonumber(record.expiresAt)
      if type(record.tokenId) == 'string' and expires and expires > now and not seen[record.tokenId] then
        seen[record.tokenId] = true
        table.insert(history, record)
      end
    end
    local old = redis.call('GET', KEYS[1])
    if old then
      local previous = cjson.decode(old)
      for _, record in ipairs(previous.accessTokens or {}) do add(record) end
      add({tokenId=previous.tokenId, expiresAt=previous.accessTokenExp})
    end
    for _, record in ipairs(incoming.accessTokens or {}) do add(record) end
    incoming.accessTokens = history
    if incoming.role == 'medical' then
      local anchor = redis.call('GET', KEYS[2])
      if not anchor then anchor = incoming.sessionId end
      redis.call('SET', KEYS[2], anchor, 'EX', ARGV[3])
      incoming.sessionId = anchor
    end
    local value = cjson.encode(incoming)
    redis.call('SET', KEYS[1], value, 'EX', ARGV[3])
    return value
  `, {
    keys: [`rt:${userId}:${deviceId}`, `staff:anchor:${userId}`],
    arguments: [JSON.stringify(session), String(Date.now()), String(ttlSeconds)],
  });
  return JSON.parse(raw);
}

async function saveRotatedRefreshSession(userId, deviceId, expectedToken, session, ttlSeconds, replacementAnchor = '') {
  if (!client) throw new Error("Redis client not initialized");
  const result = await client.eval(`
    local raw = redis.call('GET', KEYS[1])
    if not raw then return 0 end
    local current = cjson.decode(raw)
    if current.status == 'revoked' or current.refreshToken ~= ARGV[1] then return 0 end
    if ARGV[4] ~= '' and redis.call('GET', KEYS[2]) ~= ARGV[4] then return 0 end
    redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
    if ARGV[5] ~= '' then redis.call('SET', KEYS[2], ARGV[5], 'EX', ARGV[3]) end
    return 1
  `, {
    keys: [`rt:${userId}:${deviceId}`, `staff:anchor:${userId}`],
    arguments: [expectedToken, JSON.stringify(session), String(ttlSeconds), session.role === 'medical' ? session.sessionId : '', replacementAnchor],
  });
  if (result === 1 && replacementAnchor) await notifySessionRevocation([], userId);
  return result === 1;
}

let sessionRevocationHandler = null;
function setSessionRevocationHandler(handler) {
  sessionRevocationHandler = handler;
}
async function notifySessionRevocation(tokenIds, userId = null) {
  if (!sessionRevocationHandler || (!tokenIds.length && userId == null)) return;
  try {
    if (userId == null) await sessionRevocationHandler(tokenIds);
    else await sessionRevocationHandler(tokenIds, String(userId));
  } catch (error) { logger.error('Failed to disconnect revoked sockets:', error.message); }
}

async function revokeRefreshSession(userId, deviceId, expectedToken = null, deleteSession = false) {
  if (!client) throw new Error("Redis client not initialized");
  const tokenIds = await client.eval(`
    local raw = redis.call('GET', KEYS[1])
    if not raw or redis.call('TTL', KEYS[1]) <= 0 then return {} end
    local session = cjson.decode(raw)
    local now = tonumber(ARGV[1])
    if ARGV[3] ~= '' and session.refreshToken ~= ARGV[3] and session.prevToken ~= ARGV[3] then return {} end
    local result = {}
    local seen = {}
    local function blacklist(record)
      local expires = tonumber(record.expiresAt)
      if type(record.tokenId) == 'string' and expires and expires > now and not seen[record.tokenId] then
        redis.call('SET', ARGV[2] .. record.tokenId, '1', 'PX', math.ceil(expires - now))
        seen[record.tokenId] = true
        table.insert(result, record.tokenId)
      end
    end
    for _, record in ipairs(session.accessTokens or {}) do blacklist(record) end
    blacklist({tokenId=session.tokenId, expiresAt=session.accessTokenExp})
    session.status = 'revoked'
    session.updatedAt = now
    if ARGV[4] == '1' then redis.call('DEL', KEYS[1])
    else redis.call('SET', KEYS[1], cjson.encode(session), 'KEEPTTL') end
    return result
  `, {
    keys: [`rt:${userId}:${deviceId}`],
    arguments: [String(Date.now()), SESSION_BLACKLIST_TOKEN_PREFIX, expectedToken || '', deleteSession ? '1' : '0'],
  });
  await notifySessionRevocation(tokenIds);
  return tokenIds.map(tokenId => ({ tokenId, blacklisted: true }));
}

// -----------------------------------------------------//
// Generic Fail Limiter Helper 
// -----------------------------------------------------//


// ✅ Generic failure recorder
async function recordFailure(prefix, ip, failTtl, threshold, lockTtl) {
  const failKey = `${prefix}:fail:${ip}`;
  const attempts = await incrementExpiringCounter(failKey, failTtl);

  if (attempts >= threshold) {
    const lockKey = `${prefix}:lock:${ip}`;
    await client.set(lockKey, "1", { EX: lockTtl });
  }

  return attempts;
}

async function getFailures(prefix, ip) {
  const failKey = `${prefix}:fail:${ip}`;
  const val = await client.get(failKey);
  return Number(val) || 0;
}

async function isLocked(prefix, ip) {
  const lockKey = `${prefix}:lock:${ip}`;
  return (await client.exists(lockKey)) === 1;
}

async function clearFailures(prefix, ip) {
  const failKey = `${prefix}:fail:${ip}`;
  const lockKey = `${prefix}:lock:${ip}`;

  await client.del(failKey);
  await client.del(lockKey);

  return true;
}

// 
// Implementation of generic fail limiter
//
async function recordResetPwFailure(ip) {
  const failTtl = Number(process.env.RESET_PW_FAIL_TTL) || 300;
  const threshold = Number(process.env.RESET_PW_LOCK_THRESHOLD) || 10;
  const lockTtl = Number(process.env.RESET_PW_LOCK_TTL) || 1800;

  return recordFailure("resetpw", ip, failTtl, threshold, lockTtl);
}


async function isResetPwLocked(ip) {
  return isLocked("resetpw", ip);
}

async function getResetPwFailures(ip) {
  return getFailures("resetpw", ip);
}

async function clearResetPwFailures(ip) {
  return clearFailures("resetpw", ip);
}

// ---------// 

async function recordRefreshTokenFailure(ip) {
  const failTtl = Number(process.env.RT_FAIL_TTL) || 300;
  const threshold = Number(process.env.RT_LOCK_THRESHOLD) || 10;
  const lockTtl = Number(process.env.RT_LOCK_TTL) || 1800;

  return recordFailure("rt", ip, failTtl, threshold, lockTtl);
}

async function isRefreshTokenLocked(ip) {
  return isLocked("rt", ip);
}

async function getRefreshTokenFailures(ip) {
  return getFailures("rt", ip);
}

async function clearRefreshTokenFailures(ip) {
  return clearFailures("rt", ip);
}

// Media staging limiter (per user, not IP-based)

function positiveIntegerOrDefault(value, fallback) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

async function incrementMediaStagingCount(userId) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `media:staging:${userId}`;
  const maxFiles = positiveIntegerOrDefault(process.env.MEDIA_MAX_FILES_STAGING, 5);
  const ttl = positiveIntegerOrDefault(process.env.MEDIA_MAX_FILES_STAGING_EXP, 300);
  const allowed = await client.eval(`
    local count = tonumber(redis.call('GET', KEYS[1]) or '0')
    if count >= tonumber(ARGV[1]) then return 0 end
    redis.call('INCR', KEYS[1])
    if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
    return 1
  `, { keys: [key], arguments: [String(maxFiles), String(ttl)] });
  return allowed === 1;
}

async function decrementMediaStagingCount(userId) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `media:staging:${userId}`;

  return client.eval(`
    local count = tonumber(redis.call('GET', KEYS[1]) or '0')
    if count <= 1 then
      redis.call('DEL', KEYS[1])
      return 0
    end
    return redis.call('DECR', KEYS[1])
  `, { keys: [key], arguments: [] });
}

// ------------------------------------------------
// Admin Transfer Token Management
// ------------------------------------------------

const ADMIN_TRANSFER_EXPIRATION = 600; // 10 minutes

async function createAdminTransferSession(oldAdminId, newAdminId, verificationToken) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `admin:transfer:${verificationToken}`;
  const pendingKey = `admin:transfer:pending:${oldAdminId}`;
  const created = await client.eval(`
    if redis.call('EXISTS', KEYS[1]) == 1 or redis.call('EXISTS', KEYS[2]) == 1 then
      return 0
    end
    redis.call('HSET', KEYS[1], 'old_admin_id', ARGV[1], 'new_admin_id', ARGV[2], 'created_at', ARGV[3])
    redis.call('EXPIRE', KEYS[1], ARGV[4])
    redis.call('SET', KEYS[2], KEYS[1], 'EX', ARGV[4])
    return 1
  `, {
    keys: [key, pendingKey],
    arguments: [String(oldAdminId), String(newAdminId), String(Date.now()), String(ADMIN_TRANSFER_EXPIRATION)],
  });

  return Number(created) === 1 ? verificationToken : null;
}

async function getAdminTransferSession(verificationToken) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `admin:transfer:${verificationToken}`;
  const session = await client.hGetAll(key);

  if (!session || !session.old_admin_id) return null;

  return {
    oldAdminId: session.old_admin_id,
    newAdminId: session.new_admin_id,
    createdAt: parseInt(session.created_at, 10),
  };
}

async function consumeAdminTransferSession(verificationToken, oldAdminId, newAdminId) {
  if (!client) throw new Error("Redis client not initialized");

  const result = await client.eval(`
    local oldAdminId = redis.call('HGET', KEYS[1], 'old_admin_id')
    local newAdminId = redis.call('HGET', KEYS[1], 'new_admin_id')
    if oldAdminId ~= ARGV[1] or newAdminId ~= ARGV[2] then
      return 0
    end
    local result = redis.call('DEL', KEYS[1])
    local pendingKey = 'admin:transfer:pending:' .. oldAdminId
    if redis.call('GET', pendingKey) == KEYS[1] then redis.call('DEL', pendingKey) end
    return result
  `, {
    keys: [`admin:transfer:${verificationToken}`],
    arguments: [String(oldAdminId), String(newAdminId)],
  });

  return Number(result) === 1;
}

async function deleteAdminTransferSession(verificationToken) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `admin:transfer:${verificationToken}`;
  const deleted = await client.eval(`
    local oldAdminId = redis.call('HGET', KEYS[1], 'old_admin_id')
    if not oldAdminId then return 0 end
    local pendingKey = 'admin:transfer:pending:' .. oldAdminId
    if redis.call('GET', pendingKey) == KEYS[1] then redis.call('DEL', pendingKey) end
    return redis.call('DEL', KEYS[1])
  `, { keys: [key], arguments: [] });
  return Number(deleted) > 0;
}

// ------------------------------------------------
// Admin Transfer Rate Limiting
// ------------------------------------------------

const ADMIN_TRANSFER_COOLDOWN = Number(process.env.ADMIN_TRANSFER_COOLDOWN) || 300; // 5-minute cooldown between initiation attempts
const ADMIN_TRANSFER_PASSWORD_FAIL_TTL = Number(process.env.ADMIN_TRANSFER_PASSWORD_FAIL_TTL) || 3600; // 1 hour window for failures
const ADMIN_TRANSFER_PASSWORD_FAIL_THRESHOLD = Number(process.env.ADMIN_TRANSFER_PASSWORD_FAIL_THRESHOLD) || 3; // 3 failures before lockout
const ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT = Number(process.env.ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT) || 1800; // 30-minute lockout

/**
 * Record admin transfer initiation attempt and check cooldown
 * @param {number} adminId
 * @returns {Promise<{allowed: boolean, retryAfterSeconds: number}>}
 */
async function recordAdminTransferAttempt(adminId) {
  if (!client) throw new Error("Redis client not initialized");

  const key = `admin:transfer:attempt:${adminId}`;
  const acquired = await client.set(key, Date.now().toString(), { EX: ADMIN_TRANSFER_COOLDOWN, NX: true });

  if (!acquired) {
    const ttl = await client.ttl(key);
    return {
      allowed: false,
      retryAfterSeconds: ttl > 0 ? ttl : ADMIN_TRANSFER_COOLDOWN,
    };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Check if admin has an active pending transfer
 * Since the system enforces only ONE admin at a time, we only need to check
 * if ANY pending transfer exists (there can be at most one)
 * @param {number} adminId
 * @returns {Promise<{hasPending: boolean}>}
 */
async function getAdminActivePendingTransfer(adminId) {
  if (!client) throw new Error("Redis client not initialized");

  // Use KEYS for simple pattern match (safe here - max 1 key expected)
  // Since there's only ONE admin in the system, there can only be ONE pending transfer
  const pattern = `admin:transfer:*`;
  const keys = await client.keys(pattern);

  if (keys.length === 0) {
    return { hasPending: false };
  }

  // Find the transfer session hash (not attempt/pw keys)
  // Transfer sessions don't have colons after "admin:transfer:", but attempt/pw keys do
  for (const key of keys) {
    // Skip attempt and password-related keys
    if (key.includes(':attempt') || key.includes(':pw:')) {
      continue;
    }

    const session = await client.hGetAll(key);

    // Verify it belongs to this admin
    if (session && session.old_admin_id === adminId.toString()) {
      return { hasPending: true };
    }
  }

  return { hasPending: false };
}

/**
 * Record admin transfer password failure attempt
 * @param {number} adminId
 * @returns {Promise<{failures: number, locked: boolean, lockoutTTL: number}>}
 */
async function recordAdminTransferPasswordFailure(adminId) {
  if (!client) throw new Error("Redis client not initialized");

  const failKey = `admin:transfer:pw:fail:${adminId}`;
  const lockKey = `admin:transfer:pw:lock:${adminId}`;

  // Check if already locked out
  const locked = await client.exists(lockKey);
  if (locked) {
    const ttl = await client.ttl(lockKey);
    return {
      failures: ADMIN_TRANSFER_PASSWORD_FAIL_THRESHOLD,
      locked: true,
      lockoutTTL: ttl > 0 ? ttl : ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT,
    };
  }

  // Increment failure count
  const failures = await incrementExpiringCounter(failKey, ADMIN_TRANSFER_PASSWORD_FAIL_TTL);

  // Lock if threshold reached
  if (failures >= ADMIN_TRANSFER_PASSWORD_FAIL_THRESHOLD) {
    await client.set(lockKey, '1', { EX: ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT });
    return {
      failures,
      locked: true,
      lockoutTTL: ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT,
    };
  }

  return {
    failures,
    locked: false,
    lockoutTTL: 0,
  };
}

/**
 * Check if admin is locked out from transfer password attempts
 * @param {number} adminId
 * @returns {Promise<{locked: boolean, ttl: number}>}
 */
async function isAdminTransferPasswordLocked(adminId) {
  if (!client) throw new Error("Redis client not initialized");

  const lockKey = `admin:transfer:pw:lock:${adminId}`;
  const exists = await client.exists(lockKey);

  if (!exists) {
    return { locked: false, ttl: 0 };
  }

  const ttl = await client.ttl(lockKey);
  return { locked: true, ttl: ttl > 0 ? ttl : ADMIN_TRANSFER_PASSWORD_FAIL_LOCKOUT };
}

/**
 * Clear admin transfer password failures (after successful completion)
 * @param {number} adminId
 */
async function clearAdminTransferPasswordFailures(adminId) {
  if (!client) throw new Error("Redis client not initialized");

  const failKey = `admin:transfer:pw:fail:${adminId}`;
  const lockKey = `admin:transfer:pw:lock:${adminId}`;

  await client.del(failKey);
  await client.del(lockKey);
}

const LoginFailureMatrix = {
  patient: {
    prefix: "login:patient",
    failTtl: Number(process.env.PATIENT_LOGIN_FAIL_TTL) || 300,
    lockdownSeconds: Number(process.env.PATIENT_LOGIN_FAIL_LOCKDOWN_SECONDS) || 300,
    threshold: Number(process.env.PATIENT_FAILED_LOGIN_THRESHOLD) || 5,
  },
  medical: {
    prefix: "login:staff",
    failTtl: Number(process.env.STAFF_LOGIN_FAIL_TTL) || 300,
    lockdownSeconds: Number(process.env.STAFF_LOGIN_FAIL_LOCKDOWN_SECONDS) || 300,
    threshold: Number(process.env.STAFF_FAILED_LOGIN_THRESHOLD) || 5,
  },
};

// Failed password attempts before the next login requires a challenge.
const configuredRecaptchaThreshold = Number(process.env.RECAPTCHA_FAIL_ATTEMPT_THRESHOLD);
const RECAPTCHA_FAIL_THRESHOLD = Number.isSafeInteger(configuredRecaptchaThreshold) && configuredRecaptchaThreshold > 0
  ? configuredRecaptchaThreshold
  : 3;
const RECAPTCHA_FAILURE_TTL_SECONDS = 24 * 60 * 60;

async function incrementLoginFailure(email, portal, { captchaVerified = false } = {}) {
  if (!client) throw new Error("Redis client not initialized");
  if (!LoginFailureMatrix[portal]) throw new Error(`Unknown portal for login failure: ${portal}`);
  
  const { prefix, failTtl, threshold, lockdownSeconds } = LoginFailureMatrix[portal];
  const normalizedEmail = email.toLowerCase();
  const count = await incrementExpiringCounter(`${prefix}:fail:${normalizedEmail}`, failTtl);
  if (!captchaVerified) {
    const captchaKey = `${prefix}:captcha-fail:${normalizedEmail}`;
    const captchaCount = await incrementExpiringCounter(captchaKey, failTtl);
    if (captchaCount >= RECAPTCHA_FAIL_THRESHOLD) {
      await client.expire(captchaKey, Math.max(RECAPTCHA_FAILURE_TTL_SECONDS, lockdownSeconds + failTtl));
    }
  }

  if (count >= threshold) {
    await client.set(`${prefix}:lock:${normalizedEmail}`, "1", { EX: lockdownSeconds });
    logger.warn("Login failure threshold exceeded", { email, portal, count, threshold });
  }

  return count;
}

async function isLoginLocked(email, portal) {
  if (!client) throw new Error("Redis client not initialized");
  if (!LoginFailureMatrix[portal]) throw new Error(`Unknown portal for login lock: ${portal}`);
  const prefix = LoginFailureMatrix[portal].prefix;
  const lockKey = `${prefix}:lock:${email.toLowerCase()}`;

  const exists = await client.exists(lockKey);
  if (exists !== 1) return 0; // not locked

  const ttl = await client.ttl(lockKey);
  return ttl > 0 ? ttl : 0; // return remaining lockout time in seconds
}

// ── Adaptive reCAPTCHA ──────────────────────────────────────────────────
/**
 * Read the current consecutive-failure count for an email + portal.
 * Returns 0 when no failures are recorded (key absent or expired).
 */
async function getLoginFailureCount(email, portal) {
  if (!client) throw new Error("Redis client not initialized");
  if (!LoginFailureMatrix[portal]) throw new Error(`Unknown portal for failure count: ${portal}`);
  const prefix = LoginFailureMatrix[portal].prefix;
  const val = await client.get(`${prefix}:fail:${email.toLowerCase()}`);
  return val ? parseInt(val, 10) : 0;
}

/**
 * Whether the current failure count means the next request must include a
 * valid reCAPTCHA token.  Used by the login routes to decide whether to
 * enforce the captcha check.
 */
async function shouldRequireRecaptcha(email, portal) {
  if (!client) throw new Error("Redis client not initialized");
  if (!LoginFailureMatrix[portal]) throw new Error(`Unknown portal for CAPTCHA: ${portal}`);
  const { prefix } = LoginFailureMatrix[portal];
  const normalizedEmail = email.toLowerCase();
  const count = await client.get(`${prefix}:captcha-fail:${normalizedEmail}`);
  if (Number(count) >= RECAPTCHA_FAIL_THRESHOLD) return true;
  // Honor outstanding challenges created before the counters were separated.
  return (await client.exists(`${prefix}:captcha:${normalizedEmail}`)) === 1;
}

async function resetLoginCaptcha(email, portal) {
  if (!client) throw new Error("Redis client not initialized");
  const { prefix } = LoginFailureMatrix[portal];
  const normalizedEmail = email.toLowerCase();
  await client.del([`${prefix}:captcha-fail:${normalizedEmail}`, `${prefix}:captcha:${normalizedEmail}`]);
}

/**
 * Clear the failure counter after a fully-completed successful login.
 * Prevents stale counts from requiring captcha on the next login session.
 */
async function resetLoginFailures(email, portal) {
  if (!client) throw new Error("Redis client not initialized");
  if (!LoginFailureMatrix[portal]) return; // unknown portal — no-op
  const prefix = LoginFailureMatrix[portal].prefix;
  await client.del(`${prefix}:fail:${email.toLowerCase()}`);
  await resetLoginCaptcha(email, portal);
}

// ------------------------------------------------

/**
 * Returns the raw node-redis client instance.
 * Useful for calling .duplicate() when creating dedicated pub/sub clients
 * (e.g., for @socket.io/redis-adapter).
 * Throws if called before initRedis().
 *
 * @returns {import('redis').RedisClientType}
 */
function getClient() {
  if (!client) throw new Error('Redis client not initialized. Call initRedis() first.');
  return client;
}

/**
 * Track TOTP failures per verification key to prevent per-key brute-forcing.
 * Uses a counter key with TTL matching the verification session (default 15 min).
 *
 * @param {string} verificationKey - The random session token
 * @param {string} purpose - e.g. "2fa", "resetpassword"
 * @param {number} maxAttempts - Lock after this many failures (default 5)
 * @returns {Promise<boolean>} true if the limit has been reached (caller should block)
 */
async function recordTotpFailureForKey(verificationKey, purpose, maxAttempts = 5) {
  if (!client) throw new Error("Redis client not initialized");
  const key = `totp_fail:${purpose}:${verificationKey}`;
  const count = await incrementExpiringCounter(key, Number(process.env.VERIFICATION_SESSION_EXPIRATION) || 900);
  return count >= maxAttempts;
}

/**
 * Check if the per-key TOTP failure limit has already been reached.
 * @returns {Promise<boolean>} true if locked
 */
async function isTotpLockedForKey(verificationKey, purpose, maxAttempts = 5) {
  if (!client) throw new Error("Redis client not initialized");
  const key = `totp_fail:${purpose}:${verificationKey}`;
  const count = parseInt(await client.get(key) || "0", 10);
  return count >= maxAttempts;
}

module.exports = {
  redisConfig,
  initRedis,
  getClient,
  setKey,
  getKey,
  delKey,
  sAddKey,
  sMembersKey,
  sRemKey,
  sCardKey,
  rPushKey,
  lRangeKey,
  lTrimKey,
  lLenKey,
  lRangeDelKey,
  setOTP,
  verifyOTP,
  deleteOTP,
  rateLimitIP,
  rateLimitIPCount,
  getIPRateLimitTTL,
  rateLimitEmailCooldown,
  rateLimitEmailCooldownTTL,
  createPasswordResetResendToken,
  consumePasswordResetResendToken,
  deleteEmailCooldown,
  rateLimitEmailAttempts,
  deleteEmailAttempts,
  getOTPFailureCount,
  getOTPLockoutTTL,
  incrementLoginFailure,
  isLoginLocked,
  getLoginFailureCount,
  shouldRequireRecaptcha,
  resetLoginCaptcha,
  resetLoginFailures,

  createVerificationSession,
  getVerificationSession,
  updateConsentInSession,
  update2FAInSession,
  updateTotp2FAInSession,
  claimAdminTransferTotpStep,
  deleteVerificationSession,
  getUserIdFromVerificationSession,

  saveRefreshSession,
  getRefreshSession,
  revokeRefreshSession,
  saveRotatedRefreshSession,
  saveLoginSession,
  setSessionRevocationHandler,
  getSessionBlacklist,
  saveStaffAnchor,
  getStaffAnchor,
  listUserSessions,
  listUserSessionsWithMeta,
  scanAllRefreshSessionsWithMeta,
  scanAllRefreshSessions,
  deleteAllUserSessions,
  deleteStaffAnchor,

  recordResetPwFailure,
  getResetPwFailures,
  isResetPwLocked,
  clearResetPwFailures,

  recordRefreshTokenFailure,
  getRefreshTokenFailures,
  isRefreshTokenLocked,
  clearRefreshTokenFailures,

  incrementMediaStagingCount,
  decrementMediaStagingCount,

  createAdminTransferSession,
  getAdminTransferSession,
  consumeAdminTransferSession,
  deleteAdminTransferSession,

  recordAdminTransferAttempt,
  getAdminActivePendingTransfer,
  recordAdminTransferPasswordFailure,
  isAdminTransferPasswordLocked,
  clearAdminTransferPasswordFailures,

  recordTotpFailureForKey,
  isTotpLockedForKey,
};
