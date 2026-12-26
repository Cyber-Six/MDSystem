#!/usr/bin/env python3
"""Deploy the verified development image to the existing MDSystem Compose project."""

import argparse
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile


REPOSITORY = "Cyber-Six/MDSystem"
BRANCH = "development"
WORKFLOW = "raspy-release.yml"
IMAGE = "ghcr.io/cyber-six/mdsystem"
CURRENT_IMAGE = "mdsystem:raspy-current"
PREVIOUS_IMAGE = "mdsystem:raspy-previous"
ENVIRONMENT = "production-raspy"
SERVICES = ("patient", "staff", "email-worker", "scheduler")
SHA = re.compile(r"[0-9a-f]{40}")
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def git(project, *args):
    return subprocess.check_output(["git", *args], cwd=project)


def install_inputs(project, revision):
    tree = git(project, "ls-tree", "-r", "--full-tree", revision, "--", "compose.yaml", "schemas/migrations", "schemas/MDSystem_additionals.sql")
    return checksum(tree)


def write_manifest():
    revision = os.environ["GITHUB_SHA"]
    digest = os.environ["DIGEST"]
    if not SHA.fullmatch(revision) or not DIGEST.fullmatch(digest):
        raise RuntimeError("GitHub did not provide a valid revision and image digest")
    manifest = {
        "revision": revision,
        "run_id": int(os.environ["GITHUB_RUN_ID"]),
        "image": f"{IMAGE}@{digest}",
        "inputs_sha256": install_inputs(Path.cwd(), revision),
    }
    (Path(os.environ["RUNNER_TEMP"]) / "release.json").write_text(json.dumps(manifest) + "\n")


def read_manifest(archive, artifact, revision, run_id):
    if artifact.get("digest") != f"sha256:{checksum(archive)}":
        raise RuntimeError("Release artifact checksum mismatch")
    with zipfile.ZipFile(io.BytesIO(archive)) as files:
        entries = files.infolist()
        if len(entries) != 1 or entries[0].filename != "release.json" or entries[0].file_size > 4096:
            raise RuntimeError("Unexpected release artifact contents")
        manifest = json.loads(files.read(entries[0]))
    image = manifest.get("image", "")
    if (manifest.get("revision") != revision or manifest.get("run_id") != run_id
            or not image.startswith(f"{IMAGE}@") or not DIGEST.fullmatch(image.split("@", 1)[1])
            or not re.fullmatch(r"[0-9a-f]{64}", manifest.get("inputs_sha256", ""))):
        raise RuntimeError("Release manifest does not match the approved run")
    return manifest


class HttpsRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        if urllib.parse.urlsplit(url).scheme != "https":
            raise RuntimeError("GitHub returned a non-HTTPS artifact redirect")
        return super().redirect_request(request, response, code, message, headers, url)


