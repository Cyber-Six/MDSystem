const { Queue } = require('bullmq');
const xss = require('xss');
const { generateOTP } = require('../../utils/security.js');
const { redisConfig } = require('../../config/redis.js');
const logger = require('../../utils/logger.js');

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function getResetBaseUrl(envName, legacySubdomain) {
  const configured = process.env[envName]?.trim();
  if (configured) {
    const url = URL.canParse(configured) ? new URL(configured) : null;
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`Invalid ${envName}. Set it to the public HTTP(S) portal URL.`);
    }
    return new URL('/auth/password/reset-password/', url);
  }

  const legacyRoute = process.env.RESET_PASSWORD_DOMAIN_ROUTE?.trim();
  if (!legacyRoute || ['undefined', 'null'].includes(legacyRoute.toLowerCase())) {
    throw new Error(`Invalid or missing RESET_PASSWORD_DOMAIN_ROUTE. Set ${envName} to the public portal URL.`);
  }
  const legacyUrl = new URL(`https://${legacyRoute.replace(/^https?:\/\//i, '')}`);
  legacyUrl.hostname = `${legacySubdomain}.${legacyUrl.hostname.replace(/^(?:www|staff)\./i, '')}`;
  legacyUrl.pathname = `${legacyUrl.pathname.replace(/\/+$/, '')}/`;
  return legacyUrl;
}

const patientResetBaseUrl = getResetBaseUrl('VITE_PATIENT_BACKEND_URL', 'www');
const staffResetBaseUrl = getResetBaseUrl('VITE_STAFF_BACKEND_URL', 'staff');

// ✅ Email Verification Expiration
const EMAIL_VERIF_EXP_SECONDS = Number(process.env.EMAIL_VERIF_EXPIRATION) || 300;
const EMAIL_VERIF_EXP_MINUTES = Math.floor(EMAIL_VERIF_EXP_SECONDS / 60);

// ✅ Two-Factor Authentication Expiration
const EMAIL_2FA_EXP_SECONDS = Number(process.env.EMAIL_2FA_EXPIRATION) || 300;
const EMAIL_2FA_EXP_MINUTES = Math.floor(EMAIL_2FA_EXP_SECONDS / 60);

// ✅ Password Reset Expiration
const EMAIL_RESETPW_EXP_SECONDS = Number(process.env.EMAIL_PASSWD_RESET_EXPIRATION) || 900;
const EMAIL_RESETPW_EXP_MINUTES = Math.floor(EMAIL_RESETPW_EXP_SECONDS / 60);


const emailQueue = new Queue('emailQueue', { connection: redisConfig });
logger.info('✅ Email queue initialized');

// -------------------- Enqueue Helpers --------------------

