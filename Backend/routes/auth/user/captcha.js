const express = require('express');
const { isRecaptchaRequired } = require('../../../services/auth/recaptcha.js');
const { portalBasedIpRateLimiter } = require('../../../config/middleware/ratelimiter.js');

const router = express.Router();

function getPublicSiteKey() {
  const siteKey = process.env.RECAPTCHA_SITE_KEY?.trim() || process.env.VITE_RECAPTCHA_SITE_KEY?.trim() || '';
  return /^[\w-]+$/.test(siteKey) ? siteKey : '';
}

router.get('/status', portalBasedIpRateLimiter('captcha-status'), (_req, res) => {
  const required = isRecaptchaRequired();
  const siteKey = required ? getPublicSiteKey() : '';
  return res.set('Cache-Control', 'no-store').json({ required, ...(siteKey ? { siteKey } : {}) });
});

router.get('/', portalBasedIpRateLimiter("captcha"), (req, res) => {
  const siteKey = getPublicSiteKey();
  if (!isRecaptchaRequired() || !siteKey) {
    return res.status(503).send('The security check is unavailable. Please contact support.');
  }

  res.set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'unsafe-none',
  });
  return res.type('html').send(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MDSystem security check</title>
</head>
<body>
<main>
<h1>MDSystem security check</h1>
<p>Complete the check to continue in MDSystem.</p>
<p id="status" role="status"></p>
<div class="g-recaptcha" data-sitekey="${siteKey}" data-callback="completeCheck"
  data-error-callback="checkFailed" data-expired-callback="checkFailed"></div>
<noscript>Enable JavaScript and reload this page to complete the check.</noscript>
</main>
<script>
function checkFailed() {
  document.getElementById('status').textContent = 'The check could not complete. Reload this page to try again.';
}
function completeCheck(token) {
  const params = new URLSearchParams(location.search);
  const origin = params.get('opener');
  if (origin && window.opener) {
    window.opener.postMessage({ type: 'mdsystem-recaptcha', token }, origin);
    return;
  }
  location.replace('mdsystem://recaptcha#token=' + encodeURIComponent(token));
}
</script>
<script src="https://www.google.com/recaptcha/api.js" async defer onerror="checkFailed()"></script>
</body>
</html>`);
});

module.exports = router;
