const express = require("express");
const router = express.Router();

const { ipRateLimiter } = require('../../../config/middleware/ratelimiter.js');
const logger = require('../../../utils/logger.js');
const { isValidEmail, validatePassword } = require('../../../utils/validator.js');
const { detectPortalFromSubdomain } = require('../../../utils/portal.js');
const { withStaffAudit } = require('../../../services/staff-audit');
const { withPatientAudit } = require('../../../services/patient-audit');
const { rateLimitEmailCooldown, rateLimitEmailAttempts, rateLimitEmailCooldownTTL,
  createPasswordResetResendToken, consumePasswordResetResendToken,
  deleteVerificationSession, getVerificationSession, deleteAllUserSessions, deleteStaffAnchor,
  recordResetPwFailure, clearResetPwFailures, isResetPwLocked } = require('../../../config/redis.js');
const { rateLimitMatrix } = require('../../../config/data/matrix.js');
const query = require('../../../config/query.js');
const { enqueueResetPassword } = require('../../../services/email/emailservice.js');
const { isRecaptchaRequired, verifyRecaptcha } = require('../../../services/auth/recaptcha.js');
const { delayRandom } = require('../../../utils/security.js');

router.post("/forget-password", ipRateLimiter("strictLimiter", "password-reset-send"), async (req, res) => {
  const ip = req.ip;
  try {

    // ✅ 0. Check if this IP is locked from resetpw attempts
    if (await isResetPwLocked(ip)) {
      await delayRandom(200, 500);
      return res.status(429).set("Retry-After", 3).json({
        error: "LOCKED_OUT",
        message: "Too many invalid attempts. Try again later."
      });
    }

    const { email, recaptchaToken, resendToken } = req.body;

    // ✅ 1. Required fields
    if (!email) {
      await delayRandom(200, 500);
      await recordResetPwFailure(ip);
      return res.status(400).json({
        error: "MISSING_FIELDS",
        message: "Email is required."
      });
    }

    // ✅ 2. Institutional email validation
    if (!isValidEmail(email)) {
      await delayRandom(200, 500);
      await recordResetPwFailure(ip);
      return res.status(400).json({
        error: "INVALID_INSTITUTION_EMAIL",
        message: "Email must follow TIP institutional format."
      });
    }

    const portal = detectPortalFromSubdomain(req).toLowerCase();
    const profileName = portal === "patient" ? "PatientAuthentication" : "staffAuthentication";
    const profile = rateLimitMatrix[profileName];
    const purpose = "resetpw";
    const cooldownResponse = ttl => res.status(429).json({
      error: "EMAIL_COOLDOWN_ACTIVE",
      message: `Too many attempts. Please try again in ${ttl} seconds.`,
      retryAfterSeconds: ttl
    });

    let challengeVerified = false;
    if (isRecaptchaRequired()) {
      if (recaptchaToken) {
        challengeVerified = await verifyRecaptcha(recaptchaToken);
        if (!challengeVerified) {
          return res.status(400).json({ error: 'INVALID_RECAPTCHA', message: 'The security check failed. Please try again.' });
        }
      } else {
        const resendStatus = await consumePasswordResetResendToken(email, portal, resendToken);
        if (resendStatus > 0) return cooldownResponse(resendStatus);
        if (resendStatus !== 0) {
          return res.status(400).json({ error: 'RECAPTCHA_REQUIRED', message: 'Complete the security check to request a reset link.' });
        }
      }
    }

    // ✅ 3. Rate limiting
    const cooldownActive = await rateLimitEmailCooldown(email, portal, purpose, profile.emailCooldown_resetpw);
    if (cooldownActive) {
      const ttl = await rateLimitEmailCooldownTTL(email, portal, purpose);
      return cooldownResponse(ttl);
    }

    const attemptsExceeded = await rateLimitEmailAttempts(
      email, portal, purpose,
      profile.emailAttemptMax_resetpw,
      profile.penaltyCooldown_resetpw );

    if (attemptsExceeded) {
      await delayRandom(200, 500);
      return res.status(429).json({
        error: "EMAIL_ATTEMPT_LIMIT_REACHED",
        message: "Too many attempts. Please try again later."
      });
    }

    // ✅ 4. Check if user exists
    await clearResetPwFailures(ip);

    const existing = await query.findUserByEmail(email);
    if (existing) await enqueueResetPassword(email, portal);

    // A solved challenge allows one resend within five minutes after the cooldown.
    const nextResendToken = challengeVerified
      ? await createPasswordResetResendToken(email, portal, profile.emailCooldown_resetpw + 300)
      : undefined;
    const retryAfterSeconds = await rateLimitEmailCooldownTTL(email, portal, purpose);
    return res.status(200).set("Cache-Control", "no-store").json({
      ok: true,
      message: "If your account is eligible, a reset link will arrive by email.",
      retryAfterSeconds,
      resendToken: nextResendToken
    });

  } catch (err) {
    logger.error("Password change request error:", err);
    return res.status(500).json({
      error: "SERVER_ERROR",
      message: "An unexpected error occurred."
    });
  }
});