async function enqueueEmail(to, subject, htmlContent) {
  const job = await emailQueue.add('sendEmail', { to, subject, htmlContent }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: false,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  return { jobId: job.id, position: waitingCount };
}

async function enqueueEmail2FA(userEmail, portal = "patient") {
  const otp = generateOTP();
  const job = await emailQueue.add('sendEmail2FA', { userEmail, data: { otp }, portal }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  return {
    jobId: job.id,
    position: waitingCount,
    expectedArrivalSeconds: waitingCount * (Number(process.env.EMAIL_DELAY) || 1),
    validitySeconds: Number(process.env.EMAIL_2FA_EXPIRATION) || 300,
  };
}

async function enqueueEmailVerification(userEmail, portal = "patient") {
  const otp = generateOTP();
  const job = await emailQueue.add('sendEmailVerification', { userEmail, data: { otp }, portal }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  return {
    jobId: job.id,
    position: waitingCount,
    expectedArrivalSeconds: waitingCount * (Number(process.env.EMAIL_DELAY) || 1),
    validitySeconds: Number(process.env.EMAIL_VERIF_EXPIRATION) || 300,
  };
}

async function enqueueSettingsOTP(userEmail, portal = "patient") {
  const otp = generateOTP();
  const job = await emailQueue.add('sendSettingsOTP', { userEmail, data: { otp }, portal }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  return {
    jobId: job.id,
    position: waitingCount,
    expectedArrivalSeconds: waitingCount * (Number(process.env.EMAIL_DELAY) || 1),
    validitySeconds: Number(process.env.EMAIL_2FA_EXPIRATION) || 300,
  };
}

async function enqueueResetPassword(userEmail, portal = "patient") {
  // Verification token is created by the worker just before sending
  const job = await emailQueue.add('sendPasswordResetLink', { userEmail, data: {}, portal }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  logger.debug(`Enqueued password reset email for ${userEmail} in portal ${portal}, job ID: ${job.id}`);
  return {
    jobId: job.id,
    position: waitingCount,
    expectedArrivalSeconds: waitingCount * (Number(process.env.EMAIL_DELAY) || 1),
    validitySeconds: Number(process.env.EMAIL_PASSWD_RESET_EXPIRATION) || 900,
  };
}

async function enqueueAdminTransferEmail(userEmail, verificationToken, newAdminEmail) {
  const job = await emailQueue.add('sendAdminTransferEmail', {
    userEmail,
    data: { verificationToken, newAdminEmail },
  }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  logger.debug(`Enqueued admin transfer email for ${userEmail}, job ID: ${job.id}`);
  return {
    jobId: job.id,
    position: waitingCount,
    expectedArrivalSeconds: waitingCount * (Number(process.env.EMAIL_DELAY) || 1),
    validitySeconds: 600, // 10 minutes
  };
}

/**
 * Enqueue a generic notification email for any system event.
 * All notification emails funnel through this single job name ('sendNotificationEmail').
 * Domain-specific wrappers (medicine requests, prescriptions, etc.) delegate here
 * so there is only one email template and one worker branch for all notifications.
 *
 * @param {string}  userEmail
 * @param {string}  title    - Email subject and heading
 * @param {string}  message  - Body text (may contain inline HTML)
 * @param {string}  [notes]  - Optional extra notes paragraph
 * @param {string}  [ctaText]
 * @param {string}  [ctaLink]
 */
async function enqueueNotificationEmail(userEmail, title, message, notes = null, ctaText = null, ctaLink = null) {
  const job = await emailQueue.add('sendNotificationEmail', {
    userEmail,
    data: { title, message, notes, ctaText, ctaLink },
  }, {
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
  });
  const waitingCount = await emailQueue.getWaitingCount();
  return { jobId: job.id, position: waitingCount };
}


// -------------------- Templates --------------------

function verificationCodeEmail(otp, title, purpose, expiresInMinutes, portal) {
  const expiry = `This code expires in ${expiresInMinutes} minutes.`;
  const ignore = "If you didn't request this, you can ignore this email.";
  const portalUrl = portal === 'patient' ? patientResetBaseUrl : staffResetBaseUrl;
  // The copy page reads the code locally. The fragment stays out of its HTTP request.
  const copyUrl = /^\d{6}$/.test(otp)
    ? new URL(`/auth/email/copy-code#${otp}`, portalUrl).href
    : null;

  return {
    textContent: `${title}\n\nYour MDSystem verification code is: ${otp}\n\nUse this code to ${purpose}. ${expiry}\n\n${ignore}`,
    htmlContent: `<!doctype html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <style>
        @media (prefers-color-scheme: dark) {
          .mds-card { background-color:#171a1b !important; border-color:#44494b !important; color:#f1f3f4 !important; }
          .mds-title { color:#b9ded8 !important; }
          .mds-code { background-color:#292f31 !important; color:#f1f3f4 !important; }
          .mds-note { color:#b8bfc1 !important; }
          .mds-action { background-color:#b9ded8 !important; color:#1b3737 !important; }
        }
      </style>
    </head>
    <body style="margin:0;padding:16px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" align="center"
        style="max-width:704px;margin:auto;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;">
        <tr><td class="mds-card" style="padding:28px 22px;border:1px solid #d8d8d8;border-radius:10px;background-color:#ffffff;color:#222222;">
          <h1 class="mds-title" style="margin:0 0 16px;color:#2f4f4f;font-size:22px;line-height:1.3;">${title}</h1>
          <p style="margin:0 0 16px;">Use this one-time password (OTP) to ${purpose}:</p>
          <table role="presentation" cellspacing="0" cellpadding="0" width="100%" style="margin:0 0 16px;">
            <tr><td align="center" style="padding-bottom:10px;">
              <strong class="mds-code" style="display:inline-block;padding:8px 20px;border-radius:6px;background-color:#eeeeee;font-size:26px;letter-spacing:5px;">${xss(String(otp), { whiteList: {} })}</strong>
            </td></tr>
            ${copyUrl ? `
            <tr><td align="center">
              <a class="mds-action" href="${copyUrl}" style="display:inline-block;padding:12px 20px;border-radius:6px;background-color:#2f4f4f;color:#ffffff;font-size:14px;line-height:20px;font-weight:bold;text-decoration:none;">Copy code</a>
            </td></tr>
            <tr><td align="center" class="mds-note" style="padding-top:6px;color:#5f6368;font-size:13px;">Opens MDSystem in your browser.</td></tr>` : ''}
          </table>
          <p style="margin:0 0 10px;">${expiry}</p>
          <p class="mds-note" style="margin:0;color:#5f6368;">${ignore}</p>
        </td></tr>
      </table>
    </body>
    </html>`,
  };
}

/**
 * Generic notification email wrapper.
 * All system notification emails are rendered through this single template.
 *
 * @param {object} options
 * @param {string}  options.title      - Heading shown in the email
 * @param {string}  options.message    - Body HTML/text (may contain inline <strong>, <span>, etc.)
 * @param {string}  [options.notes]    - Optional staff/extra notes paragraph
 * @param {string}  [options.ctaText]  - Call-to-action button label
 * @param {string}  [options.ctaLink]  - Call-to-action button URL
 */
function notificationTemplate({ title, message, notes, ctaText, ctaLink }) {
  // SECURITY: Sanitize all user-supplied fields to prevent stored XSS in emails
  const safeTitle   = xss(title   || '').trim();
  const safeMessage = xss(message || '').trim();
  const safeNotes   = notes   ? xss(notes)   : null;
  const safeCtaText = ctaText ? xss(ctaText) : null;
  // SECURITY: Only allow http/https URLs in CTA links to prevent javascript: injection
  const safeCtaLink = ctaLink && /^https?:\/\//i.test(ctaLink) ? xss(ctaLink) : null;

  const messageLines = safeMessage
    ? safeMessage
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
    : [];

  const messageHtml = messageLines.length > 0
    ? messageLines.map(line => `<p style="margin: 0 0 10px; line-height: 1.55;">${line}</p>`).join('')
    : '<p style="margin: 0 0 10px; line-height: 1.55;">You have a new notification.</p>';

  const heading = safeTitle || 'MDSystem Notification';

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #ddd; border-radius: 10px;">
      <h2 style="color:#2F4F4F; margin-top: 0; margin-bottom: 14px;">${heading}</h2>
      <div style="color:#1f2937;">${messageHtml}</div>
      ${safeNotes ? `<p><strong>Notes:</strong> ${safeNotes}</p>` : ''}
      ${safeCtaText && safeCtaLink
        ? `<div style="text-align:center; margin: 25px 0;">
             <a href="${safeCtaLink}" style="background:#2F4F4F; color:white; padding:12px 25px; text-decoration:none; border-radius:5px; font-weight:bold;">
               ${safeCtaText}
             </a>
           </div>`
        : ''}
      <p style="color:#888;">If you have questions, please contact the clinic directly.</p>
    </div>
  `;
}

function passwordResetTemplate(sessionToken, portal) {
  const baseUrl = portal === 'patient' ? patientResetBaseUrl : staffResetBaseUrl;
  const resetLink = new URL(encodeURIComponent(sessionToken), baseUrl).href;
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #ddd; border-radius: 10px;">
      <h2 style="color:#2F4F4F;">MDSystem Password Reset</h2>
      <p>You requested to reset your MDSystem account password.</p>
      <p>Click the button below to reset your password:</p>

      <div style="text-align:center; margin: 25px 0;">
        <a href="${resetLink}"
           style="background:#2F4F4F; color:white; padding:12px 25px; text-decoration:none; border-radius:5px; font-weight:bold;">
          Reset Password
        </a>
      </div>

      <p>If the button doesn't work, copy and paste the link below into your browser:</p>
      <p style="word-break: break-all; color:#2F4F4F;">${resetLink}</p>

      <p>This link will expire in ${EMAIL_RESETPW_EXP_MINUTES} minutes.</p>
      <p style="color:#888;">If you didn't request this, you can safely ignore this email.</p>
    </div>
  `;
}

function adminTransferTemplate(verificationToken, newAdminEmail) {
  const timestamp = new Date().toLocaleString('en-US', {
    timeZone: 'UTC',
    dateStyle: 'full',
    timeStyle: 'long'
  });

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 2px solid #dc3545; border-radius: 10px; background-color: #fff5f5;">
      <div style="background-color: #dc3545; color: white; padding: 15px; border-radius: 5px; margin-bottom: 20px;">
        <h2 style="margin: 0;">⚠️ Admin Privilege Transfer Request</h2>
      </div>

      <div style="background-color: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0;">
        <strong style="color: #856404;">CRITICAL SECURITY ACTION REQUIRED</strong>
      </div>

      <p><strong>Request initiated at:</strong> ${timestamp} (UTC)</p>
      <p>You have initiated a request to transfer admin privileges to:</p>
      <p style="font-size: 18px; font-weight: bold; color: #2F4F4F; text-align: center; padding: 10px; background-color: #f0f0f0; border-radius: 5px;">
        ${newAdminEmail}
      </p>

      <div style="background-color: #f8d7da; border: 1px solid #f5c6cb; padding: 15px; margin: 20px 0; border-radius: 5px;">
        <h3 style="color: #721c24; margin-top: 0;">⚠️ Warning: This action will:</h3>
        <ul style="color: #721c24;">
          <li><strong>Grant full administrative privileges</strong> to ${newAdminEmail}</li>
          <li><strong>Permanently remove YOUR admin privileges</strong></li>
          <li><strong>Cannot be undone</strong> without intervention from the new admin</li>
          <li><strong>Invalidate any pending transfer requests</strong></li>
        </ul>
      </div>

      <p style="margin-top: 30px;"><strong>To confirm this transfer, use the following verification token:</strong></p>

      <div style="text-align:center; margin: 25px 0;">
        <div style="font-size: 22px; font-weight: bold; letter-spacing: 4px; background:#2F4F4F; color: white; padding:15px 25px; border-radius:8px; font-family: 'Courier New', monospace;">
          ${verificationToken}
        </div>
      </div>

      <div style="background-color: #d1ecf1; border-left: 4px solid #17a2b8; padding: 15px; margin: 20px 0;">
        <p style="margin: 0; color: #0c5460;"><strong>Token Security:</strong></p>
        <ul style="color: #0c5460; margin-top: 10px;">
          <li>This token will <strong>expire in 10 minutes</strong></li>
          <li>Can only be used <strong>once</strong></li>
          <li>Only valid for this specific transfer request</li>
          <li>Do not share this token with anyone</li>
        </ul>
      </div>

      <div style="background-color: #f8f9fa; border: 1px solid #dee2e6; padding: 15px; margin: 20px 0; border-radius: 5px;">
        <p style="margin: 0; color: #495057;"><strong>🔒 Security Recommendations:</strong></p>
        <ul style="color: #495057; margin-top: 10px;">
          <li>Verify you initiated this request</li>
          <li>Confirm the recipient email address is correct</li>
          <li>Ensure the new admin has completed all required security training</li>
          <li>Document this transfer in your administrative records</li>
        </ul>
      </div>

      <p style="color:#dc3545; font-weight: bold; margin-top: 30px;">⚠️ If you did NOT initiate this transfer:</p>
      <ol style="color:#dc3545;">
        <li><strong>Do NOT use the verification token</strong></li>
        <li><strong>Secure your account immediately</strong> (change password, review active sessions)</li>
        <li><strong>Contact your system security team</strong></li>
        <li><strong>Report this as a potential security incident</strong></li>
      </ol>

      <hr style="border: none; border-top: 1px solid #dee2e6; margin: 30px 0;">

      <p style="color:#6c757d; font-size: 12px; text-align: center;">
        This is an automated security notification from MDSystem.<br>
        For security reasons, do not reply to this email.
      </p>
    </div>
  `;
}


// -------------------- Builder --------------------
function buildEmailTemplate(job_name, userEmail, data, portal = 'patient') {
  let subject;
  let htmlContent;
  let textContent;

  if (job_name === 'sendEmail2FA' || job_name === 'sendSettingsOTP') {
    subject = 'Your MDSystem 2FA Code';
    const purpose = job_name === 'sendSettingsOTP' ? 'confirm your account change' : 'complete your sign-in';
    ({ htmlContent, textContent } = verificationCodeEmail(data.otp, 'MDSystem Verification', purpose, EMAIL_2FA_EXP_MINUTES, portal));
  } else if (job_name === 'sendEmailVerification') {
    subject = 'Verify Your MDSystem Email Address';
    ({ htmlContent, textContent } = verificationCodeEmail(data.otp, 'MDSystem Email Verification', 'verify your email address', EMAIL_VERIF_EXP_MINUTES, portal));
  } else if (job_name === 'sendPasswordResetLink') {
    subject = 'Reset Your MDSystem Password';
    htmlContent = passwordResetTemplate(data.resetpwlink, portal);
  } else if (job_name === 'sendNotificationEmail') {
    subject = typeof data.title === 'string' && data.title.trim()
      ? data.title.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
      : 'MDSystem Notification';
    htmlContent = notificationTemplate({
      title: subject,
      message: data.message,
      notes: data.notes,
      ctaText: data.ctaText,
      ctaLink: data.ctaLink,
    });
  } else if (job_name === 'sendAdminTransferEmail') {
    subject = 'Admin Privilege Transfer Request';
    htmlContent = adminTransferTemplate(data.verificationToken, data.newAdminEmail);
  } else {
    subject = 'Your MDSystem OTP Verification';
    ({ htmlContent, textContent } = verificationCodeEmail(data.otp, 'MDSystem Email Verification', 'verify your email address', EMAIL_VERIF_EXP_MINUTES, portal));
  }

  return { to: userEmail, subject, htmlContent, ...(textContent && { textContent }) };
}

module.exports = {
  enqueueEmail,
  enqueueEmailVerification,
  enqueueEmail2FA,
  enqueueSettingsOTP,
  enqueueResetPassword,
  enqueueNotificationEmail,
  enqueueAdminTransferEmail,
  buildEmailTemplate,
  notificationTemplate,
};
