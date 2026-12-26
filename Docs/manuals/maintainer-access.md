# Sign-in and permission failures

## Separate identity from service health

Ask which portal, sign-in method and step failed. Record the time and sanitized error. Verify the affected portal with a permitted synthetic account. Never request a user's password, session token, verification code or authenticator setup screen.

- One patient can sign in but cannot book. Ask the administrator to check account status, record approval and eligibility. Confirm that another permitted account can reach the service.
- One staff action returns 403. Check the exact action name, branch, protected-patient rules, assignment and record state with the administrator. Opening a menu does not guarantee permission to write.
- Several users receive 401 or are repeatedly signed out. Compare the active API origins, time synchronization, Redis availability, recent configuration changes and session revocation history. Verify portal-specific refresh and logout with a test account.
- HTTP 429. Check whether the client is repeatedly retrying and whether proxy configuration groups many users under one address. Respect the cooldown and investigate the cause.

## Verification and external sign-in

For missing email codes, trace the email worker. For authenticator failures affecting multiple accounts after deployment, check host time and continuity of the configured encryption material with the authorized custodian. Do not generate replacement keys as a diagnostic step.

For Google sign-in and reCAPTCHA, compare the published frontend settings, approved origins and provider configuration. A frontend built for another host may require a corrected build. Confirm provider ownership before changing registrations.

## Verify the fix

Use the affected sign-in path with synthetic users. Check a normal login, denied action, allowed action, refresh, logout and access after revocation. Verify web and mobile independently when both were affected. Escalate unexplained authorization changes to security.

See [account lifecycle](../features/accounts.md), [provider settings](../security/authentication-integrations.md) and [administrator responsibilities](admin-authority.md).

## Screen guide · Separate login from authorization

![Staff web / isolated test account](../assets/screenshots/staff/annotated/staff-login.png)

1 Verify the portal and institutional account. 2 Let the tester enter their own password privately. 3 Sign in. Keep credentials and verification out of the evidence.

![Ask the administrator to inspect Staff Accounts](../assets/screenshots/admin/annotated/assignment.png)

1 Check branch. 2 Verify role, action and scope. 3 Inspect suspension state without changing it. Test an allowed and denied operation after an authorized fix.
