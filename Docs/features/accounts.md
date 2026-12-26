# Account lifecycle and sign-in

The [patient server](../../Backend/server.js) exposes self-registration and push-token registration. Staff sign in through the [staff server](../../Backend/staff.js). Provision staff through authorized management workflows. A patient registration does not establish medical access.

## Trace the session

1. Check the [registration handler](../../Backend/routes/auth/user/register.js), consent routes and [Google and reCAPTCHA settings](../security/authentication-integrations.md). Check that the client uses the correct portal origin.
2. The [login handler](../../Backend/routes/auth/user/login.js) handles `POST /auth/login` and `POST /auth/login/complete`. Follow the challenge the server returns. Use [two-factor authentication](../security/two-factor-authentication.md) for enrollment and verification routes. Never log the verification material.
3. The [JWT handlers](../../Backend/routes/auth/jwt/) cover refresh and logout. [Request middleware](../../Backend/config/middleware/jwtProtect.js) checks the expected role. Individual operations may also require active credentials, branch access, patient ownership or granular grants.
4. Check the patient intake and approval state separately from sign-in. A user can need [initial intake or revisions](patient-emr.md) before ordinary services become available.
5. For a forgotten password use the recovery flow under `/auth/password`. For an authenticated change use [settings password routes](../../Backend/routes/settings/password.js) under `/settings/password`. Test expired verification, a reused challenge, a cancelled flow and a revoked session with synthetic accounts.

## Handoff tests

Test web and mobile recovery, a blocked account, an interrupted verification and logout followed by opening a protected screen. For staff, test branch changes and administrative revocation across both HTTP and Socket.IO. Check that no previous user's notices appear after account switching. See [site checks](../turnover/site-verification.md).
