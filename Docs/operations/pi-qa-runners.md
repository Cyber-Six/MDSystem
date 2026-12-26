# Raspberry Pi QA workflows

GitHub Actions has a manual **jrheypena** workflow and a manual **k1taru** workflow. Each deploys one selected application branch to its own persistent QA instance. Both Pis can deploy the same branch or different branches at the same time. Successful pushes to `deployment` and `development` deploy to jrheypena’s QA instance. The scheduled Raspy production deploy has its own checkout and Compose project.

## Identify both installations

Run these queries on each Pi as the owner. Confirm the local machine and GitHub runner registration before stopping any service.

```bash
hostname
uname -m
systemctl list-units 'actions.runner.*' --all
docker compose ls -a
docker volume ls --filter label=com.docker.compose.project=mdsystem
ss -ltn
```

Use `systemctl show <exact-runner-unit> -p User -p WorkingDirectory` and the repository’s **Settings → Actions → Runners** page to match the runner to its installation directory. Check the running app containers, Compose project, published ports, and source-labelled image revision. Back up the identified QA database and media before changing the runner or its configuration. [Database and media operations](docker.md)

On k1taru’s Pi, inspect `crontab -l`, `systemctl --user list-timers --all`, and system cron entries if the job runs under a different account. K1taru reported using cron. The repository also documents a systemd timer. Record the active scheduler’s command, working directory, Compose project, image tag, and portal ports without copying any credentials. The scheduled production deployment uses `/home/k1taru/srv/source/MDSystem`. [Raspy production setup](raspy-pull.md)

## Prepare the QA projects

