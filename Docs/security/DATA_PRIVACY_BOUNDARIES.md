# Privacy boundary

The exporter constructs a new object using fixed labels. Exclude names, contact details, email addresses, raw user and patient identifiers, target IDs, credentials, tokens, IP addresses, user agents, headers, clinical fields, search values, chat, filenames, attachments, notes, rating values and exception messages. Never forward a database dump or raw application logs to fill a missing event.

The worker can read internal actor IDs and audit action labels through the projection. Restrict that role and its network access. It can acknowledge or delete pending signals. The receiver gets only the [wire fields](SECURITY_EVENT_SCHEMA.md). Timing, service, activity and stable references can still identify someone indirectly. Treat the feed as sensitive even without actor correlation.

- Require the privacy owner to approve the endpoint, jurisdiction, categories, purpose, access list, retention and deletion process. Start with synthetic data.
- Leave SOC_ACTOR_KEY empty unless linkage is approved. It enables site-scoped HMAC-SHA256 references. A separate LOG_CORRELATION_KEY enables session references. Never reuse JWT, TOTP, backup or transport secrets. Rotation changes linkage. Drain pending events before changing site or keys.
- Restrict receiver searches by role and record access. Use synthetic evidence in tickets. Store any necessary restricted evidence under incident controls with an expiry and custodian.
- Queue expiry is independent of source records, backups and receiver retention. Verify each separately. Never enable the worker on restored copies or training systems containing real data.
