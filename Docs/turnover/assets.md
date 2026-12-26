# Assets and custody

Create one entry per site and environment in the receiving institution's restricted inventory. For every entry record the asset, outgoing custodian, incoming custodian, location or vault reference, version, verification date, renewal date if applicable and evidence reference.

## Software and data

- Repository, release commit, image registry, digest, dependency locks and rollback image. Verify a clean checkout and reproducible web build.
- Patient and staff portals, mobile distribution account, signing custody, supported build and API origin. Verify installation and sign-in on an approved device.
- PostgreSQL, externally supplied baseline schema, supplemental setup, migrations and media volume. Record the schema revision and a matched database and media backup. Verify restoration in isolation.
- Redis, background jobs, scheduled work and mail worker. Confirm restart behavior, pending work and failure alerts.

## Infrastructure and external services

- Host, operating system, physical access, storage, power, network, DNS, TLS, proxy, deployment runners and monitoring. Assign renewal and patch owners.
- Email delivery, Google OAuth, reCAPTCHA, mobile push, chatbot and optional monitoring receiver. Record which are enabled, their provider owner and an approved synthetic check. Mark disabled integrations explicitly.
- Access control and recovery material for application sessions, authenticator enrollment encryption, document encryption and signing, backup repositories and deployment automation. Preserve keys needed to read old data. Plan supported migrations before rotation.

## Verify custody

1. The recipient demonstrates independent access to the repository, registry, environment, logs, monitoring and recovery material.
2. Verify restoration of a synthetic historical document and sign-in using the restored environment. Keep delivery isolated.
3. Review privileged accounts, recovery contacts, shared access and runner permissions. Remove obsolete access after continuity is verified. Record exceptions and deadlines.
4. Deliver the inventory and restricted evidence separately from public documentation. Keep passwords, private keys and live patient records out of this repository.

Use the [runtime map](../architecture/system-context.md) and [recovery procedure](../operations/recovery.md) during the walkthrough.
