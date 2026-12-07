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
    'SMTP_USER', 'SMTP_PASS', 'TOTP_ENCRYPTION_KEY',
  ];
  if (value('NODE_ENV') !== 'test') required.push('CORS_ALLOWED_ORIGINS', 'SOCKET_CORS_ORIGIN');

  const missing = required.filter(name => !value(name).trim());
  if (missing.length) return `Set required values in .env: ${missing.join(', ')}`;
  if (!/^[a-fA-F0-9]{64}$/.test(value('TOTP_ENCRYPTION_KEY').trim())) {
    return 'TOTP_ENCRYPTION_KEY must be exactly 64 hexadecimal characters.';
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