router.get("/reset-password/check/:verificationKey", ipRateLimiter("strictLimiter", "password-reset-check"), async (req, res) => {
  try {
    const { verificationKey } = req.params;
    const purpose = "resetpassword";

    const session = await getVerificationSession(verificationKey, purpose);
    if (!session || !session.user_id) {
      return res.status(400).json({
        error: "INVALID_OR_EXPIRED_KEY",
        message: "The verification key is invalid or has expired."
      });
    }

    return res.status(200).json({
      ok: true,
    });
  } catch (err) {
    logger.error("Reset password check error:", err);
    return res.status(500).json({ error: "SERVER_ERROR", message: "An unexpected error occurred." });
  }
});

router.post("/reset-password/:verificationKey", ipRateLimiter("strictLimiter", "password-reset"), async (req, res) => {
  try {
    const { newPassword } = req.body;
    const verificationKey = req.params.verificationKey;
    const purpose = "resetpassword";
    const ip = req.ip;

    // ✅ 1. Required fields
    if (!verificationKey || !newPassword) {
      await delayRandom(200, 500);
      return res.status(400).json({
        error: "MISSING_FIELDS",
        message: "Verification key and new password are required."
      });
    }

    if (!validatePassword(newPassword)) {
      await delayRandom(200, 500);
      return res.status(400).json({
        error: "INVALID_PASSWORD",
        message: "Password must be 8–64 characters long."
      });
    }

    // ✅ 2. Check if IP is locked out
    if (await isResetPwLocked(ip)) {
      await delayRandom(200, 500);
      return res.status(429).json({
        error: "LOCKED_OUT",
        message: "Too many invalid attempts. Try again later."
      });
    }

    // ✅ 3. Fetch full session to check TOTP requirement
    const session = await getVerificationSession(verificationKey, purpose);

    if (!session || !session.user_id) {
      await recordResetPwFailure(ip);
      await delayRandom(200, 500);
      return res.status(400).json({
        error: "INVALID_OR_EXPIRED_KEY",
        message: "The verification key is invalid or has expired."
      });
    }

    const userId = session.user_id;

    if (!(await deleteVerificationSession(verificationKey, purpose))) {
      return res.status(400).json({ error: "INVALID_OR_EXPIRED_KEY", message: "The verification key is invalid or has expired." });
    }
    if (session.account_type === 'patient') {
      await withPatientAudit(userId, 'PASSWORD_CHANGE', 'RESET_PASSWORD', async (client) => ({
        result: await query.updateUserPasswordById(userId, newPassword, client),
        details: {},
      }));
    } else {
      await withStaffAudit(userId, 'PASSWORD_CHANGE', 'RESET_PASSWORD', async (client) => ({
        result: await query.updateUserPasswordById(userId, newPassword, client),
        details: {},
      }));
    }
    await Promise.all([deleteAllUserSessions(userId), deleteStaffAnchor(userId)]);

    // ✅ 7. Clear IP failures on success
    await clearResetPwFailures(ip);

    return res.status(200).json({
      ok: true,
      message: "Password has been reset successfully."
    });

  } catch (err) {
    logger.error("Reset password verification error:", err);
    return res.status(500).json({
      error: "SERVER_ERROR",
      message: "An unexpected error occurred."
    });
  }
});



module.exports = router;
