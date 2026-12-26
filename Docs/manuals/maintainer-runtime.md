# Follow a request through the system

## Public entry points

The reverse proxy routes the patient and staff origins to different Express processes. In the default Compose layout, patient serves the built patient website and API on port 3000. Staff serves the staff website and API on 3001. Host publishing defaults to loopback. Verify site overrides before using local examples.

The mobile app uses the patient API. A mobile-only failure can involve the installed build, its API origin, device connectivity or certificates. A working browser on the server cannot establish mobile reachability.

## Where state lives

- PostgreSQL stores application records, permissions, schedules and audit entries. A running database can still have the wrong schema or project.
- Redis supports sessions, Socket.IO coordination, rate limits and queued work. Clearing Redis can interrupt users and delivery.
- The patient, staff and scheduler containers mount media-data at /app/media. A stored file reference and the corresponding file must agree.
- The schema-state volume records initialization. Its presence does not prove that upgrade migrations have run.

## Background work

The scheduler evaluates jobs such as reminders and cleanup. The email-worker consumes mail jobs through Redis. Either can stop while the websites still load. The security-exporter runs only when the separate security configuration and profile are enabled. The chatbot is an external dependency.

## Trace an example

A patient submits a requested file. The patient API stages it and records the submission. Staff read the reference through the staff API and open the shared file. A staff decision changes the record. A notification may follow through a different channel.

If staff see the row but cannot open the file, check authorization and storage before examining mail. If the decision is saved but an alert is absent, check delivery before repeating the decision.

See the [patient entry point](../../Backend/server.js), [staff entry point](../../Backend/staff.js), [Compose services](../../compose.yaml) and [API map](../architecture/api-map.md).
