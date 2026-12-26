# MDSystem file structure

This map covers the main maintained application areas. It omits generated output, dependency directories, and most individual feature files. Use [the documentation index](../README.md) for current feature guides. The [archive](../archive/README.md) contains historical reports and is not a source for current implementation details.

```text
MDSystem/
├── .github/
│   ├── workflows/               # CI, browser tests, release, and deployment workflows
│   └── scripts/                 # GitHub Actions deployment helper
├── AGENTS.md                    # Repository instructions for coding agents
├── Backend/
│   ├── server.js                 # Patient portal server
│   ├── staff.js                  # Staff portal server
│   ├── config/                   # PostgreSQL, Redis, middleware, sockets, and media storage
│   ├── routes/                   # REST and GraphQL route modules
│   ├── services/
│   │   ├── analytics/            # Analytics queries and exports
│   │   ├── auth/                 # OAuth and reCAPTCHA verification
│   │   ├── authorization/       # Permission checks
│   │   ├── doc-generate-module/  # Document templates and generation
│   │   ├── email/                # Email queue producer and worker
│   │   ├── notifications/        # Staff and patient notification services
│   │   └── rendering/            # Charts and PDF utilities
│   ├── utils/                    # Shared backend helpers
│   └── test-support/             # Jest test inventory and fixtures
├── Docs/                         # Developer, operator, and feature documentation
│   ├── README.md                 # Index of current guides
│   ├── architecture/             # System context, repository map and Socket.IO
│   ├── development/              # Maintainer instructions
│   ├── features/                 # Workflows and APIs
│   ├── security/                 # Identity, audit and monitoring
│   ├── testing/                  # Jest, browser and container checks
│   ├── operations/               # Deployment, recovery and diagnostics
│   ├── manuals/                  # Daily work by role
│   ├── turnover/                 # Assets, acceptance, evidence and forms
│   ├── outreach/                 # Brochures
│   ├── archive/                  # Historical reports, excluded from current guidance
│   ├── Documentation/            # Academic project report
│   └── DFD xml/                  # Draw.io data-flow diagrams
├── e2e/                          # Playwright suites and disposable Compose harness
├── mds-patient/                  # Patient web portal (React/Vite)
│   ├── src/modules/              # Patient feature modules
│   └── src/packages-core-adapter.js
├── mds-staff/                    # Staff web portal (React/Vite)
│   ├── src/modules/              # Staff feature modules
│   ├── src/tutorial/             # Staff walkthroughs
│   └── src/packages-core-adapter.js
├── mds-mobile/                   # Patient mobile app (Expo/React Native)
│   ├── src/                      # Screens, components, services, and shared adapter
│   ├── index.ts                  # Expo app registration
│   └── App.tsx                   # Root app component
├── packages/core/               # Shared web and mobile package
├── schemas/migrations/          # Tracked incremental PostgreSQL migrations
├── scripts/                      # Local setup, migrations, E2E launchers, and checks
│   └── raspy/                    # Pi image puller and systemd units
├── tests/                        # Repository-level Jest checks
├── AutoGform/                    # Separate UiPath project
├── compose.yaml                  # Local/container deployment topology
├── Dockerfile                    # Application image definition
├── Dockerfile.e2e                # Disposable E2E image definition
├── package.json                  # Root npm workspaces and scripts
├── playwright.config.js         # Browser test projects and local previews
└── README.md                     # Repository overview
```

## Runtime processes

- `Backend/server.js` serves the patient portal and its APIs.
- `Backend/staff.js` serves the staff portal and its APIs.
- `Backend/services/scheduler/worker.js` runs scheduled jobs.
- `Backend/services/email/emailworker.js` runs the BullMQ email worker.
- PostgreSQL and Redis are separate services in the Docker Compose stack.
- `e2e/compose.yaml` defines the disposable database-backed browser test stack.

Most service tests live beside their implementation. Initial schema and setup SQL are supplied through configured host paths; tracked incremental migrations live under `schemas/migrations/`. For local setup and operational commands, use [Docker deployment](../operations/docker.md); for test commands, use [Backend testing](../testing/jest.md).
