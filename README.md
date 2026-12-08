# MDSystem

**A campus clinic platform where students and employees can request care and clinic staff can manage the records, visits, and medicines behind each request.**

| Open a portal | Server 1 | Server 2 |
| --- | --- | --- |
| **Patient** | [mdsystem.jrheypena.space](https://mdsystem.jrheypena.space) | [mdsystem.k1taru.space](https://mdsystem.k1taru.space) |
| **Staff** | [mstaff.jrheypena.space](https://mstaff.jrheypena.space) | [mstaff.k1taru.space](https://mstaff.k1taru.space) |

Cyber-Six developed MDSystem for the Medical-Dental Services of the Technological Institute of the Philippines as a Computer Engineering project. Patients use the website or mobile app to submit their health history, choose an appointment, contact the clinic, and follow up on a request. Clinic staff use a separate portal to review submissions, document visits, dispense medicine, and report on activity across the Manila and Quezon City branches. Staff access depends on the person's assigned permissions and campus. [Project background](Docs/Documentation/0.%20Project%20Title.md)

[Clinic workflows](#clinic-workflows) · [Tech stack](#tech-stack) · [Architecture](#architecture-and-repository-map) · [Local setup](#local-setup) · [Testing](#testing) · [Deployment](#deployment-and-operations) · [Documentation index](Docs/README.md)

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

The staff dashboard and analytics pages help staff answer questions such as which diagnoses were recorded during a given period. Staff can filter by campus and date range, inspect charts, and export selected metrics as CSV, Excel, or PDF. Administrators manage staff roles and branch permissions, and built-in walkthroughs introduce staff to the modules they can access. [Analytics guide](Docs/analytics.md) · [Role management](Docs/role-management.md) · [Staff walkthroughs](Docs/STAFF_TUTORIALS.md)

## Tech stack

**Web portals**

![JavaScript](https://img.shields.io/badge/JavaScript-323330?logo=javascript&logoColor=F7DF1E) ![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB) ![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white) ![React Router](https://img.shields.io/badge/React%20Router-A7212A?logo=reactrouter&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-0E7490?logo=tailwindcss&logoColor=white) ![PostCSS](https://img.shields.io/badge/PostCSS-B8361A?logo=postcss&logoColor=white) ![Lucide](https://img.shields.io/badge/Lucide-9F3330?logo=lucide&logoColor=white) ![Axios](https://img.shields.io/badge/Axios-5A29E4?logo=axios&logoColor=white)

**Patient mobile app**

![React Native](https://img.shields.io/badge/React%20Native-20232A?logo=react&logoColor=61DAFB) ![Expo](https://img.shields.io/badge/Expo-171717?logo=expo&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Android](https://img.shields.io/badge/Android-135C3B?logo=android&logoColor=white) ![iOS](https://img.shields.io/badge/iOS-363636?logo=ios&logoColor=white)

**Services, data and reporting**

![Node.js](https://img.shields.io/badge/Node.js-376A32?logo=nodedotjs&logoColor=white) ![Express](https://img.shields.io/badge/Express-333333?logo=express&logoColor=white) ![GraphQL](https://img.shields.io/badge/GraphQL-A90079?logo=graphql&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-416581?logo=postgresql&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-A92720?logo=redis&logoColor=white) ![Socket.IO](https://img.shields.io/badge/Socket.IO-212121?logo=socketdotio&logoColor=white) ![JSON Web Tokens](https://img.shields.io/badge/JSON%20Web%20Tokens-303030?logo=jsonwebtokens&logoColor=white) ![Google](https://img.shields.io/badge/Google-3459A1?logo=google&logoColor=white) ![Chart.js](https://img.shields.io/badge/Chart.js-8D3450?logo=chartdotjs&logoColor=white)

**Development, testing and delivery**

![npm](https://img.shields.io/badge/npm-A82D26?logo=npm&logoColor=white) ![Babel](https://img.shields.io/badge/Babel-403B28?logo=babel&logoColor=F9DC3E) ![ESLint](https://img.shields.io/badge/ESLint-4930AE?logo=eslint&logoColor=white) ![Jest](https://img.shields.io/badge/Jest-91374F?logo=jest&logoColor=white) ![Testing Library](https://img.shields.io/badge/Testing%20Library-A52D27?logo=testinglibrary&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-155B99?logo=docker&logoColor=white) ![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-175A9F?logo=githubactions&logoColor=white) ![Raspberry Pi](https://img.shields.io/badge/Raspberry%20Pi-A22846?logo=raspberrypi&logoColor=white) ![Cloudflare](https://img.shields.io/badge/Cloudflare-934504?logo=cloudflare&logoColor=white)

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

Two Express processes share one backend source tree. Each serves its own compiled web portal, API routes, and Socket.IO connections. The mobile app connects to the patient API. For example, a document upload reaches the patient server, while the staff decision about that file reaches the staff server. Both use the same PostgreSQL record and media volume. [Patient server](Backend/server.js) · [Staff server](Backend/staff.js) · [Document workflow](Docs/patient-documents.md)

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
| [AutoGform](AutoGform) | A separate UiPath automation project with its own runtime. |

Health chat connects patients with clinic staff through Socket.IO. The e-consultation chatbot is a separate integration reached through a backend proxy configured with `CHATBOT_URL`. Notifications can reach a connected client immediately or use supported offline, email, and Expo push delivery according to the event, account preferences, and available services. [Health chat](Docs/health-chat.md) · [Socket.IO](Docs/sockets.md) · [Notification delivery](Docs/notifications.md)

## Local setup

### Run the clinic stack

Use Node.js 22 (the version used in CI), npm, and Docker with the Compose plugin. Run the commands below from the repository root.

1. Create a local `.env` from [the environment template](.env.example). Set the PostgreSQL and Redis credentials, JWT secret and token lifetimes, TOTP encryption key, SMTP credentials, and allowed web and socket origins for your environment.
2. For a fresh database, obtain the complete plain-SQL schema with reference data, the supplemental setup SQL, and the startup SQL. Set `SCHEMA_SQL_PATH`, `POST_BUILD_SETUP_SQL_PATH`, and `STARTUP_SQL_PATH` to their host paths. Configure the initial administrator email and password hash. These files and values are prerequisites for the first-start procedure.
3. Run `npm run check:env`, then follow the Docker guide's **First start** sequence to build the image, start PostgreSQL and Redis, and initialize the selected database. The environment check validates runtime settings. The Compose launcher checks the SQL paths during initialization. [Docker setup and prerequisites](Docs/DOCKER.md)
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

Check the selected portal URLs before running browser suites. Playwright can load `.env.e2e`, and registration or staff decision scenarios can create or change records on that target. [Jest configuration](jest.config.js) · [Testing guide](Docs/TESTING.md) · [Playwright setup](Docs/PLAYWRIGHT_E2E.md) · [Patient and staff lifecycle tests](Docs/PLAYWRIGHT_LIFECYCLE.md)

## Deployment and operations

- **Container layout.** One runtime image packages both web builds and the backend. Compose runs it as three services for patient requests, staff requests, and queued email. PostgreSQL, Redis, and uploaded media have persistent volumes. SMTP and the optional chatbot run outside this stack. [Dockerfile](Dockerfile) · [Compose services](compose.yaml)
- **CI and release.** GitHub Actions builds both portals and runs browser smoke tests. The publish workflow verifies the selected source revision, builds staging images for ARM64 and AMD64, and uses a staging use-case approval gate before production promotion. [CI workflow](.github/workflows/ci-auto.yml) · [Publish workflow](.github/workflows/publish-and-deploy.yml) · [Release guide](Docs/CI_CD.md)
- **Raspberry Pi.** Named QA workflows manage the selected Pi environment. A separate pull deployment checks the published ARM64 image digest and source revision, backs up PostgreSQL and media, and checks both portals after activation. If activation fails, it restores the previous application image. [Pi QA guide](Docs/PI_QA_RUNNERS.md) · [Raspy pull deployments](Docs/RASPY_PULL.md)

## Feature guides

| Area | References |
| --- | --- |
| Accounts and access | [Authentication integrations](Docs/authentication-integrations.md) · [Two-factor authentication](Docs/2FA_TOTP_IMPLEMENTATION.md) · [Security](Docs/SECURITY.md) · [Audit coverage](Docs/auditing.md) |
| Clinical records and visits | [Electronic medical records](Docs/emr.md) · [Staff record review](Docs/staff-emr.md) · [Appointments](Docs/appointment.md) · [Consultations](Docs/consultation.md) |
| Medicines and documents | [Inventory and prescriptions](Docs/medical-inventory.md) · [Patient document requests and downloads](Docs/patient-documents.md) |
| System design | [System context and feature ownership](Docs/SYSTEM_CONTEXT.md) · [Repository structure](Docs/file_structure.md) · [Full documentation index](Docs/README.md) |

## License

MDSystem is proprietary software. Copyright © 2025 Cyber-Six. See the [repository license](LICENSE) for the terms.
