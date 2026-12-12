'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

function readEnvFile(filePath) {
  try {
    return parseEnv(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error('Could not read .env. Check the file and its permissions.');
  }
}

function runtimeEnvError(fileEnv, environment = process.env) {
  if (!fileEnv) return '.env file not found. Copy .env.example to .env and configure it.';

  const value = name => environment[name] ?? fileEnv[name] ?? '';
  const required = [
    'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'REDIS_PASSWORD',
    'JWT_SECRET', 'JWT_PATIENT_ACCESS_EXPIRATION', 'JWT_STAFF_ACCESS_EXPIRATION',
    'SMTP_USER', 'SMTP_PASS',
  ];
  if (value('NODE_ENV') !== 'test') required.push('CORS_ALLOWED_ORIGINS', 'SOCKET_CORS_ORIGIN');

  const missing = required.filter(name => !value(name).trim());
  if (missing.length) return `Set required values in .env: ${missing.join(', ')}`;
  const totpKey = value('TOTP_ENCRYPTION_KEY');
  if (totpKey && !/^[a-fA-F0-9]{64}$/.test(totpKey)) {
    return 'TOTP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.';
  }
  for (const name of ['JWT_PATIENT_ACCESS_EXPIRATION', 'JWT_STAFF_ACCESS_EXPIRATION', 'JWT_REFRESH_EXPIRATION']) {
    const setting = environment[name] ?? fileEnv[name];
    if (setting === undefined) continue;
    const seconds = Number(setting);
    if (!Number.isSafeInteger(seconds) || seconds <= 0) return name + ' must be a positive integer.';
  }
  if (value('GOOGLE_OAUTH_ENABLED') === 'true' && !value('GOOGLE_OAUTH_CLIENT_ID').trim()) {
    return 'Set GOOGLE_OAUTH_CLIENT_ID when explicitly enabling Google OAuth.';
  }
  const captchaSiteKey = value('RECAPTCHA_SITE_KEY').trim() || value('VITE_RECAPTCHA_SITE_KEY').trim();
  const captchaSecret = value('RECAPTCHA_SECRET_KEY').trim();
  if (captchaSecret && !captchaSiteKey) {
    return 'Set RECAPTCHA_SITE_KEY or VITE_RECAPTCHA_SITE_KEY when RECAPTCHA_SECRET_KEY is configured.';
  }
  if (captchaSiteKey && !captchaSecret) {
    return 'Set RECAPTCHA_SECRET_KEY when a reCAPTCHA site key is configured.';
  }
  return null;
}

if (require.main === module) {
  try {
    const error = runtimeEnvError(readEnvFile(path.resolve(process.cwd(), '.env')));
    if (error) throw new Error(error);
  } catch (error) {
    console.error(`Environment validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { readEnvFile, runtimeEnvError };
