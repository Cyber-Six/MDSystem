# Docker deployment

Set TRUSTED_PROXY_CIDRS to the actual proxies that connect to Express. Configure trusted ingress to overwrite forwarding headers and restrict direct origin access. Verify the proxy source from inside each container before configuring a tunnel deployment. Leave this setting blank for direct connections.

The Compose stack runs the patient API and portal, staff API and portal, scheduler, email worker, PostgreSQL, and Redis. SMTP and the chatbot remain external. On the Raspberry Pi, keep Cloudflare Tunnel on the host and route the patient hostname to `http://127.0.0.1:3000` and staff hostname to `http://127.0.0.1:3001`.

## Prerequisites

- Docker Engine with the Compose plugin (Docker Desktop on Windows, Docker Engine on Raspberry Pi OS).
- A complete, plain SQL `schema.psql` containing the tables and required reference data. The existing `schemas/post_build_setup.sql` is supplemental and is not the initial schema.
- SMTP credentials and the application's existing required secrets. Preserve `JWT_SECRET` and `TOTP_ENCRYPTION_KEY` when continuing to use existing application data.
- On Windows, use Docker Desktop with Linux containers enabled.

Copy `.env.example` to `.env` and fill in private values. Before starting application services, the Compose launcher requires `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_SECRET`, `SMTP_USER`, `SMTP_PASS`, and both JWT access token lifetimes. Set `TOTP_ENCRYPTION_KEY` to 64 hexadecimal characters to enable authenticator apps. Outside test mode it also requires `CORS_ALLOWED_ORIGINS` and `SOCKET_CORS_ORIGIN`; test mode reflects origins instead. The launcher reports missing variable names without printing secret values. Before schema initialization (for example `node scripts/compose.js --profile setup run --rm schema-init`), it requires `SCHEMA_SQL_PATH`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD_HASH`, and checks that the files selected by `SCHEMA_SQL_PATH`, `POST_BUILD_SETUP_SQL_PATH`, and `STARTUP_SQL_PATH` exist. These are host paths mounted read-only into the schema initializer; relative paths resolve from the project directory. `POST_BUILD_SETUP_SQL_PATH` defaults to `./schemas/post_build_setup.sql`, and `STARTUP_SQL_PATH` defaults to `./schemas/startup.sql`. The base, post-build and startup SQL files are host-provided. Git tracks the migrations and notification additions. `NODE_ENV` defaults to `production`. Use `node scripts/compose.js ...` for Compose commands when you want the launcher to read `NODE_ENV`: in `test` mode it automatically publishes ports 3000 and 3001 on `0.0.0.0`, detects the host's LAN IPv4 address, and sets the frontend API URLs to `http://<LAN-IP>:3000` and `http://<LAN-IP>:3001`. It also disables Helmet's HTTPS-upgrade CSP directive in test mode so plain-HTTP LAN testing can load its assets; production keeps HTTPS upgrades enabled. You may set `TEST_LAN_IP` in `.env` if automatic detection chooses the wrong interface, or set `TEST_VITE_PATIENT_BACKEND_URL` / `TEST_VITE_STAFF_BACKEND_URL` to override either API URL. Otherwise it uses `PATIENT_BIND_ADDRESS` and `STAFF_BIND_ADDRESS` from `.env` (default `127.0.0.1`) and leaves the configured frontend URLs unchanged. For example, use `node scripts/compose.js up -d patient staff scheduler email-worker` and `node scripts/compose.js ps`. In test mode the API and Socket.IO reflect browser origins to support credentialed requests from changing test hosts. Keep production mode and the explicit CORS allow-lists for production. `HOST=0.0.0.0` controls the server's container listener, while the bind-address settings control host port publishing; they are different settings. Use forward slashes in Windows paths (for example `D:/secure/mdsystem/schema.psql`). Never commit `.env` or the database schema.

`npm run build` and `node scripts/compose.js build` check the root `.env` before building the application. Both require nonempty `JWT_PATIENT_ACCESS_EXPIRATION` and `JWT_STAFF_ACCESS_EXPIRATION` alongside the runtime settings above. Run `npm run check:env` to check configuration on its own. CI and the Dockerfile use `npm run build:assets` to compile the two web portals with only their public build settings.

Generate a 64-character hex TOTP key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Set distinct, long random values for PostgreSQL, Redis, and JWT credentials. Set `VITE_GOOGLE_CLIENT_ID` and `VITE_RECAPTCHA_SITE_KEY` before building if those browser features are enabled. These two Vite values are embedded in the public browser bundle; do not put secrets there.

## First start

Run each command separately. Do not concatenate commands such as `docker compose psdocker compose down`.

Build the three application images:

```sh
docker compose --profile setup build
```

Start PostgreSQL and Redis first:

```sh
docker compose up -d postgres redis
docker compose ps
```

Wait until both services show `healthy`, then initialize the database:

```sh
docker compose --profile setup run --rm schema-init
```

### Schema inputs and reset checks

| File | Use |
|---|---|
| `MDSystem093026.sql` | Base schema in the supplied setup. Compose uses the file selected by `SCHEMA_SQL_PATH`. |
| `post_build_setup.sql` | Required supplemental setup immediately after the base. |
| `startup.sql` | Required file. Admin creation runs only with both bootstrap settings. |
| `DOCUMENT_APPROVAL_MIGRATION.sql` | Legacy upgrade only. The supplied base already includes the Rejected status and notes column. |
| `schemafiles` | Empty placeholder. No initializer reads it. |
| `schemas/migrations/*.psql` | Each initializer explicitly names its required migrations. |
| `schemas/MDSystem_additionals.sql` | Tracked, repeatable notification schema. Applied last on fresh Compose and E2E initialization and included in Pi QA and SSH deploy migrations. |

