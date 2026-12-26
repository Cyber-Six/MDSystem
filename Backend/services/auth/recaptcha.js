const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });

const logger = require('../../utils/logger.js');

function isRecaptchaRequired() {
  return Boolean(process.env.RECAPTCHA_SECRET_KEY?.trim()) &&
    !(process.env.NODE_ENV === 'test' && process.env.RECAPTCHA_TEST_MODE === 'true');
}

async function verifyRecaptcha(token) {
  const secret = process.env.RECAPTCHA_SECRET_KEY?.trim();
  if (!secret || typeof token !== 'string' || !token.trim()) return false;

  try {
    const fetch = require('node-fetch');
    const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token }),
      timeout: 5000,
      redirect: 'error',
    });
    if (!response.ok) return false;

    const data = await response.json();
    const hostnames = (process.env.RECAPTCHA_ALLOWED_HOSTNAMES || '')
      .toLowerCase().split(',').map(host => host.trim()).filter(Boolean);
    return data.success === true &&
      (!hostnames.length || hostnames.includes(String(data.hostname).toLowerCase()));
  } catch (err) {
    logger.error('reCAPTCHA verification error:', err);
    return false;
  }
}

module.exports = { isRecaptchaRequired, verifyRecaptcha };
