# Release and configuration changes

## Plan the change

Identify the exact commit, published image digest, target architecture, mobile compatibility, previous working version and configuration references. Confirm the change window, approval, rollback owner, recovery limits and acceptance tests. Check whether a push can trigger deployment to a named QA host.

Use the intended environment on a trusted machine. Run `npm run check:env` and, for production, `npm run check:production`. Review blocks and warnings without printing secrets. Validate Compose with `docker compose config --quiet`. These checks cannot establish the live certificate, provider delivery or actual runtime state.

## Choose the correct change method

- Web API origins, Google client ID and reCAPTCHA site key are frontend build inputs. A corrected value may require rebuilding and publishing the web assets.
- Runtime environment changes require recreation of affected containers. Restarting an existing container does not load a revised environment file.
- For a verified local Compose deployment, `docker compose up -d patient staff scheduler email-worker` applies the selected service definitions. Confirm image selection first. Use the established deployment workflow for managed releases instead of mixing procedures.
- On the configured Raspy pull host, `python3 .deploy/tools/mdsystem-pull.py --dry-run` checks for a candidate. A verified candidate still needs staging checks. A migration or changed base configuration can require manual adoption.

## Accept or hold

Confirm both portal builds and API revisions, scheduler heartbeat and email processing. Test sign-in, denied access, a cross-portal read, media, mobile connectivity and socket reconnect. Confirm external delivery only through an approved test channel.

Hold reopening if permissions, clinical readback, worker freshness or recovery readiness are uncertain. Record the actual version, decision and responsible owner.

See [CI and deployment](../operations/ci-and-deployment.md), [Raspy pull](../operations/raspy-pull.md) and [production acceptance](../operations/production-handover.md).

## Screen guide · Validate the intended configuration

![Trusted release root](../assets/screenshots/maintainer/annotated/release-checks.png)

1 Validate environment names. 2 Run the production check for the production target. 3 Validate Compose quietly. Resolve blocks before release. Verify actual services separately.
