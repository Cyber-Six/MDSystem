# Google OAuth and reCAPTCHA

This guide describes the current Google sign-in and reCAPTCHA integration for the patient web, staff web, and mobile clients.

## Google OAuth

The web clients read `VITE_GOOGLE_CLIENT_ID`; the login UI also checks `VITE_GOOGLE_OAUTH_ENABLED` and requires a client ID before showing Google sign-in. The backend reads `GOOGLE_OAUTH_ENABLED` and `GOOGLE_OAUTH_CLIENT_ID`. The OAuth route is `POST /auth/oauth/google` on both portal servers.

The client sends a Google ID-token credential. The backend verifies the token signature and audience, requires a verified `@tip.edu.ph` address, and requires the hosted-domain claim to be `tip.edu.ph`. OAuth does not create a new account; it authenticates an existing account and continues the application's verification flow. Set `GOOGLE_OAUTH_ENABLED=false` to disable the backend endpoint.

## reCAPTCHA

MDSystem uses reCAPTCHA v2 checkbox challenges with Google's audio alternative. The backend verifies each token with Google before it handles the protected action. Google tokens expire after two minutes and are single use.

- Password sign-in asks for a challenge after repeated failures for the same email and portal. Set the threshold with `RECAPTCHA_FAIL_ATTEMPT_THRESHOLD` (default 3). Solving the challenge clears the CAPTCHA counter. Another challenge requires a fresh set of failures. The separate password lockout counter still counts every failed password attempt.
- Registration email-code requests and resends require a challenge, as do forgot-password email requests.
- Both web portals show the forgot-password checkbox when the backend requires a challenge and a public site key is available. A completed check allows one resend for the same email and portal after the countdown. The resend permission expires five minutes after the cooldown. Further requests require a fresh challenge.
- Google sign-in, TOTP and email code entry, and opening or submitting an emailed password reset link have no additional challenge.

Set `RECAPTCHA_SECRET_KEY` in the backend environment and `VITE_RECAPTCHA_SITE_KEY` when building both web portals. Set the same public site key as `RECAPTCHA_SITE_KEY` in the patient backend environment for the mobile challenge page. Include each portal and the patient API hostname in Google's key domain settings. If using `RECAPTCHA_ALLOWED_HOSTNAMES`, supply the same permitted hostnames as a comma-separated list.

Registration and password reset also read the public site key from `/auth/captcha/status`. To supply the key at runtime, set `RECAPTCHA_SITE_KEY` on the backend that serves the form. The web bundle's site key is the fallback.

Mobile opens the challenge in the system browser on iOS and Android and in a popup on Expo web. Update existing mobile builds before enabling the server key. Remove the retired mobile shared-secret settings from the deployment environment.

With a blank server key, authentication continues with rate limits and without reCAPTCHA enforcement. The disposable test stack can use `RECAPTCHA_TEST_MODE=true` only with `NODE_ENV=test`.

## Configuration locations

- Backend variables and deployment values: root `.env.example` and `Backend/config/config.js`.
- Web build-time values: `mds-patient/.env` and `mds-staff/.env`, read by their Vite configurations.
- Mobile public values: `mds-mobile/.env`, read by `mds-mobile/src/config/authFeatures.ts` and `app.config.js`.

Never commit real environment files. Do not place backend OAuth or reCAPTCHA secret keys in `VITE_*` or `EXPO_PUBLIC_*` variables.

## Code locations

- Google ID token verification: `Backend/services/auth/google-oauth.js`.
- reCAPTCHA verification: `Backend/services/auth/recaptcha.js`.
- OAuth route: `Backend/routes/auth/oauth/google.js`.
- Web login configuration: `mds-patient/src/modules/auth/` and `mds-staff/src/modules/auth/`.
- Mobile auth feature flags: `mds-mobile/src/config/authFeatures.ts`.
