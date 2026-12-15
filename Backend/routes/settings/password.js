const express = require("express");
const router = express.Router();

const { jwtProtect } = require("../../config/middleware/jwtProtect.js");
const { ipRateLimiter } = require("../../config/middleware/ratelimiter.js");
const { findEmailByUserId } = require("../../config/query.js");
const { verifyPassword, hashPassword } = require("../../utils/security.js");
const { totpVerify, decryptTotpSecret, isTotpAvailable } = require("../../utils/totp.js");
const { verifyOTP, getOTPLockoutTTL,
        rateLimitEmailCooldown, rateLimitEmailAttempts,
        deleteAllUserSessions, deleteStaffAnchor, isTotpLockedForKey, recordTotpFailureForKey } = require("../../config/redis.js");
const { detectPortalFromSubdomain } = require("../../utils/portal.js");
const { enqueueSettingsOTP } = require("../../services/email/emailservice.js");
const query = require("../../config/query.js");
const logger = require("../../utils/logger.js");

const patientAuth = jwtProtect("patient");
const staffAuth = jwtProtect("medical");
function requirePortalAccount(req, res, next) {
  const authenticate = detectPortalFromSubdomain(req).toLowerCase() === "medical" ? staffAuth : patientAuth;
  return authenticate(req, res, next);
}

const validPassword = (value) => typeof value === "string" && value.length > 0;
const validCode = (value) => typeof value === "string" && /^\d{6}$/.test(value);
const attemptPurpose = "passwordChange";

async function verifyCurrentPassword(password, hash, userId) {
  if (validPassword(password) && hash && await verifyPassword(password, hash)) return true;
  await recordTotpFailureForKey(userId, attemptPurpose);
  logger.warn(`[SETTINGS] Password change rejected userId=${userId} reason=INVALID_CURRENT_PASSWORD`);
  return false;
}

function verificationLocked(res) {
  return res.status(429).json({ ok: false, error: "VERIFICATION_LOCKED", message: "Too many attempts. Please try again later." });
}

async function savePassword(userId, portal, credentials, password, method) {
  const hash = await hashPassword(password);
  const client = await query.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `UPDATE "UserCredentials" SET password_hash = $1 WHERE id = $2
       AND password_hash = $3 AND totp_enabled IS NOT DISTINCT FROM $4
       AND totp_secret IS NOT DISTINCT FROM $5 RETURNING id`,
      [hash, userId, credentials.password_hash, credentials.totp_enabled, credentials.totp_secret]
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return false;
    }
    const medical = portal === "medical";
    await query.setSystemAuditLog({
      client, eventType: "PASSWORD_CHANGE", action: "CHANGE_PASSWORD",
      actorId: userId, targetId: userId, actorType: medical ? "Staff" : "Patient",
      changedBy: medical ? "Medical" : "Patient", details: JSON.stringify({ verificationMethod: method }),
    });
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function revokeSessions(userId) {
  const results = await Promise.allSettled([deleteStaffAnchor(userId), deleteAllUserSessions(userId)]);
  const revoked = results.every(({ status }) => status === "fulfilled");
  if (!revoked) logger.error(`[SETTINGS] Password changed but session revocation incomplete userId=${userId}`);
  return revoked;
}


// ========================================
// POST /settings/password/change/otp/send
// Send email OTP to authorize a password change
// ========================================
router.post(
  "/change/otp/send",
  requirePortalAccount,
  ipRateLimiter("strictLimiter", "password-change-send"),
  async (req, res) => {
    const userId = req.user.id;
    const portal = detectPortalFromSubdomain(req).toLowerCase();

    try {
      if (await isTotpLockedForKey(userId, attemptPurpose)) return verificationLocked(res);
      const { rows } = await query.query('SELECT password_hash, totp_enabled FROM "UserCredentials" WHERE id = $1', [userId]);
      if (rows[0]?.totp_enabled) {
        return res.status(400).json({ ok: false, error: "TOTP_REQUIRED", message: "Use your authenticator code." });
      }
      if (!await verifyCurrentPassword(req.body?.currentPassword, rows[0]?.password_hash, userId)) {
        return res.status(400).json({ ok: false, error: "INVALID_CURRENT_PASSWORD", message: "Current password is incorrect." });
      }
      const email = await findEmailByUserId(userId);
      if (!email) {
        return res.status(404).json({ ok: false, error: "USER_NOT_FOUND", message: "User not found." });
      }

      const { rateLimitMatrix } = require("../../config/data/matrix.js");
      const profileName = portal === "patient" ? "PatientAuthentication" : "staffAuthentication";
      const profile = rateLimitMatrix[profileName];
      const cooldownSec = profile?.emailCooldown_2fa ?? 60;
      const maxAttempts = profile?.emailAttemptMax_2fa ?? 5;
      const penaltyCooldown = profile?.penaltyCooldown_resetpw ?? 900;

      const cooldownActive = await rateLimitEmailCooldown(email, portal, "settingsAction", cooldownSec);
      if (cooldownActive) {
        return res.status(429).json({ ok: false, error: "EMAIL_COOLDOWN_ACTIVE", message: "Please wait before requesting another code." });
      }

      const attemptsExceeded = await rateLimitEmailAttempts(email, portal, "settingsAction", maxAttempts, penaltyCooldown);
      if (attemptsExceeded) {
        return res.status(429).json({ ok: false, error: "EMAIL_ATTEMPT_LIMIT_REACHED", message: "Too many attempts. Please try again later." });
      }

      await enqueueSettingsOTP(email, portal);

      return res.status(200).json({ ok: true, message: "OTP sent to your email." });
    } catch (err) {
      logger.error(`[SETTINGS] Password change code delivery failed userId=${userId}`);
      return res.status(500).json({ ok: false, error: "OTP_SEND_FAILED", message: "Failed to send OTP. Please try again." });
    }
  }
);

