# MDSystem pull deployments on Raspy

The production checkout on Raspy is `/home/k1taru/srv/source/MDSystem` and uses the `mdsystem` Compose project. **Raspy Release** runs Jest coverage, portal builds, GUI smoke tests, puller unit tests, and the disposable database-backed Playwright core suite on GitHub-hosted runners. Both verification jobs must pass before a push to `development` or `frontend-jay` can publish an ARM64 image and release manifest. Fork and Dependabot pull requests run the checks that use no fixture secrets. The `mdsystem-pull.timer` checks GitHub every two minutes after each pull completes and selects releases from `development`.

The core suite decodes its SQL fixtures into the hosted runner’s temporary directory. Tests build the application and browser images and create a unique Compose project with fresh synthetic accounts and isolated database, Redis, and media volumes. The job removes its disposable resources, including after failure. Sanitized reports and service logs are uploaded as `raspy-playwright-core-<commit>` for seven days. GUI failure artifacts use `raspy-gui-failures-<commit>`.

## Move an existing Raspy checkout

Run these commands on Raspy as `k1taru`. Let any active pull finish first. If cron manages an older deployment, pause that entry and update its working directory before resuming it.

```bash
(
  set -eu
  old=/home/k1taru/MDSystem
  new=/home/k1taru/srv/source/MDSystem
  test -e "$old/.git"
  test ! -e "$new" && test ! -L "$new" || exit 1
  systemctl --user stop mdsystem-pull.timer
  case "$(systemctl --user show mdsystem-pull.service -p ActiveState --value)" in
    inactive|failed) ;;
    *) echo 'Wait for the current pull to finish before moving the checkout.' >&2; exit 1 ;;
  esac
  mkdir -p /home/k1taru/srv/source
  mv -T -- "$old" "$new"
)

cd /home/k1taru/srv/source/MDSystem
```

Update any absolute SQL paths in `.env` that still point inside the old checkout. If you run Playwright manually on Raspy, update the fixture paths in `e2e.private.env` too. Moving the whole directory carries `.env` and `.deploy` along. The `mdsystem` project keeps its existing Docker volumes and running services.

Once the change is on `development`, update the moved checkout and reinstall the user units. The diff check stops if the update includes Compose or migration changes, which need the separate database upgrade procedure below.

```bash
cd /home/k1taru/srv/source/MDSystem &&
git switch development &&
git fetch origin development &&
git diff --exit-code HEAD FETCH_HEAD -- compose.yaml schemas/migrations &&
git merge --ff-only FETCH_HEAD &&
bash scripts/raspy/install.sh &&
docker compose -p mdsystem config --quiet &&
docker compose -p mdsystem ps &&
python3 .deploy/tools/mdsystem-pull.py --dry-run
```

If the dry run verifies the candidate or reports the current release is healthy, resume the existing timer. If it is waiting for a successful hosted run, check **Raspy Release** and repeat the dry run after the image is published.

```bash
systemctl --user start mdsystem-pull.timer
systemctl --user list-timers --all mdsystem-pull.timer
journalctl --user -u mdsystem-pull.service -n 40 --no-pager
```

## Prepare GitHub

1. Configure the three Actions secrets below, then merge the workflow and puller into `development`. Protect `development` with the team's normal review and status checks. **Raspy Release** requires **verify** and **Disposable Playwright core** for publication. A successful first-attempt push run publishes the `mdsystem-raspy-<commit>` artifact. Pull requests run verification only.
2. If Raspy uses Google sign-in or reCAPTCHA, set the repository variables `RASPY_VITE_GOOGLE_CLIENT_ID` and `RASPY_VITE_RECAPTCHA_SITE_KEY` to the public build values used for this site's manual release before the first publication.
3. Create a fine-grained GitHub token scoped to `Cyber-Six/MDSystem` with **Contents: read**, **Actions: read**, and **Deployments: write**. Run the Docker credential setup separately as `k1taru` if the GHCR package is private. GitHub's container registry uses a classic PAT with `read:packages` for pulling a private package from outside Actions. Keep the GitHub API token and registry credentials separate.

GitHub builds and checks the image on `ubuntu-24.04-arm`. The Pi runs the published digest. The allowlist below controls which trusted GitHub users can authorize a pull through their successful push runs.

From a terminal with the GitHub CLI and access to manage repository secrets, use the reviewed E2E files on that machine. Use schema, reference data, and synthetic fixtures. Exclude production records, credentials, and database backups. Set the paths in the first three lines to your fixture locations.

