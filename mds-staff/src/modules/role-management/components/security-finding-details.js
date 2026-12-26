export const securityFindingDetails = {
  "Admin bootstrap mode enabled": [
    "The Staff API allows its initial administrator setup workflow to transfer administrator privileges with reduced verification.",
    "Leaving bootstrap mode enabled weakens the verification required for administrator transfers.",
    "Remove ALLOW_BOOTSTRAP_ADMIN or set it to false, restart the Staff API, and confirm the finding clears. Review administrator transfer audit events if it was enabled unexpectedly."
  ],
  "Non-production runtime": [
    "A monitored process reports a runtime mode other than production.",
    "Development and test settings can enable behavior unsuitable for real accounts.",
    "If the service handles real accounts, set its runtime to production, restart it, and verify the new report."
  ],
  "Long access token lifetime": [
    "The configured access token lifetime exceeds the monitor’s one-hour threshold.",
    "A stolen token can remain usable longer.",
    "Shorten token lifetime according to the session policy and verify that refresh and revocation work."
  ],
  "Access token lifetime missing": [
    "The process has no explicit access token lifetime configured.",
    "Effective session durations may differ from the intended policy.",
    "Set an explicit lifetime and verify token expiration after restarting."
  ],
  "CORS reflects request origins": [
    "Test mode accepts requesting origins dynamically.",
    "Untrusted sites could gain cross-origin access where browser credential rules permit it.",
    "Use production mode for hosted services and restrict allowed origins to approved frontends."
  ],
  "OTP bypass active": [
    "The process reports that the test OTP bypass is enabled.",
    "A required verification step can be skipped.",
    "Disable the test bypass, restart the service, and verify that OTP is required."
  ],
  "CAPTCHA disabled": [
    "The API reports that CAPTCHA is disabled.",
    "Automated traffic can reach authentication flows with fewer checks.",
    "Configure CAPTCHA for the hosted environment and verify server-side validation."
  ],
  "CAPTCHA test mode active": [
    "The API is using test CAPTCHA behavior.",
    "Test settings can reduce protection against automated abuse.",
    "Disable CAPTCHA test mode and verify production challenge validation."
  ],
  "Broad trusted proxy range": [
    "The configured proxy trust range accepts all IPv4 or IPv6 addresses.",
    "Untrusted forwarding headers can affect client attribution and rate limits.",
    "Restrict trust to the reverse proxy addresses and verify that forwarded client IPs are handled correctly."
  ],
  "Missing signing configuration": [
    "The monitor found no signing secret configured.",
    "Session token issuance or validation may fail.",
    "Check the deployment secret reference, provision the required secret securely, and verify sign-in after restarting."
  ],
  "Email credentials missing": [
    "The email worker reports incomplete SMTP credentials.",
    "Sign-in messages and security notifications may fail to arrive.",
    "Restore the SMTP secret configuration and verify delivery with a test account."
  ],
  "Unusual authentication limit": [
    "The configured authentication request limit falls outside the expected range.",
    "A loose limit can permit more automated attempts, while a restrictive one can block legitimate sign-ins.",
    "Review the limit against expected traffic and verify its effective value after updating it."
  ],
  "Access rejections": [
    "The service rejected authentication or authorization requests.",
    "A rise can indicate suspicious activity, expired sessions, or incorrect permission changes.",
    "Correlate timestamps with sign-in and permission logs. Investigate unexpected patterns before changing access controls."
  ],
  "Rate limits reached": [
    "Requests exceeded a configured rate limit.",
    "Sustained throttling can affect legitimate users and may signal automation or faulty retries.",
    "Review traffic sources and client retry behavior. Fix excessive retries before considering a limit change."
  ],
  "Missing nosniff header": [
    "A monitored response lacked the expected nosniff header.",
    "Browsers may infer a content type and interpret some responses differently from what the server intended.",
    "Restore the header in middleware and verify the public response through the reverse proxy."
  ],
  "Stack trace in API response": [
    "The monitor observed a stack trace in a GraphQL response.",
    "Stack traces can reveal internal paths and implementation details.",
    "Return sanitized errors to clients and keep detailed diagnostics in restricted server logs."
  ],
  "Repeated unexpected exceptions": [
    "The module repeatedly encountered unhandled exceptions.",
    "Exceptions can interrupt normal processing and leave operations incomplete.",
    "Review restricted logs around the first occurrence, fix the failing path, and verify recovery."
  ],
  "Repeated server errors": [
    "The service returned repeated HTTP server errors.",
    "Users may lose access to affected operations while a dependency or application component is failing.",
    "Check recent deployments and dependency health, then verify recovery using a safe request."
  ],
  "Repeated GraphQL errors": [
    "The monitor observed repeated GraphQL execution failures.",
    "Part of a request may fail even when the HTTP response succeeds.",
    "Review resolver logs and dependency health, then verify that affected operations return complete results."
  ],
  "Checks unavailable": [
    "A monitored process has no fresh heartbeat.",
    "Security findings and service health can be incomplete while telemetry is missing.",
    "Check that the process is running and can write monitoring data, then confirm a fresh heartbeat."
  ],
  "Storage capacity or access warning": [
    "The media volume has low free space or an access problem.",
    "Uploads and application operations that depend on media storage can fail.",
    "Check capacity, mounts, and permissions. Follow retention policy when clearing space."
  ],
  "Overdue cleanup jobs": [
    "A scheduled cleanup is past its expected run time.",
    "Temporary records and notification data can remain longer than intended.",
    "Check scheduler health and job history, resolve the failure, and confirm the next run completes."
  ]
};