// ========================================
// POST /settings/password/change
// Change password for authenticated user
//
// Body:
//   currentPassword  - user's existing password
//   newPassword      - desired new password (min 8 chars)
//   totpToken        - 6-digit TOTP code (required when TOTP is enabled)
//   emailOtp         - 6-digit email OTP (required when TOTP is not enabled)
// ========================================
router.post(
  "/change",
  requirePortalAccount,
  ipRateLimiter("strictLimiter", "password-change"),
  async (req, res) => {
    const userId = req.user.id;
    const portal = detectPortalFromSubdomain(req).toLowerCase();
    const { currentPassword, newPassword, totpToken, emailOtp } = req.body ?? {};

    // ── Input validation ──
    if (!validPassword(currentPassword) || !validPassword(newPassword)) {
      return res.status(400).json({
        ok: false,
        error: "MISSING_FIELDS",
        message: "Current password and new password are required.",
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        ok: false,
        error: "PASSWORD_TOO_SHORT",
        message: "New password must be at least 8 characters.",
      });
    }

    if (Buffer.byteLength(newPassword, "utf8") > 72) {
      return res.status(400).json({ ok: false, error: "PASSWORD_TOO_LONG", message: "New password exceeds the 72-byte limit." });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        ok: false,
        error: "SAME_PASSWORD",
        message: "New password must be different from the current password.",
      });
    }

    try {
      // ── Fetch user credentials ──
      const credResult = await query.query(
        `SELECT password_hash, totp_enabled, totp_secret FROM "UserCredentials" WHERE id = $1`,
        [userId]
      );

      if (credResult.rows.length === 0) {
        return res.status(404).json({ ok: false, error: "USER_NOT_FOUND", message: "User not found." });
      }

      const credentials = credResult.rows[0];
      if (await isTotpLockedForKey(userId, attemptPurpose)) return verificationLocked(res);
      if (!await verifyCurrentPassword(currentPassword, credentials.password_hash, userId)) {
        return res.status(400).json({ ok: false, error: "INVALID_CURRENT_PASSWORD", message: "Current password is incorrect." });
      }
      if (await verifyPassword(newPassword, credentials.password_hash)) {
        return res.status(400).json({ ok: false, error: "SAME_PASSWORD", message: "New password must be different from the current password." });
      }

      if (credentials.totp_enabled) {
        if (!isTotpAvailable()) {
          return res.status(503).json({ ok: false, error: "TOTP_UNAVAILABLE", message: "Authenticator verification is unavailable. Contact support." });
        }
        if (!validCode(totpToken) || emailOtp != null) {
          return res.status(400).json({ ok: false, error: "TOTP_REQUIRED", message: "A 6-digit authenticator code is required." });
        }
        if (!totpVerify(totpToken, decryptTotpSecret(credentials.totp_secret))) {
          await recordTotpFailureForKey(userId, attemptPurpose);
          logger.warn(`[SETTINGS] Password change rejected userId=${userId} reason=INVALID_TOTP_CODE`);
          return res.status(400).json({ ok: false, error: "INVALID_TOTP_CODE", message: "Invalid authenticator code. Please try again." });
        }
      } else {
        if (!validCode(emailOtp) || totpToken != null) {
          return res.status(400).json({ ok: false, error: "VERIFICATION_REQUIRED", message: "A 6-digit email code is required." });
        }
        const email = await findEmailByUserId(userId);
        const result = email && await verifyOTP(email, "settingsAction", emailOtp, portal);
        if (result === "LOCKED_OUT") {
          const ttl = await getOTPLockoutTTL(email, "settingsAction");
          return res.status(429).json({ ok: false, error: "OTP_LOCKED_OUT", message: "Too many invalid attempts. Please try again later.", retryAfterSeconds: ttl });
        }
        if (result !== true) {
          logger.warn(`[SETTINGS] Password change rejected userId=${userId} reason=INVALID_OTP`);
          return res.status(400).json({ ok: false, error: "INVALID_OTP", message: "The code is invalid or expired." });
        }
      }

      const saved = await savePassword(userId, portal, credentials, newPassword, credentials.totp_enabled ? "authenticator" : "email");
      if (!saved) {
        return res.status(409).json({ ok: false, error: "CREDENTIALS_CHANGED", message: "Your account credentials changed. Start again." });
      }
      const sessionsRevoked = await revokeSessions(userId);
      return res.status(200).json({ ok: true, sessionsRevoked, message: sessionsRevoked
        ? "Password changed successfully. Sign in again with your new password."
        : "Password changed successfully. Some existing sessions may still be active." });
    } catch (err) {
      logger.error(`[SETTINGS] Change password error userId=${userId}`);
      return res.status(500).json({
        ok: false,
        error: "CHANGE_PASSWORD_FAILED",
        message: "Failed to change password. Please try again.",
      });
    }
  }
);

module.exports = router;