```bash
(
  set -euo pipefail
  schema=/absolute/path/to/MDSystem093026.sql
  post_build=/absolute/path/to/post_build_setup.sql
  startup=/absolute/path/to/startup.sql

  gzip -c -- "$schema" | base64 -w 0 | gh secret set RASPY_E2E_SCHEMA_SQL --repo Cyber-Six/MDSystem
  gzip -c -- "$post_build" | base64 -w 0 | gh secret set RASPY_E2E_POST_BUILD_SQL --repo Cyber-Six/MDSystem
  gzip -c -- "$startup" | base64 -w 0 | gh secret set RASPY_E2E_STARTUP_SQL --repo Cyber-Six/MDSystem
)
```

Each encoded fixture must fit the [48 KB Actions secret limit](https://docs.github.com/en/actions/reference/security/secrets#limits-for-secrets). Missing or invalid fixtures fail the core job and block publication.

## Install on Raspy

Run as `k1taru` from the existing checkout. These commands copy the reviewed puller and units and adopt the current healthy image. The timer is still disabled at this point.

```bash
cd /home/k1taru/srv/source/MDSystem
git switch development
git pull --ff-only origin development
bash scripts/raspy/install.sh
python3 .deploy/tools/mdsystem-pull.py --adopt-running
```

Adoption requires the running patient, staff, and email-worker containers to share one source-labelled ARM64 image. It uses the `compose.yaml` from that image's source revision as the baseline. It creates the local tag `mdsystem:raspy-current` for the healthy image. Set these two values in `/home/k1taru/srv/source/MDSystem/.env` after adoption succeeds:

```dotenv
MD_SYSTEM_IMAGE=mdsystem
IMAGE_TAG=raspy-current
```

Create the private token and actor files:

```bash
umask 077
nano .deploy/config/github-token
nano .deploy/config/actors
chmod 600 .deploy/config/github-token .deploy/config/actors
```

The token file contains only the raw GitHub token. The actors file contains one approved GitHub login per line, for example `K1taru` if that is the login shown as the actor on the successful release run.

With those files configured, adoption reports verified releases as manual deployments to `production-raspy`. Raspy checks the running image digest against the approved hosted release manifest and checks that both portals, PostgreSQL, and Redis are healthy before posting success. The next poll retries a queued report if GitHub is unavailable. Adoption can still record a local baseline when no matching release manifest is available.

## Verify and enable

1. Confirm the hosted run passed for the exact `development` SHA and published its manifest and ARM64 image. Run `python3 .deploy/tools/mdsystem-pull.py --dry-run` and look for `Verified candidate`. If it says `Already running healthy`, the Pi is already on that SHA. A candidate must differ from the adopted baseline to exercise the artifact and image checks.
2. Verify the candidate in a disposable staging deployment with synthetic data, a separate Compose project, and unused loopback ports. Use a separate directory and `.env` for staging. A failed verification run must leave the baseline image running. When a candidate is ready to deploy, start one observed pull on Raspy:

   ```bash
   systemctl --user start mdsystem-pull.service
   journalctl --user -u mdsystem-pull.service -n 40 --no-pager
   docker compose ps
   ```

3. Confirm both portals respond and that **Deployments → `production-raspy`** shows success for the correct SHA. Then enable polling and allow the user service manager to run after logout and reboot:

   ```bash
   sudo loginctl enable-linger k1taru
   systemctl --user enable --now mdsystem-pull.timer
   systemctl --user list-timers --all mdsystem-pull.timer
   ```

The puller checks the latest `development` SHA, the approving push run, the Actions artifact checksum, and the pulled image digest and source label. It backs up PostgreSQL and media to `~/srv/backups/MDSystem`, updates the three app containers, and checks their image plus both local portals. It restores the previous app image if activation fails. It retains backups on the Pi and reports failure instead of repeatedly attempting the same failed revision.

If the hosted run fails, fix the problem and publish a new `development` commit. The release gate accepts successful first attempts for the exact current commit.

If a release changes `compose.yaml` or the tracked migrations, the puller leaves the current release running. Review the differences and deploy those changes through the existing database upgrade procedure. With the timer stopped, adopt the healthy updated image using `--adopt-running` before resuming automatic pulls. Update the installed copy of the puller by rerunning the installer after reviewing changes to `scripts/raspy/`.

To report a release that was adopted before manual reporting was available, install the updated puller and rerun adoption. This checks the running release without recreating its containers.

```bash
cd /home/k1taru/srv/source/MDSystem
bash scripts/raspy/install.sh
python3 .deploy/tools/mdsystem-pull.py --adopt-running
```

[GitHub deployment history](https://github.com/Cyber-Six/MDSystem/deployments) · [GitHub package access](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)
