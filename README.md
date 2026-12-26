# MDSystem

**A campus clinic platform where students and employees can request care and clinic staff can manage the records, visits, and medicines behind each request.**

| Open a portal | Server 1 | Server 2 |
| --- | --- | --- |
| **Patient** | [mdsystem.jrheypena.space](https://mdsystem.jrheypena.space) | [mdsystem.k1taru.space](https://mdsystem.k1taru.space) |
| **Staff** | [mstaff.jrheypena.space](https://mstaff.jrheypena.space) | [mstaff.k1taru.space](https://mstaff.k1taru.space) |

Cyber-Six developed MDSystem for the Medical-Dental Services of the Technological Institute of the Philippines as a Computer Engineering project. Patients use the website or mobile app to submit their health history, choose an appointment, contact the clinic, and follow up on a request. Clinic staff use a separate portal to review submissions, document visits, dispense medicine, and report on activity across the Manila and Quezon City branches. Staff access depends on the person's assigned permissions and campus. [Project background](Docs/Documentation/0.%20Project%20Title.md)

[Clinic workflows](#clinic-workflows) · [Tech stack](#tech-stack) · [Architecture](#architecture-and-repository-map) · [Local setup](#local-setup) · [Testing](#testing) · [Deployment](#deployment-and-operations) · [Documentation index](Docs/README.md) · [Manuals and turnover](Docs/turnover/README.md)

## Clinic workflows

| Workflow | What patients can do | What clinic staff can do |
| --- | --- | --- |
| Health records | Complete the initial medical and dental forms, submit updates, and revise a submission when the clinic requests a correction. | Find a patient, compare a submission with the existing record, approve changes, or return it for revision. |
| Appointments | Choose a campus and service, view available slots, submit the required information or files, and check the request status. | Set schedules and requirements, manage capacity, respond to requests, and record arrivals. |
| Consultations | Access documents the clinic issues after a visit. | Review past visits and record complaints, examination findings, diagnoses, treatment, and outcomes such as a referral. |
| Medicine and inventory | Browse available medicines, submit a request, and track its status. | Review requests, issue prescriptions, dispense medicine, and track supply batches, quantities, and expiry dates. |
| Health chat | Open a chat request and exchange messages with the staff member handling it. | Pick up a conversation, review its history, transfer it to another staff member, or close it. |
| Documents | Upload a file the clinic has requested, read review feedback, and download documents issued to the patient. | Request supporting files, approve or reject submissions with feedback, and generate documents such as prescriptions and medical certificates. |
| Announcements and notifications | Read clinic announcements and choose how to receive supported updates. | Publish announcements and send notices to individuals or eligible student and employee groups by campus. |

The staff dashboard and analytics pages help staff answer questions such as which diagnoses were recorded during a given period. Staff can filter by campus and date range, inspect charts, and export selected metrics as CSV, Excel, or PDF. Administrators manage staff roles and branch permissions, and built-in walkthroughs introduce staff to the modules they can access. [Analytics guide](Docs/features/analytics.md) · [Role management](Docs/features/role-management.md) · [Staff walkthroughs](Docs/development/staff-tutorials.md)

## Tech stack

<!-- Icons from https://simpleicons.org/. Technology names are written as text beside the icons. -->

**Web portals**

<img src="https://cdn.simpleicons.org/javascript/A47A00" width="16" height="16" alt=""> JavaScript · <img src="https://cdn.simpleicons.org/react/1681A9" width="16" height="16" alt=""> React · <img src="https://cdn.simpleicons.org/vite/7160F0" width="16" height="16" alt=""> Vite · <img src="https://cdn.simpleicons.org/reactrouter/E7404F" width="16" height="16" alt=""> React Router · <img src="https://cdn.simpleicons.org/tailwindcss/0E849F" width="16" height="16" alt=""> Tailwind CSS · <img src="https://cdn.simpleicons.org/postcss/D7472B" width="16" height="16" alt=""> PostCSS · <img src="https://cdn.simpleicons.org/lucide/BD4F50" width="16" height="16" alt=""> Lucide · <img src="https://cdn.simpleicons.org/axios/8061F0" width="16" height="16" alt=""> Axios

**Patient mobile app**

<img src="https://cdn.simpleicons.org/react/1681A9" width="16" height="16" alt=""> React Native · <img src="https://cdn.simpleicons.org/expo/767B86" width="16" height="16" alt=""> Expo · <img src="https://cdn.simpleicons.org/typescript/347AC6" width="16" height="16" alt=""> TypeScript · <img src="https://cdn.simpleicons.org/android/27875A" width="16" height="16" alt=""> Android · <img src="https://cdn.simpleicons.org/ios/767B86" width="16" height="16" alt=""> iOS

**Services, data and reporting**

<img src="https://cdn.simpleicons.org/nodedotjs/4A923E" width="16" height="16" alt=""> Node.js · <img src="https://cdn.simpleicons.org/express/767B86" width="16" height="16" alt=""> Express · <img src="https://cdn.simpleicons.org/graphql/CA2C9F" width="16" height="16" alt=""> GraphQL · <img src="https://cdn.simpleicons.org/postgresql/537BA3" width="16" height="16" alt=""> PostgreSQL · <img src="https://cdn.simpleicons.org/redis/D33D32" width="16" height="16" alt=""> Redis · <img src="https://cdn.simpleicons.org/socketdotio/767B86" width="16" height="16" alt=""> Socket.IO · <img src="https://cdn.simpleicons.org/jsonwebtokens/767B86" width="16" height="16" alt=""> JSON Web Tokens · <img src="https://cdn.simpleicons.org/google/4285F4" width="16" height="16" alt=""> Google · <img src="https://cdn.simpleicons.org/chartdotjs/BF5471" width="16" height="16" alt=""> Chart.js

**Development, testing and delivery**

<img src="https://cdn.simpleicons.org/npm/D33D32" width="16" height="16" alt=""> npm · <img src="https://cdn.simpleicons.org/babel/A47A00" width="16" height="16" alt=""> Babel · <img src="https://cdn.simpleicons.org/eslint/8260CB" width="16" height="16" alt=""> ESLint · <img src="https://cdn.simpleicons.org/jest/B34C72" width="16" height="16" alt=""> Jest · <img src="https://cdn.simpleicons.org/testinglibrary/D64343" width="16" height="16" alt=""> Testing Library · <img src="https://cdn.simpleicons.org/docker/338BD2" width="16" height="16" alt=""> Docker · <img src="https://cdn.simpleicons.org/githubactions/387EC1" width="16" height="16" alt=""> GitHub Actions · <img src="https://cdn.simpleicons.org/raspberrypi/C74261" width="16" height="16" alt=""> Raspberry Pi · <img src="https://cdn.simpleicons.org/cloudflare/CF620C" width="16" height="16" alt=""> Cloudflare

| Area | How MDSystem uses it |
| --- | --- |
| Web interfaces | Both portals use React, React Router, and Vite. Tailwind CSS and PostCSS handle styling, Lucide supplies interface icons, and Recharts draws interactive staff analytics. |
| Mobile | The Expo and React Native app uses TypeScript, React Navigation, NativeWind, and AsyncStorage. Expo modules handle file selection, document sharing, and push notifications. |
| Shared client | The local `@mdsystem/core` package provides Axios request handling, session refresh, Socket.IO helpers, and validation across the three clients. Platform adapters provide browser or device storage. |
| APIs and identity | Node.js and Express serve REST routes and domain-specific GraphQL APIs. Account flows use JWT sessions, bcrypt, email verification, and authenticator-app codes (TOTP). Google sign-in and reCAPTCHA depend on deployment configuration. Joi validates inputs. |
| Data and messaging | PostgreSQL holds clinical and operational records. Redis supports sessions, rate limits, Socket.IO coordination, and BullMQ queues. A separate Nodemailer worker delivers queued email through SMTP. |
| Reports and files | PDFKit renders clinic documents and PDF reports, Chart.js renders report charts on the server, and ExcelJS writes spreadsheet exports. Uploaded files use shared media storage. |
| Engineering and operations | npm workspaces connect the web apps and shared core. Babel, ESLint, Jest, Testing Library, Supertest, and Playwright support development and verification. Docker Compose and GitHub Actions package and deliver releases, including ARM64 images for Raspberry Pi. The Pi deployment guide covers host-side Cloudflare Tunnel routing. |

## Architecture and repository map

Two Express processes share one backend source tree. Each serves its own compiled web portal, API routes, and Socket.IO connections. The mobile app connects to the patient API. For example, a document upload reaches the patient server, while the staff decision about that file reaches the staff server. Both use the same PostgreSQL record and media volume. [Patient server](Backend/server.js) · [Staff server](Backend/staff.js) · [Document workflow](Docs/features/patient-documents.md)

| Location | What to look for |
| --- | --- |
| [Patient web](mds-patient/src/modules) | Registration, record forms, appointments, medicine requests, chat, documents, and settings. |
| [Staff web](mds-staff/src/modules) | Patient search, record review, consultations, scheduling, inventory, analytics, and role management. |
| [Patient mobile](mds-mobile/src) | Screen navigation, patient forms, device integrations, and services for Android, iOS, and Expo web. |
| [Shared core](packages/core/README.md) | Cross-platform client services. Patient and staff web sessions have separate storage namespaces. |
| [Backend routes](Backend/routes) and [services](Backend/services) | HTTP and GraphQL operations, authorization, notifications, analytics exports, document templates, and background work. |
| [Schema migrations](schemas/migrations) | Incremental updates for existing databases. A fresh installation requires the initial schema and setup SQL described below. |
| [Browser tests](e2e) and [scripts](scripts) | Playwright scenarios, disposable test environments, configuration checks, and deployment tooling. |
| [Engineering guides](Docs/README.md) and [academic project materials](Docs/Documentation) | Feature and operations references, plus the project report and presentation materials. |
| [School clinic turnover](Docs/README.md#school-clinic-turnover) | Role sheets, numbered screenshots, training and UAT, privacy, cutover and acceptance forms. |
| [AutoGform](AutoGform) | A separate UiPath automation project with its own runtime. |

Health chat connects patients with clinic staff through Socket.IO. The e-consultation chatbot is a separate integration reached through a backend proxy configured with `CHATBOT_URL`. Notifications can reach a connected client immediately or use supported offline, email, and Expo push delivery according to the event, account preferences, and available services. [Health chat](Docs/features/health-chat.md) · [Socket.IO](Docs/architecture/socket-io.md) · [Notification delivery](Docs/features/notifications.md)

## Local setup

### Run the clinic stack

Use Node.js 22 (the version used in CI), npm, and Docker with the Compose plugin. Run the commands below from the repository root.

1. Create a local `.env` from [the environment template](.env.example). Set the PostgreSQL and Redis credentials, JWT secret and token lifetimes, TOTP encryption key, SMTP credentials, and allowed web and socket origins for your environment.
2. For a fresh database, obtain the complete plain-SQL schema with reference data, the supplemental setup SQL, and the startup SQL. Set `SCHEMA_SQL_PATH`, `POST_BUILD_SETUP_SQL_PATH`, and `STARTUP_SQL_PATH` to their host paths. Configure the initial administrator email and password hash. These files and values are prerequisites for the first-start procedure.
3. Run `npm run check:env`, then follow the Docker guide's **First start** sequence to build the image, start PostgreSQL and Redis, and initialize the selected database. The environment check validates runtime settings. The Compose launcher checks the SQL paths during initialization. [Docker setup and prerequisites](Docs/operations/docker.md)
4. Once the database is initialized, start the portals and worker and inspect the service status.

```sh
node scripts/compose.js up -d patient staff email-worker
node scripts/compose.js ps
```

With default local ports, open the [local patient portal](http://localhost:3000) or the [local staff portal](http://staff.localhost:3001). Use the staff hostname for staff access.

### Develop the web portals

Install dependencies with `npm ci` from the root. This installs the web workspaces and shared core, and the root install hook installs the backend dependencies. With the APIs running, set these values in the root `.env` to send Vite requests to your local servers. The Vite configurations also support hosted targets.

```dotenv
VITE_PATIENT_BACKEND_URL=http://localhost:3000
VITE_STAFF_BACKEND_URL=http://localhost:3001
```

Run `npm run dev:patient` and `npm run dev:staff` in separate terminals and open the URL printed by each Vite server. To run the Express processes directly, configure their backend environment and run `npm run start:patient` and `npm run start:staff`. Each process loads `Backend/.env` and needs PostgreSQL and Redis. [Patient proxy configuration](mds-patient/vite.config.js) · [Staff proxy configuration](mds-staff/vite.config.js)

### Develop the mobile app

Install the root dependencies first, then run `npm ci --prefix mds-mobile`. Set `EXPO_PUBLIC_API_URL` in `mds-mobile/.env` to an absolute patient API URL reachable **from the device or emulator**. Start Expo with `npm start --prefix mds-mobile`. The mobile guide covers native builds, the Expo web target, and troubleshooting device connectivity. [Mobile setup](mds-mobile/README.md)

## Testing

Run these commands from the root after installing the dependencies for the relevant targets. The Jest configuration covers the backend, patient web, staff web, mobile app, shared core, and integration tests.

| Command | What it checks |
| --- | --- |
| `npm test` | Run all configured Jest projects. |
| `npm run test:backend`, `npm run test:patient`, `npm run test:staff`, `npm run test:mobile` | Run the suite for one application. |
| `npm run test:coverage` | Run Jest with the repository's coverage thresholds. |
| `npm run build` | Validate runtime configuration and build both web portals. CI can run `npm run build:assets` to compile just the web assets. |
| `npm run --prefix mds-mobile export:all` | Bundle the mobile app for Expo's supported platforms. Use an emulator or device to check native behavior. |
| `npm run test:gui` | Run Playwright smoke tests against configured portal URLs or local previews. Install Chromium with `npx playwright install chromium` and build both portals before testing local previews. |
| `npm run test:e2e:core` or `npm run test:e2e:full` | Exercise workflows against a disposable Compose stack with synthetic accounts. These suites need Docker and the SQL fixtures documented in the E2E guide. |

Check the selected portal URLs before running browser suites. Playwright can load `.env`, and registration or staff decision scenarios can create or change records on that target. [Jest configuration](jest.config.js) · [Testing guide](Docs/testing/jest.md) · [Playwright setup](Docs/testing/playwright-e2e.md) · [Patient and staff lifecycle tests](Docs/testing/playwright-lifecycle.md)

## Deployment and operations

- **Container layout.** One runtime image packages both web builds and the backend. Compose runs it as three services for patient requests, staff requests, and queued email. PostgreSQL, Redis, and uploaded media have persistent volumes. SMTP and the optional chatbot run outside this stack. [Dockerfile](Dockerfile) · [Compose services](compose.yaml)
- **CI and release.** GitHub Actions builds both portals and runs browser smoke tests. The publish workflow verifies the selected source revision, builds staging images for ARM64 and AMD64, and uses a staging use-case approval gate before production promotion. [CI workflow](.github/workflows/ci-auto.yml) · [Publish workflow](.github/workflows/publish-and-deploy.yml) · [Release guide](Docs/operations/ci-and-deployment.md)
- **Raspberry Pi.** Named QA workflows manage the selected Pi environment. A separate pull deployment checks the published ARM64 image digest and source revision, backs up PostgreSQL and media, and checks both portals after activation. If activation fails, it restores the previous application image. [Pi QA guide](Docs/operations/pi-qa-runners.md) · [Raspy pull deployments](Docs/operations/raspy-pull.md)

## Feature guides

| Area | References |
| --- | --- |
| Accounts and access | [Authentication integrations](Docs/security/authentication-integrations.md) · [Two-factor authentication](Docs/security/two-factor-authentication.md) · [Security monitoring](Docs/security/security-monitoring.md) · [Audit coverage](Docs/security/auditing.md) |
| Clinical records and visits | [Electronic medical records](Docs/features/patient-emr.md) · [Staff record review](Docs/features/staff-emr.md) · [Appointments](Docs/features/appointments.md) · [Consultations](Docs/features/consultations.md) |
| Medicines and documents | [Inventory and prescriptions](Docs/features/medical-inventory.md) · [Patient document requests and downloads](Docs/features/patient-documents.md) |
| System design | [System context and feature ownership](Docs/architecture/system-context.md) · [Repository structure](Docs/architecture/repository-map.md) · [Full documentation index](Docs/README.md) |

## License

MDSystem is proprietary software. Copyright © 2025 Cyber-Six. See the [repository license](LICENSE) for the terms.