class GitHub:
    def __init__(self, config):
        token_path = config / "github-token"
        if token_path.stat().st_mode & 0o077 or token_path.stat().st_uid != os.getuid():
            raise RuntimeError("github-token must be owned by this user with mode 600")
        self.token = token_path.read_text().strip()
        self.actors = {name.casefold() for name in (config / "actors").read_text().split()}
        if not self.token or not self.actors:
            raise RuntimeError("Configure the GitHub token and approved release actors")
        self.opener = urllib.request.build_opener(HttpsRedirect())

    def request(self, path, data=None, archive=False):
        request = urllib.request.Request(
            f"https://api.github.com/repos/{REPOSITORY}/{path}",
            data=json.dumps(data).encode() if data is not None else None,
            headers={"Accept": "application/vnd.github+json", "Content-Type": "application/json"},
        )
        # urllib does not forward unredirected headers to artifact storage.
        request.add_unredirected_header("Authorization", f"Bearer {self.token}")
        try:
            with self.opener.open(request, timeout=30) as response:
                data = response.read(2_000_001)
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"GitHub request {path.split('?')[0]} failed with HTTP {error.code}") from None
        except (urllib.error.URLError, TimeoutError):
            raise RuntimeError("GitHub is unreachable") from None
        if len(data) > 2_000_000:
            raise RuntimeError("GitHub response exceeds the expected size")
        return data if archive else json.loads(data)

    def head(self):
        revision = self.request(f"git/ref/heads/{BRANCH}")["object"]["sha"]
        if not SHA.fullmatch(revision):
            raise RuntimeError("GitHub returned an invalid branch revision")
        return revision

    def release(self, revision, allow_missing_artifact=False):
        query = urllib.parse.urlencode({"branch": BRANCH, "event": "push", "head_sha": revision, "per_page": 10})
        runs = self.request(f"actions/workflows/{WORKFLOW}/runs?{query}")["workflow_runs"]
        run = next((run for run in runs if (
            run["head_sha"] == revision and run["head_branch"] == BRANCH and run["event"] == "push"
            and run["status"] == "completed" and run["conclusion"] == "success" and run["run_attempt"] == 1
            and (run.get("head_repository") or {}).get("full_name", "").casefold() == REPOSITORY.casefold()
            and (run.get("actor") or {}).get("login", "").casefold() in self.actors
        )), None)
        if run is None:
            return None
        artifacts = self.request(f"actions/runs/{run['id']}/artifacts")["artifacts"]
        artifacts = [artifact for artifact in artifacts if artifact["name"] == f"mdsystem-raspy-{revision}"
                     and not artifact["expired"]]
        if not artifacts and allow_missing_artifact:
            return None
        if len(artifacts) != 1:
            raise RuntimeError("Exactly one unexpired artifact is required for the approved run")
        artifact = artifacts[0]
        archive = self.request(f"actions/artifacts/{artifact['id']}/zip", archive=True)
        return read_manifest(archive, artifact, revision, run["id"])

    def deployment(self, release, adoption_id=None):
        payload = {"source": "mdsystem-pull", "image": release["image"], "run_id": release["run_id"]}
        if adoption_id is not None:
            payload.update(trigger="manual", adoption_id=adoption_id)
            # A previous POST may have succeeded before the response was lost.
            query = urllib.parse.urlencode({"sha": release["revision"], "environment": ENVIRONMENT, "per_page": 100})
            for existing in self.request(f"deployments?{query}"):
                if existing.get("payload") == payload:
                    return existing["id"]
        return self.request("deployments", {
            "ref": release["revision"], "environment": ENVIRONMENT, "production_environment": True,
            "auto_merge": False, "required_contexts": [],
            "payload": payload,
        })["id"]

    def status(self, deployment, run_id, status, description):
        self.request(f"deployments/{deployment}/statuses", {
            "state": status, "description": description,
            "environment_url": "https://mdsystem.k1taru.space",
            "log_url": f"https://github.com/{REPOSITORY}/actions/runs/{run_id}",
        })


class Host:
    def __init__(self, project):
        self.project = project

    def docker(self, *args, output=None):
        try:
            if output is not None:
                subprocess.run(["docker", *args], cwd=self.project, stdout=output, stderr=subprocess.PIPE, check=True)
                return None
            return subprocess.check_output(["docker", *args], cwd=self.project, text=True, stderr=subprocess.PIPE).strip()
        except subprocess.CalledProcessError as error:
            operation = f"compose {args[5]}" if args[0] == "compose" else " ".join(args[:2])
            raise RuntimeError(f"Docker {operation} failed (exit {error.returncode})") from None

    def compose(self, *args, output=None):
        return self.docker("compose", "-p", "mdsystem", "-f", "compose.yaml", *args, output=output)

    def image(self, ref):
        info = self.docker("image", "inspect", "--format",
                           '{{.Id}}|{{.Os}}/{{.Architecture}}|{{index .Config.Labels "org.opencontainers.image.revision"}}|{{json .RepoDigests}}', ref)
        image_id, platform, revision, digests = info.split("|", 3)
        if platform != "linux/arm64" or not SHA.fullmatch(revision):
            raise RuntimeError("Image must be Linux ARM64 with a full source revision label")
        return image_id, revision, json.loads(digests) or []

    def running(self):
        images = set()
        for service in SERVICES:
            container = self.compose("ps", "-q", service)
            if not container or "\n" in container:
                raise RuntimeError(f"Expected exactly one running {service} container")
            image = self.docker("inspect", "--format", "{{.Image}}", container)
            images.add(image)
        if len(images) != 1:
            raise RuntimeError("The application containers do not share a single image")
        return images.pop()

    def healthy(self, image):
        try:
            if self.running() != image:
                return False
            for service in ("postgres", "redis"):
                container = self.compose("ps", "-q", service)
                if not container or self.docker("inspect", "--format", "{{.State.Health.Status}}", container) != "healthy":
                    return False
            for port in (3000, 3001):
                connection = http.client.HTTPConnection("127.0.0.1", port, timeout=4)
                try:
                    connection.request("GET", "/")
                    if connection.getresponse().status != 200:
                        return False
                finally:
                    connection.close()
            return True
        except (OSError, RuntimeError, http.client.HTTPException, subprocess.CalledProcessError):
            return False

    def candidate(self, release):
        self.docker("pull", release["image"])
        image_id, revision, digests = self.image(release["image"])
        if revision != release["revision"] or release["image"] not in digests:
            raise RuntimeError("Pulled image revision or repository digest does not match the manifest")
        return image_id

    def backup(self, revision):
        root = Path.home() / "srv/backups/MDSystem"
        root.mkdir(parents=True, exist_ok=True)
        database_bytes = int(self.compose("exec", "-T", "postgres", "sh", "-ec",
                                          'psql -X -Atqc "SELECT pg_database_size(current_database())" '
                                          '-U "$POSTGRES_USER" -d "$POSTGRES_DB"'))
        media_bytes = int(self.compose("exec", "-T", "patient", "du", "-sb", "/app/media").split()[0])
        if shutil.disk_usage(root).free < database_bytes + media_bytes:
            raise RuntimeError("Insufficient disk space for the pre-deployment database and media backup")
        with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=root) as temporary:
            directory = Path(temporary)
            with (directory / "postgres.dump").open("wb") as output:
                self.compose("exec", "-T", "postgres", "sh", "-ec",
                             'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"', output=output)
            with (directory / "media.tar.gz").open("wb") as output:
                self.compose("exec", "-T", "patient", "tar", "-C", "/app/media", "-czf", "-", ".", output=output)
            target = root / f"{time.time_ns()}-{revision[:12]}"
            directory.rename(target)
            print(f"Saved pre-deployment backup to {target}", flush=True)

    def activate(self, image):
        self.docker("image", "tag", image, CURRENT_IMAGE)
        self.compose("up", "-d", "--no-deps", "--no-build", "--pull", "never", "--force-recreate", *SERVICES)
        for attempt in range(15):
            if self.healthy(image):
                return
            if attempt < 14:
                time.sleep(4)
        raise RuntimeError("The portals did not become healthy with the expected image")


