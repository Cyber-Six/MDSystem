# Milestone 5A · Local container validation

A workstation with Docker Engine or Docker Desktop running Linux containers can exercise MDSystem without deploying to a remote server. The Pi is one possible target. Verify the architecture, capacity and configuration of the eventual host separately.

## Prepare the workstation

1. Install the repository's Node dependencies including Backend. Confirm Docker points to this machine with `docker context show` and `docker context inspect --format '{{.Endpoints.docker.Host}}'`. Check for any DOCKER_HOST override. Stop if the endpoint is remote. Allow space for images, builds and temporary PostgreSQL volumes.
2. Follow [the E2E setup](playwright-e2e.md). Use e2e.private.env at the repository root with absolute paths to the approved schema, post-build setup and startup SQL. On Windows use forward slashes. Review SQL inputs before execution. Use only synthetic setup scripts. Keep credentials, live dumps and production media out of this environment.
3. Run from a clean shell without inherited E2E overrides. Leave video off. Each invocation generates its own mdse2e project, private network, credentials, database, Redis, media and Mailpit. There are no published API ports. The runner removes the project's containers and volumes on exit. Check for remaining project resources after interruption. Never reset another project's database to run these tests.

## Run in sequence

```sh
node --test scripts/readiness.test.js
npm run test:e2e:core
npm run test:performance
```

The core suite uses Chromium to exercise login and permissions, appointment attendance and dispensing. The performance command builds a fresh disposable environment, signs in through Chromium and captured test email, then uses Node HTTP requests inside that environment. Both runs use test settings. Neither depends on a remote QA server, an external SMTP account or MDSoc.

The workload rotates through patient queue status, patient follow-ups, staff queue configuration and both notification inboxes. Each worker sends one request at a time and pauses after each response. A worker shares one patient and one staff session with all other workers. The report measures authenticated read traffic. It does not estimate unique user capacity, production-sized database behavior, write contention, document processing or WAN latency.

| Environment setting | Default | Range |
| --- | --- | --- |
| READINESS_STAGES | 1,5,10,25 | Up to ten comma-separated worker counts from 1 to 100 |
| READINESS_SECONDS | 10 | 1 to 300 per stage |
| READINESS_PAUSE_MS | 500 | 100 to 10000 after each request |
| READINESS_P95_MS | 1000 | 1 to 10000 |
| READINESS_ERROR_BPS | 100 | 0 to 10000 basis points, 100 means 1% |

For example, in a fresh PowerShell session for a longer sample

```powershell
$env:READINESS_STAGES='5,10,25'
$env:READINESS_SECONDS='60'
npm.cmd run test:performance
```

## Interpret evidence

Open the latest e2e-results run directory. metadata.json records run status and schema checksums. readiness.json records each completed stage, per-route counts, error categories and nearest-rank p95 in milliseconds. Each route must have a sample and meet both thresholds. Invalid JSON, unexpected response shape, HTTP failures and timeouts count as errors. A failed stage stops escalation. Allow enough time for every route to run. Errors during setup may prevent a report.

resources.jsonl samples Docker CPU, memory and block I/O about every five seconds for already running services. Samples include setup time for the runner. CPU can exceed 100% across cores. Check for sampling warnings and verify the file exists. Resource observations are diagnostic and do not determine pass or fail. Keep run directories private and share only aggregate results.

Run on an idle machine, record Docker CPU and memory limits, and repeat with the same revision and parameters to compare changes. Low sample counts make a p95 noisy. The defaults are an initial regression check. Agree on operational thresholds with the clinic. Before release, repeat [deployment acceptance](../operations/production-handover.md) on the selected host, including architecture-specific image startup, proxy, TLS, secrets, storage persistence, recovery and representative peak workload.

## Workstation baseline ? 2026-12-22

Docker Desktop Linux x64 reported 12 logical CPUs and 15.55 GiB available. The core suite passed all six tests. The first four-stage run overlapped the browser suite and is excluded here. The separate run used READINESS_STAGES=1,5,10,25,50 and the other defaults above. All five routes passed every stage.

| Workers | Requests | Requests/s | Overall p95 | Slowest route p95 | Errors |
| --- | --- | --- | --- | --- | --- |
| 1 | 20 | 2 | 12 ms | 13 ms | 0 |
| 5 | 100 | 10 | 13 ms | 13 ms | 0 |
| 10 | 200 | 20 | 16 ms | 17 ms | 0 |
| 25 | 500 | 50 | 29 ms | 34 ms | 0 |
| 50 | 1000 | 100 | 44 ms | 52 ms | 0 |

The 500 ms pause limits the offered traffic. No saturation point was measured. Two resource samples per stage are insufficient to characterize sustained utilization. Recheck mixed read and write operations with separate sessions and realistic data volumes before making capacity claims.
