# Milestone 4 · Security monitoring and handover

MDSystem runs the patient and staff APIs, PostgreSQL, Redis, scheduler and email worker on the clinic host. MDSoc belongs in a separate repository and trust domain. A receiver must never need the clinic database, media, SSH access or an MDSystem admin account. Keep detection rules, investigation data, labs and dashboards off the Pi.

## Data path

1. Both Express entry points set a server-generated request UUID. JWT middleware can derive a session reference. Shared query helpers optionally attach those references to new audit and login rows. Historical records remain unchanged.
2. The database migration installs six triggers. When enabled, a trigger queues an identifier or a small operational summary inside the writer's transaction. Rollback cancels the enqueue. Ordinary enqueue errors raise a warning with SQLSTATE. Triggers still share database locks, storage and latency with clinic work.
3. A separate Node process takes a session advisory lock, projects a batch through a field allowlist, filters it and posts to a single HTTPS endpoint. No network call runs inside a clinic transaction. The optional Compose service exposes no ports and mounts no media. The base application runs without it.
4. The receiver must validate the schema, deduplicate, acknowledge durable receipt, protect its own audit trail and apply approved deletion rules. No inbound command channel exists.

The local audit trail, status metrics, application logs and independent recovery journal have different purposes. The bounded feed is a monitoring aid. It cannot establish completeness or tamper resistance. A database owner can alter it.

## Operator references

- [Coverage and verification cases](security-event-coverage.md)
- [Versioned payload contract](security-event-schema.md)
- [Known blind spots](logging-gaps.md)
- [Privacy review](data-privacy-boundaries.md)
- [Installation, health and shutdown](soc-integration.md)
- [Incident response](incident-response-plan.md)
- [Production acceptance](../operations/production-handover.md)

The [OWASP logging guide](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) informs field exclusion and failure testing. Production Socket.IO checks the handshake origin because [browser CORS only covers polling](https://socket.io/docs/v4/handling-cors/). Both portals still require socket authentication. Native clients may omit Origin. Recreate services to pick up [Docker log rotation settings](https://docs.docker.com/engine/logging/configure/).
