'use strict';
const { isIP } = require('node:net');
const { readEnvFile, runtimeEnvError } = require('./check-env');

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !value.includes('*');
  } catch { return false; }
}

function proxy(value) {
  const [ip, bits, ...extra] = value.split('/');
  const version = isIP(ip);
  return version && !extra.length && (bits === undefined ||
    (/^[1-9]\d*$/.test(bits) && Number(bits) <= (version === 4 ? 32 : 128)));
}

function review(file, overrides = {}) {
  const errors = [], warnings = [];
  const issue = runtimeEnvError(file,overrides);
  if (issue) errors.push(issue);
  const env = {...file,...overrides};
  const list = key => (env[key] || '').split(',').map(v=>v.trim());
  if (env.NODE_ENV !== 'production') errors.push('NODE_ENV');
  for (const key of ['ALLOW_BOOTSTRAP_ADMIN','RECAPTCHA_TEST_MODE'])
    if (env[key] && env[key] !== 'false') errors.push(key);
  for (const key of ['CORS_ALLOWED_ORIGINS','SOCKET_CORS_ORIGIN'])
    if (!list(key).every(httpsOrigin)) errors.push(key);
  if (env.TRUSTED_PROXY_CIDRS && !list('TRUSTED_PROXY_CIDRS').every(proxy)) errors.push('TRUSTED_PROXY_CIDRS');
  for (const key of ['PATIENT_BIND_ADDRESS','STAFF_BIND_ADDRESS'])
    if (env[key] && !['127.0.0.1','::1'].includes(env[key])) errors.push(key);
  if (!/^[a-f0-9]{64}$/i.test(env.TOTP_ENCRYPTION_KEY || '')) errors.push('TOTP_ENCRYPTION_KEY');
  const seen = new Set();
  for (const key of ['JWT_SECRET','POSTGRES_PASSWORD','REDIS_PASSWORD','TOTP_ENCRYPTION_KEY','LOG_CORRELATION_KEY']) {
    const secret = (env[key] || '').trim();
    if (key === 'LOG_CORRELATION_KEY' && !secret && env.SECURITY_CORRELATION_ENABLED !== 'true') continue;
    if (secret.length < (key.endsWith('PASSWORD') ? 16 : 32) || new Set(secret).size < 6 ||
        /change[-_ ]?me|replace[-_ ]?me|placeholder/i.test(secret) || seen.has(secret)) errors.push(key);
    seen.add(secret);
  }
  if (/^(debug|trace|verbose|silly)$/i.test(env.LOG_LEVEL)) errors.push('LOG_LEVEL');
  if (env.SOC_TOKEN || env.SOC_DB_PASSWORD || env.SOC_ACTOR_KEY) errors.push('Move exporter credentials out of the app environment');
  if (!env.RECAPTCHA_SECRET_KEY) warnings.push('RECAPTCHA_SECRET_KEY absent');
  for (const key of ['JWT_PATIENT_ACCESS_EXPIRATION','JWT_STAFF_ACCESS_EXPIRATION'])
    if (Number(env[key]) > 3600) warnings.push(key+' exceeds one hour');
  return {errors:[...new Set(errors)], warnings};
}

if (require.main === module) {
  try {
    const result = review(readEnvFile(process.argv[2] || '.env'),process.env);
    for (const warning of result.warnings) console.warn('Review',warning);
    for (const error of result.errors) console.error('Blocked',error);
    if (result.errors.length) process.exitCode = 1;
    else console.log('Offline production settings passed. Verify effective deployment separately.');
  } catch {
    console.error('Cannot read production configuration.');
    process.exitCode = 1;
  }
}
module.exports = { review };