def save_state(path, state):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temporary:
        json.dump(state, temporary)
    os.replace(temporary.name, path)


def report(host, github, state_path, state):
    if event := state.get("report"):
        if adoption_id := event.get("adoption_id"):
            if not host.healthy(state["image"]):
                raise RuntimeError("The adopted release must be running and healthy before reporting success")
            if "deployment" not in event:
                revision = state["revision"]
                release = github.release(revision, allow_missing_artifact=True)
                _, _, digests = host.image(state["image"])
                if release is None or release["image"] not in digests or release["inputs_sha256"] != state["inputs_sha256"]:
                    print(f"Adopted {revision[:12]} locally without reporting: no matching verified release manifest", flush=True)
                    del state["report"]
                    save_state(state_path, state)
                    return
                event["deployment"] = github.deployment(release, adoption_id=adoption_id)
                event["run_id"] = release["run_id"]
                save_state(state_path, state)
                if not host.healthy(state["image"]):
                    raise RuntimeError("The adopted release must be running and healthy before reporting success")
        github.status(event["deployment"], event["run_id"], event["status"], event["description"])
        if event["status"] == "success":
            state["reported_revision"] = state["revision"]
        del state["report"]
        save_state(state_path, state)
        if event.get("adoption_id"):
            print(f"Reported manual deployment {event['deployment']} to {ENVIRONMENT}", flush=True)


def adopt_running(host, config, state_path, state):
    if state.get("pending") or (state.get("report") and not state["report"].get("adoption_id")):
        raise RuntimeError("Finish pending deployment recovery or reporting before adopting a baseline")
    image, revision, _ = host.image(host.running())
    compose = (host.project / "compose.yaml").read_bytes()
    if compose != git(host.project, "show", f"{revision}:compose.yaml") or not host.healthy(image):
        raise RuntimeError("Running portals must be healthy and use the Compose file from the tagged revision")
    host.docker("image", "tag", image, CURRENT_IMAGE)
    baseline = {"image": image, "revision": revision, "compose_sha256": checksum(compose),
                "inputs_sha256": install_inputs(host.project, revision)}
    if state.get("image") == image and state.get("revision") == revision:
        baseline.update({key: state[key] for key in ("report", "reported_revision") if key in state})
    if (baseline.get("reported_revision") != revision and "report" not in baseline
            and all((config / name).exists() for name in ("github-token", "actors"))):
        baseline["report"] = {"adoption_id": uuid.uuid4().hex, "status": "success",
                              "description": f"Raspy verified manually deployed {revision[:12]} on both portals"}
    save_state(state_path, baseline)
    print(f"Adopted {revision[:12]}. Set MD_SYSTEM_IMAGE=mdsystem and IMAGE_TAG=raspy-current in .env.", flush=True)
    if "report" in baseline:
        try:
            report(host, GitHub(config), state_path, baseline)
        except (OSError, RuntimeError, ValueError, KeyError, zipfile.BadZipFile) as error:
            print(f"GitHub deployment report queued for retry: {error}", file=sys.stderr, flush=True)


