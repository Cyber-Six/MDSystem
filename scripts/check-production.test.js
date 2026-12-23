const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { review } = require('./check-production');
const key = () => randomBytes(32).toString('hex');
const valid = { NODE_ENV:'production',POSTGRES_DB:'test',POSTGRES_USER:'test',POSTGRES_PASSWORD:key(),
  REDIS_PASSWORD:key(),JWT_SECRET:key(),TOTP_ENCRYPTION_KEY:key(),SMTP_USER:'test',SMTP_PASS:key(),
  JWT_PATIENT_ACCESS_EXPIRATION:'900',JWT_STAFF_ACCESS_EXPIRATION:'900',
  CORS_ALLOWED_ORIGINS:'https://test.invalid',SOCKET_CORS_ORIGIN:'https://test.invalid',
  TRUSTED_PROXY_CIDRS:'127.0.0.1,::1/128' };
test('accepts explicit origins and independent settings',()=>{
  assert.deepEqual(review(valid).errors,[]);
  assert.ok(review(null).errors.length);
});
test('fails closed without echoing values',()=>{
  const overrides = { JWT_SECRET:valid.REDIS_PASSWORD,ALLOW_BOOTSTRAP_ADMIN:'true',
    SECURITY_CORRELATION_ENABLED:'true',TRUSTED_PROXY_CIDRS:'::/0',SOCKET_CORS_ORIGIN:'*',
    CORS_ALLOWED_ORIGINS:'https://test.invalid/path',STAFF_BIND_ADDRESS:'0.0.0.0',
    LOG_LEVEL:'debug',RECAPTCHA_TEST_MODE:'true',SOC_TOKEN:key() };
  const result = review(valid,overrides);
  assert.equal(result.errors.length,10);
  assert(result.errors.includes('LOG_CORRELATION_KEY'));
  for (const secret of [valid.REDIS_PASSWORD,overrides.SOC_TOKEN,valid.SMTP_PASS])
    assert(!JSON.stringify(result).includes(secret));
});
