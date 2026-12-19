
const monitor = require('../status-monitor');
const nodemailer = require('nodemailer');
const { Worker } = require('bullmq');

const path = require('path');
const dotenv = require('dotenv');

const { buildEmailTemplate } = require('./emailservice.js');

const { initRedis, setOTP, createVerificationSession } = require('../../config/redis.js');
const { redis: redisConfig, smtp: smtpConfig } = require('../../config/config.js');
const logger = require('../../utils/logger.js');
const { detectPortalFromSubdomain } = require('../../utils/portal.js');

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
    logger.error('SMTP connection failed:', { error: error });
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
  const worker = new Worker('emailQueue', async job => {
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

      logger.debug('📧 Preparing to send email',  
        { jobName: job.name });
        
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
        } catch (redisErr) {
          logger.error(`⚠️ Email sent but failed to store OTP': ${redisErr.message}`);
        }
      }

      logger.debug('✅ Email sent', {
        messageId: info.messageId,
        to: emailDetails.to,
        subject: emailDetails.subject,
        });
      return { status: 'sent', id: info.messageId };
    } catch (error) {
      logger.error(`❌ Error sending email: ${error.message}`);
      throw error;
      }
    }, { connection: redisConfig }
  );


// -------------------- Worker Event Handlers --------------------

  monitor.start('Email worker', undefined, worker);
  worker.on('active', (job) => {
    logger.info(`🚀 Job ${job.id} started`, { name: job.name, data: job.data });
  });

  worker.on('completed', (job, result) => {
    monitor.record('Email');
    logger.info(`✅ Job ${job.id} completed`, { result });
  });

  worker.on('failed', (job, err) => {
    monitor.record('Email','DELIVERY_FAILURE');
    logger.error(`❌ Job ${job.id} failed: ${err.message}`, {
      stack: err.stack,
      name: job.name,
    });
  });

  worker.on('stalled', (job) => {
    logger.warn(`⚠️ Job ${job.id} stalled`, { name: job.name });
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