def finish(state_path, state, status, description):
    pending = state.pop("pending")
    if status == "success":
        state.update(image=pending["image"], revision=pending["revision"])
        state.pop("failed_revision", None)
    else:
        state["failed_revision"] = pending["revision"]
    state["report"] = {"deployment": pending["deployment"], "run_id": pending["run_id"],
                       "status": status, "description": description}
    save_state(state_path, state)
    print(description, flush=True)


def rollback(host, github, state_path, state):
    try:
        host.activate(state["image"])
    except (RuntimeError, subprocess.CalledProcessError):
        pending = state["pending"]
        github.status(pending["deployment"], pending["run_id"], "error",
                      "Rollback could not be verified. Operator action required.")
        raise RuntimeError("Rollback could not be verified; pending recovery was retained") from None
    finish(state_path, state, "failure", f"Update rolled back to {state['revision'][:12]}")
    report(host, github, state_path, state)


def poll(host, github, state_path, state, dry_run):
    if checksum((host.project / "compose.yaml").read_bytes()) != state["compose_sha256"]:
        raise RuntimeError("Local compose.yaml changed; review the update and adopt the running release")
    config = json.loads(host.compose("config", "--format", "json", "--no-env-resolution", *SERVICES))
    services = config["services"]
    if any(services.get(service, {}).get("image") != CURRENT_IMAGE for service in SERVICES):
        raise RuntimeError("Set MD_SYSTEM_IMAGE=mdsystem and IMAGE_TAG=raspy-current in .env")
    if not dry_run:
        report(host, github, state_path, state)
        if "pending" in state:
            rollback(host, github, state_path, state)
            return
    if not host.healthy(state["image"]):
        raise RuntimeError("The recorded baseline is not running and healthy")
    revision = github.head()
    if revision == state["revision"]:
        print(f"Already running healthy development {revision[:12]}", flush=True)
        return
    if revision == state.get("failed_revision") and not dry_run:
        print(f"Keeping the previous release after the failed rollout of {revision[:12]}", flush=True)
        return
    release = github.release(revision)
    if release is None:
        print(f"Waiting for an approved successful run for development {revision[:12]}", flush=True)
        return
    if release["inputs_sha256"] != state["inputs_sha256"]:
        raise RuntimeError("Compose or migrations changed; review and deploy this release manually before adopting it")
    image = host.candidate(release)
    if dry_run:
        print(f"Verified candidate {revision[:12]} at {release['image']}; containers were left running", flush=True)
        return
    host.backup(state["revision"])
    if github.head() != revision:
        raise RuntimeError("Development advanced during preparation; the next poll will check the new revision")
    deployment = github.deployment(release)
    github.status(deployment, release["run_id"], "in_progress", f"Installing {revision[:12]} on Raspy")
    if github.head() != revision:
        github.status(deployment, release["run_id"], "inactive", "Development advanced before activation")
        print("Development advanced before activation; keeping the running image", flush=True)
        return
    host.docker("image", "tag", state["image"], PREVIOUS_IMAGE)
    state["pending"] = {"revision": revision, "image": image, "deployment": deployment, "run_id": release["run_id"]}
    save_state(state_path, state)
    try:
        host.activate(image)
    except (RuntimeError, subprocess.CalledProcessError):
        rollback(host, github, state_path, state)
        raise RuntimeError("Activation failed; previous deployment restored") from None
    finish(state_path, state, "success", f"Raspy verified development {revision[:12]} on both portals")
    report(host, github, state_path, state)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write-manifest", action="store_true", help="Write the release manifest in hosted CI")
    mode.add_argument("--adopt-running", action="store_true", help="Adopt the healthy image and report a verified manual release")
    mode.add_argument("--dry-run", action="store_true", help="Verify the next image without switching containers")
    args = parser.parse_args()
    if args.write_manifest:
        write_manifest()
        return
    # Both scripts/raspy and the installed .deploy/tools are two levels below the checkout.
    project = Path(__file__).resolve().parents[2]
    deploy = project / ".deploy"
    state_path = deploy / "state.json"
    host = Host(project)
    import fcntl  # Only the Linux deployment host takes the lock.
    os.umask(0o077)
    with (deploy / "pull.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        state = json.loads(state_path.read_text()) if state_path.exists() else {}
        if args.adopt_running:
            adopt_running(host, deploy / "config", state_path, state)
            return
        if not state:
            raise RuntimeError("Adopt the healthy running release before polling")
        poll(host, GitHub(deploy / "config"), state_path, state, args.dry_run)


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, KeyError, subprocess.CalledProcessError, zipfile.BadZipFile) as error:
        sys.exit(str(error))