Before a Pi reset, update the installed Compose file, additions and migrations together. The reset checks the resolved host paths and installation commands before stopping services or removing volumes. Missing files, directories in place of files and empty SQL files block reset. These checks cannot guarantee that arbitrary SQL will execute successfully. Keep a backup. Restart alone does not run migrations. The Raspy pull workflow requires manual adoption when these installation inputs change.

On an initialized local database, the setup marker skips initialization. Apply the additional SQL separately with the database owner's psql client using ON_ERROR_STOP. The notification table holds one row per recipient and event ID. The active view hides deleted and expired rows. The application must enforce recipient and permission scope. Schedule purge_expired_notifications() to remove expired rows in batches of 1,000. The schema does not migrate browser storage or change delivery by itself.

Employee catalogs are installed by `20261217_employee_profile_catalogs.psql`. Existing databases backfill every employee profile revision from its stored labels. For fresh installations and QA resets, set `EMPLOYEE_DEPARTMENT_SEED` and `EMPLOYEE_POSITION_SEED` in the instance's Compose environment to JSON arrays of official labels. Both default to `[]`. Keep the configured arrays with the instance configuration so a reset can recreate the choices. Authorized staff can manage the catalogs under Management ? Service Management ? Record catalogs. Save any additional choices in the instance configuration before a reset if they need to survive it.

The one-shot schema initializer waits for PostgreSQL, then applies the schema and supplemental SQL. The supplemental SQL defaults to `schemas/post_build_setup.sql`. Set `ADMIN_EMAIL` and a bcrypt `ADMIN_PASSWORD_HASH` in `.env` to create the first administrator using `schemas/startup.sql`. Compose skips account creation if either value is blank. All configured steps must finish successfully before initialization is marked complete. `ALLOW_BOOTSTRAP_ADMIN` applies to an existing administrator's transfer workflow and defaults to `false`.

Before starting workers, verify the job configuration and outbound delivery targets. Start the application services:

```sh
docker compose up -d patient staff scheduler email-worker
docker compose ps
```

All services can also be started in one command after the schema has been initialized:

```sh
docker compose up -d
```

The `setup` profile is intended for the explicit one-shot schema command and is not required for routine starts.

The initializer executes the supplied file as-is, so it must be plain SQL that targets the configured database and must not create/switch databases or rely on interactive `psql` commands. Test it against a disposable PostgreSQL database first. PostgreSQL's own data-directory initialization only runs when its data volume is empty.

For routine subsequent starts, use `docker compose up -d`. To rebuild changed application code, use `docker compose build patient staff scheduler email-worker` and then `docker compose up -d patient staff scheduler email-worker`. Compose publishes only loopback ports. For local patient access open `http://localhost:3000`; for the staff portal use `http://staff.localhost:3001` so the backend recognizes the staff hostname. Configure local CORS origins accordingly.

Check the running stack with:

```sh
docker compose ps
docker compose logs --tail=100 patient staff scheduler email-worker
curl -I http://localhost:3000
curl -I http://staff.localhost:3001
```

PostgreSQL and Redis checks are:

```sh
docker compose exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker compose exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --user "$REDIS_USERNAME" ping'
```

The Redis command must be run inside the container. Git Bash does not automatically export variables from `.env` into your shell.

`docker compose restart patient staff scheduler email-worker` only restarts existing containers. If `docker compose ps` is empty because you previously ran `docker compose down`, use `docker compose up -d patient staff scheduler email-worker` instead. `docker compose down` removes containers and the network but preserves named volumes. Use `docker compose down -v` only when intentionally deleting the database, Redis, media, and schema-state volumes.

## Configuration and data

Compose sets PostgreSQL and Redis hostnames to their service names and binds application servers to `0.0.0.0` inside the containers. Ensure `.env` contains the required configuration listed in `Backend/config/config.js`, including SMTP credentials, JWT secret, Redis credentials, and TOTP encryption key. Redis uses authenticated ACL access, append-only persistence, and `noeviction` for BullMQ. Keep Redis's configured username/password consistent with the app.

PostgreSQL, Redis, media uploads, and schema initialization state live in named volumes. The patient, staff and scheduler services share the media volume so uploads are visible through either portal. Logs go to the container console. Use `docker compose logs -f patient staff scheduler email-worker postgres redis` to inspect them.

Set `MEDIA_FILE` in `.env` to the maximum size of each staged file in MiB. It defaults to 5 and accepts a positive whole number. After changing it, recreate the patient and staff containers so both read the new value. Web and mobile clients read the limit from their API. If the deployment uses a reverse proxy, its request body limit must allow the file plus multipart overhead.

Back up PostgreSQL with `docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" > mdsystem.sql` from a shell that has the matching variables loaded. Back up the `media-data` volume as well. To restore, stop the app services, restore the SQL dump into PostgreSQL, restore media files, and start the app services. Keep backup files outside the repository.

## Operations and current limits

- `docker compose down` stops and removes containers and the network while preserving named volumes.
- `docker compose down -v` deletes persistent database, Redis, media, and initialization data; use only when intentionally discarding all local data.
- The current Express servers have no dedicated readiness endpoints or container health checks. Compose checks PostgreSQL and Redis readiness before starting dependent services; check app logs and portal/API routes to verify application startup.
- Application images use Node 22 and include native `canvas` runtime libraries. Build/test on both `linux/amd64` (Docker Desktop) and `linux/arm64` (Pi); native dependencies can expose architecture-specific issues.
- Cloud hosting is outside this setup. Keep the host Cloudflare Tunnel ingress pointing at the loopback ports above.
