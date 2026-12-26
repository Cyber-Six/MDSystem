# Environment and access

## Identify the installation

Record the public patient and staff origins, mobile API origin, reverse proxy, deployment host, Compose project, release source and on-call contacts. Confirm whether the site uses locally built containers, published images, named Pi QA workflows or the Raspy pull service. Use one authorized release path at a time.

## Confirm where commands will run

Run the following observation commands in the intended checkout. Examples assume Docker Compose v2. Use the deployment's actual project name, files and environment options consistently. An active Docker context can point at another host.

- `git rev-parse --short HEAD` identifies the checkout. A deployed image can come from a different commit.
- `git status --short` identifies local changes. Preserve them and resolve ownership before replacing a checkout.
- `docker context show` identifies the selected Docker context. Verify the endpoint against the site inventory.
- `docker compose ls` shows known running projects. Compare the expected project name with the approved installation.
- `docker compose config --services` lists the selected services without printing their full configuration. A missing variable can stop this check before service discovery.

If the project is absent or unfamiliar, stop before starting containers. A different working directory, project name or deployment file can select fresh volumes and produce an apparently empty installation.

## Take custody

Confirm separate access to the source repository, release registry, host, deployment logs, monitoring and backup repository. Verify the next operator can access the approved vault and recovery material independently. Record ownership references and renewal dates, never secret values.

Confirm a separate disposable test environment exists with its own data, ports, delivery controls and storage. Keep it distinct from the default project named mdsystem. Test account and database operations there first.

Use the [asset inventory](../turnover/assets.md) for custody and the [deployment guide](../operations/docker.md) for required tools.

## Screen guide · Confirm the deployment target

![Trusted checkout and deployment account](../assets/screenshots/maintainer/annotated/confirm-target.png)

1 Compare the revision. 2 Preserve local changes. 3 Confirm Docker context. 4 Match the project. 5 Compare configured services. Stop on any mismatch. Use site-specific Compose options throughout.
