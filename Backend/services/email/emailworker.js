
const monitor = require('../status-monitor');
const nodemailer = require('nodemailer');
const { Worker } = require('bullmq');

const path = require('path');
const dotenv = require('dotenv');

const { buildEmailTemplate } = require('./emailservice.js');

const { initRedis, setOTP, createVerificationSession } = require('../../config/redis.js');
const { redis: redisConfig, smtp: smtpConfig } = require('../../config/config.js');
const logger = require('../../utils/logger.js');
const { emailContext } = require('../../utils/log-context');

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

// -------------------- SMTP Transporter --------------------
const transporter = nodemailer.createTransport({
  host: smtpConfig.host,
  port: smtpConfig.port,
  secure: smtpConfig.secure,
  auth: {
    user: smtpConfig.auth.user,
    pass: smtpConfig.auth.pass,
  },
});

transporter.verify((error) => {
  monitor.record('SMTP',error ? 'CONNECTION_FAILURE' : 'OK');
  if (error) {
    logger.error('smtp.connection_failed');
  } else {
    logger.info('✅ SMTP server is ready to take messages');
  }
});

// -------------------- Utility: Sleep --------------------
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// -------------------- Worker --------------------
(async () => {

  // Initialize the global redis client for OTP helpers
  await initRedis();

  // BullMQ uses its own connection object
  const worker = new Worker('emailQueue', job => emailContext(job, async () => {
    await sleep(Number(process.env.EMAIL_DELAY) || 1000);

    try {
      const { userEmail, data, portal, to, subject, htmlContent } = job.data;
      // ✅ Use buildEmailTemplate for OTP jobs
      let emailDetails;

      if (job.name === 'sendPasswordResetLink') {
        const resetpwlink = await createVerificationSession(userEmail, 'resetpassword', portal);
        emailDetails = buildEmailTemplate(job.name, userEmail, { resetpwlink }, portal);
      } else if (job.name === 'sendEmailVerification' || job.name === 'sendEmail2FA' || job.name === 'sendSettingsOTP') {
        emailDetails = buildEmailTemplate(job.name, userEmail, data, portal);
      } else if (job.name === 'sendNotificationEmail') {
        emailDetails = buildEmailTemplate(job.name, userEmail, data);
      } else if (job.name === 'sendAdminTransferEmail') {
        // Admin transfer email - uses userEmail instead of generic 'to'
        emailDetails = buildEmailTemplate(job.name, userEmail, data);
      } else if (job.name === 'sendEmail') {
        emailDetails = { to, subject, htmlContent };
      }

      logger.debug('email.sending');

      const submitted = performance.now();
      const info = await transporter.sendMail({
        from: { name: 'MDSystem', address: process.env.SMTP_USER },
        to: emailDetails.to,
        subject: emailDetails.subject,
        html: emailDetails.htmlContent,
        ...(emailDetails.textContent && { text: emailDetails.textContent }),
      });
      monitor.record('SMTP','OK',performance.now()-submitted);

      // ✅ Store OTP only after successful send (for OTP jobs)
      if (job.name === 'sendEmailVerification' || job.name === 'sendEmail2FA' || job.name === 'sendSettingsOTP') {
        try {
          const codeMap = {
            'sendEmailVerification': 'emailVerification',
            'sendEmail2FA': 'email2FA',
            'sendSettingsOTP': 'settingsAction',
          };

          await setOTP(userEmail, data.otp, codeMap[job.name], portal);
        } catch {
          logger.error('email.otp_storage_failed');
        }
      }

      logger.debug('email.sent');
      return { status: 'sent', id: info.messageId };
    } catch (error) {
      logger.error('email.send_failed');
      throw error;
    }
    }), { connection: redisConfig }
  );


// -------------------- Worker Event Handlers --------------------

  monitor.start('Email worker', undefined, worker);
  worker.on('active', (job) => {
    emailContext(job, () => logger.info('email.started'));
  });

  worker.on('completed', job => {
    monitor.record('Email');
    emailContext(job, () => logger.info('email.completed'));
  });

  worker.on('failed', job => {
    monitor.record('Email','DELIVERY_FAILURE');
    emailContext(job, () => logger.error('email.failed'));
  });

  worker.on('stalled', jobId => {
    emailContext({ id: jobId }, () => logger.warn('email.stalled'));
  });

  // -------------------- Graceful Shutdown --------------------
  process.on('SIGINT', async () => {
    logger.info('Shutting down worker...');
    await worker.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    logger.info('Shutting down worker...');
    await worker.close();
    process.exit(0);
  });
})();