- **jrheypena** uses `/srv/projects/MDSystem`, Compose project `mdsystem`, image tag `local`, and runner label `mdsystem-jrheypena`. Confirm these match the existing QA instance before adopting its volumes. Keep the current ports, typically `3000` and `3001`.
- **k1taru** uses `/srv/projects/MDSystem-qa`, Compose project `mdsystem-k1taru-qa`, image tag `k1taru-qa`, and runner label `mdsystem-k1taru`. Prepare a separate checkout and QA-only configuration. Set unused published ports such as `3100` and `3101`, and confirm the QA reverse proxy or network addresses point to them.
- Create or update the QA checkout from the revision that introduces these workflows before using a new runner. The Pi uses its QA checkout’s `compose.yaml`, `.env`, and SQL setup files for infrastructure. The workflow uses the selected branch’s pinned source for the application image. Review and update the Pi’s QA checkout separately when Compose or bootstrap SQL changes.
- Set `COMPOSE_PROJECT_NAME`, `MD_SYSTEM_IMAGE=mdsystem`, and `IMAGE_TAG` in each QA `.env` to match the values above. Keep `PATIENT_PORT` and `MEDICAL_PORT` distinct, with binds of `127.0.0.1` or `0.0.0.0` so localhost health checks can reach them. Configure independent QA PostgreSQL, Redis, session, and mail settings. Set an absolute `SCHEMA_SQL_PATH` and configure the startup administrator for QA.
- In **Settings → Secrets and variables → Actions → Variables**, set `JRHEYPENA_QA_PATIENT_URL`, `JRHEYPENA_QA_STAFF_URL`, `K1TARU_QA_PATIENT_URL`, and `K1TARU_QA_STAFF_URL` to their respective browser-reachable QA backends. Match the backend’s allowed origins to the QA portal URLs. The Docker build embeds the URLs in the browser bundles. Optional public Google and reCAPTCHA settings come from each QA checkout’s Compose build arguments.
- For Pi-local Playwright runs, put `e2e.private.env` in `/srv/projects/MDSystem` on jrheypena’s Pi and in `/home/k1taru/srv/source/MDSystem` on Raspy. Supply the absolute fixture paths shown in [the E2E guide](../testing/playwright-e2e.md#pi-local-sql-configuration). Automatic CI uses jrheypena’s file, and the separate **Playwright E2E** workflow selects the file for its target Pi. **Raspy Release** uses Actions secrets on GitHub-hosted runners.

For a fresh k1taru QA instance, initialize its database with synthetic data before the first named deploy:

```bash
cd /srv/projects/MDSystem-qa
docker compose -p mdsystem-k1taru-qa config --quiet
docker compose -p mdsystem-k1taru-qa up -d --wait postgres redis
docker compose -p mdsystem-k1taru-qa --profile setup run --rm schema-init
```

Use the existing database on jrheypena’s Pi. On both Pis, the database, schema marker, Redis, and media must use the standard project-scoped named volumes.

## Retire and register runners

1. Check **Actions** for active or queued legacy deployments and let active jobs finish before cutover. On jrheypena’s Pi, change into the verified old runner directory and run `sudo ./svc.sh stop` and `sudo ./svc.sh uninstall`. Remove the matching registration from **Settings → Actions → Runners → Remove** by running the on-screen removal command locally with its generated token. If the runner installation is unavailable, use **Force remove** for that specific GitHub entry after confirming its service is offline. Keep the old installation directory until the replacement is verified. [GitHub runner removal](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/remove-runners)
2. Publish the workflow definitions on the repository’s default branch, `deployment`, then merge them into `development` and any branch you want to select in **Use workflow from**. The cutover push may queue its checks and deployment while jrheypena’s replacement is offline. Configure both QA projects and GitHub variables before bringing their labelled runners online.
3. On each Pi, create a fresh installation directory separate from the QA checkout. From **Settings → Actions → Runners → New self-hosted runner**, choose **Linux** and **ARM64** and follow GitHub’s current download and verification commands. Run the provided registration command as the account that will run the service. Add `--name jrheypena --labels mdsystem-jrheypena` on jrheypena’s Pi, or `--name k1taru --labels mdsystem-k1taru` on k1taru’s Pi. Assign each custom label to one runner only. Keep registration and removal tokens local. [GitHub runner registration](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners)
4. Verify `docker info` and `docker compose version` work as the runner account, without sudo, against the intended local daemon. Confirm it can read the QA configuration and SQL files. From the fresh runner directory, install its service as that account and verify GitHub reports it **Idle** with the expected custom label plus **self-hosted**, **Linux**, and **ARM64**. [GitHub Linux service installation](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/configure-the-application?platform=linux)

   ```bash
   sudo ./svc.sh install "$(id -un)"
   sudo ./svc.sh start
   sudo ./svc.sh status
   ```

## Deploy, check, and reset

For the existing **CI** form, open **Actions → CI → Run workflow** and choose the branch under **Use workflow from**. The `deploy` and `reset-database` operations target jrheypena’s QA Pi. The selected branch needs the manual CI trigger.

Open **Actions → jrheypena** or **Actions → k1taru**. Select **Run workflow** and choose the branch under **Use workflow from**, leave the optional `branch` field empty, and select `deploy`. For an application branch that predates the workflow files, select a branch containing the workflows under **Use workflow from** and enter the application branch in the optional `branch` field. Use the same `branch` on both workflows to compare setups, or choose different branches for independent QA. The run summary shows the target, source SHA, health checks, and whether both portal images match. GitHub Actions serializes the deployment and reset jobs per Pi. If multiple jobs are waiting for a Pi, GitHub may replace an older pending job with the latest one.

If a job is queued, check the label, operating system, architecture, and service status. QA image builds retry Docker Hub TLS handshake timeouts up to three times with a short backoff; other build errors fail immediately. If retries are exhausted, check outbound HTTPS and DNS from the runner account, then rerun the deployment. If a portal health check fails, check `docker compose ps`, the named QA service logs, and the configured port. If the browser connects to the wrong backend, correct the target’s QA URL variables and redeploy the branch to rebuild its browser bundle. For rollback, create a branch at the last healthy commit and deploy it using the same named workflow after checking schema compatibility. Database migrations persist through an image rollback.

After editing the QA checkout's `.env`, select **Restart Server** to recreate the PostgreSQL, Redis, patient, staff, and email-worker containers with the current environment. The operation keeps the installed application image and named data volumes. Browser `VITE_*` settings are embedded in the image, so use **Deploy Server** to rebuild those. Changing `POSTGRES_PASSWORD` in `.env` does not change the password of a user in an existing PostgreSQL data volume; update that database user separately before restarting with a new password.

To reset, choose any branch containing the workflows under **Use workflow from**, select `reset-database` on the intended owner’s workflow and enter `DELETE_DATABASE`. The operation uses its installed image and reinitializes that QA project’s PostgreSQL database and schema marker. It keeps Redis and media. Confirm the target and backups before dispatching.

For cutover acceptance, run both workflows concurrently on the same branch, then on different branches. Verify the assigned runner and portal image SHA on each Pi. On a regular redeploy, check that a synthetic QA record remains. Verify the Raspy cron job or timer still points to the production project and that production continues to report its expected image and volumes.
