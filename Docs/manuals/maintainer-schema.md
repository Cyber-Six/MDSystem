# Fresh installation or upgrade?

## First installation on an empty target

Confirm the site, database, Compose project and empty volumes with the database owner. Verify the approved schema, supplemental SQL and optional startup inputs. The repository's incremental migrations alone cannot reconstruct the baseline database.

1. Follow the release's Docker prerequisites. For a local source build, use `docker compose --profile setup build`. For a managed deployment, use the approved image release instead.
2. Start the data services with `docker compose up -d postgres redis`. Wait for both to report healthy. Verify the database identity before initializing.
3. Only on the intended new target, run `docker compose --profile setup run --rm schema-init`. Confirm the exit status and review the initialization record. If it fails, identify any completed steps before deciding how to retry.
4. Start the selected application services with external delivery controlled. Confirm the schema, both APIs, shared media and background processes. Have the authorized administrator verify initial access.

## Upgrade an existing site

The schema-state marker makes the initializer skip an initialized installation. A normal restart does not apply every later migration. Review the selected release's migration list against the installed revision and rehearse on a disposable copy.

Record the migration order, prerequisites, expected duration, rollback option and verified backup. During the approved window, drain writes and jobs as required. Have the authorized database operator apply the reviewed steps. Check schema compatibility, older data, a new synthetic submission and receiving-side readback before reopening.

Never remove the marker, delete volumes or use a Pi QA reset to force an upgrade. If a change fails midway, preserve the error and current state. Ask the database owner to determine whether the next step is a forward correction or restoration.

Use [Docker setup](../operations/docker.md) and [migration handoff](../architecture/data-and-migrations.md).

## Screen guide · Initialize a new, empty project only

![Authorized first installation from source](../assets/screenshots/maintainer/annotated/empty-install.png)

1 Build locally if applicable. 2 Start dependencies and wait for health. 3 Only after confirming the empty target, run initialization once. Inspect the result. Existing sites require the upgrade procedure.
