# E-consultation integration

The automated chatbot uses a separate service from [staff Health Chat](health-chat.md). The [patient dashboard](../../mds-patient/src/pages/Dashboard.jsx) redirects the old `/e-consultation` screen to Health Chat. Both Express entry points mount the protected proxy under `/econsultation/chat` for their respective roles.

## Configure and test

1. Confirm the site approves the service, destination, data handling and support owner. Configure `CHATBOT_URL` and `CHATBOT_API_KEY` in the backend environment. Keep the service credential out of client bundles.
2. Inspect the [proxy](../../Backend/config/middleware/chatbotProxy.js) and portal mounts in [patient](../../Backend/server.js) and [staff](../../Backend/staff.js). Test authorized patient and staff routing separately. Check a denied request with a synthetic account.
3. Use a synthetic prompt without personal information. Verify streamed output through the actual reverse proxy, cancellation and reconnect behavior. Check the configured `CHATBOT_PROXY_TIMEOUT_MS` for non-streaming requests.
4. If configuration is missing the proxy can return 503. Check service reachability, configuration and proxy buffering before retrying. Keep prompt text out of diagnostic tickets.

If the integration is unavailable, direct users to the staffed channel or the clinic's approved contact procedure. A chatbot response is not evidence of a staff consultation, booking or prescription.
