"""Host-only recovery operations for MDSystem Compose. Never overwrite a live DB."""
import argparse
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid

PROJECT = Path(__file__).resolve().parents[2]
FILES = ("postgres.dump", "media.tar.gz")


def number(key, default, maximum=3650):
    value = int(os.getenv(key, default))
    if not 1 <= value <= maximum:
        raise ValueError(key)
    return value


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def run(*args, cwd=PROJECT, output=None, source=None):
    # Suppress tool diagnostics that may include private paths, SQL or credentials.
    result = subprocess.run(args, cwd=cwd, check=True, stderr=subprocess.DEVNULL,
                            stdin=source or subprocess.DEVNULL, stdout=output or subprocess.PIPE)
    return result.stdout.decode().strip() if output is None else None


class Recovery:
    def __init__(self):
        self.project = os.getenv("BACKUP_PROJECT", "mdsystem")
        self.host = os.environ["BACKUP_HOST"]
        for label in (self.project, self.host):
            if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", label):
                raise ValueError("invalid label")
        self.tag = "mdsystem-" + self.project
        self.work = Path(os.environ["BACKUP_WORK_DIR"]).resolve(strict=True)
        password = Path(os.environ["RESTIC_PASSWORD_FILE"]).resolve(strict=True)
        if (not os.environ["RESTIC_REPOSITORY"] or not password.is_file()
                or password.stat().st_mode & 0o077 or password.is_relative_to(PROJECT)
                or self.work.is_relative_to(PROJECT) or self.work.stat().st_mode & 0o077):
            raise ValueError("private configuration required")
        self.compose = ("docker", "compose", "-p", self.project, "-f", "compose.yaml")
        self.filters = ("--host", self.host, "--tag", self.tag)
        self.stage = "configuration"

    def snapshots(self):
        return json.loads(run("restic", "snapshots", "--json", *self.filters)) or []

    def capture(self, directory):
        self.stage = "preflight"
        self.snapshots()
        pg = (*self.compose, "exec", "-T", "postgres", "sh", "-ec")
        media = (*self.compose, "exec", "-T", "patient")
        db_size = int(run(*pg, 'psql -X -Atqc "SELECT pg_database_size(current_database())" '
                               '-U "$POSTGRES_USER" -d "$POSTGRES_DB"'))
        media_size = int(run(*media, "du", "-sb", "/app/media").split()[0])
        reserve = number("BACKUP_FREE_MB", 512, 1048576) * 1024 ** 2
        if shutil.disk_usage(directory).free < db_size + media_size + reserve:
            raise RuntimeError("disk space")
        self.stage = "database"
        with (directory / FILES[0]).open("xb") as out:
            run(*pg, 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"', output=out)
        with (directory / FILES[0]).open("rb") as src:
            run(*self.compose, "exec", "-T", "postgres", "pg_restore", "--list", source=src)
        self.stage = "media"
        with (directory / FILES[1]).open("xb") as out:
            run(*media, "tar", "-C", "/app/media", "-czf", "-", ".", output=out)
        manifest = {"version": 1, "host": self.host, "project": self.project,
                    "created": int(time.time()), "sha256": {f: digest(directory / f) for f in FILES}}
        (directory / "manifest.json").write_text(json.dumps(manifest))
        self.validate(directory)
        self.stage = "upload"
        events = run("restic", "backup", "--json", *self.filters, ".", cwd=directory)
        snapshot = json.loads(events.splitlines()[-1])["snapshot_id"]
        if not re.fullmatch("[0-9a-f]{8,64}", snapshot):
            raise ValueError("snapshot")
        return snapshot

    def validate(self, directory):
        self.stage = "integrity"
        expected = {*FILES, "manifest.json"}
        if {p.name for p in directory.iterdir()} != expected or any(
                p.is_symlink() or not p.is_file() or not p.stat().st_size for p in directory.iterdir()):
            raise ValueError("invalid set")
        meta = json.loads((directory / "manifest.json").read_text())
        if meta["version"] != 1 or meta["host"] != self.host or meta["project"] != self.project:
            raise ValueError("wrong source")
        for name in FILES:
            if digest(directory / name) != meta["sha256"][name]:
                raise ValueError("digest mismatch")
        with tarfile.open(directory / FILES[1], "r|gz") as archive:
            for member in archive:
                path = Path(member.name)
                if path.is_absolute() or ".." in path.parts or not (member.isfile() or member.isdir()):
                    raise ValueError("unsafe media member")

    def restore(self, snapshot, directory):
        self.stage = "snapshot-selection"
        if not re.fullmatch("[a-f0-9]{64}", snapshot) or not any(
                item["id"] == snapshot for item in self.snapshots()):
            raise ValueError("unknown snapshot")
        self.stage = "download"
        run("restic", "restore", snapshot, "--target", str(directory))
        self.validate(directory)

    def drill(self, directory):
        self.stage = "isolated-database"
        # No ports, network, host mounts, Compose services or persistent volumes.
        name = "mds-drill-" + uuid.uuid4().hex
        container = run("docker", "run", "--detach", "--pull=never", "--network=none",
                        "--name", name, "--label", "mdsystem.recovery=drill",
                        "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "postgres:17-bookworm")
        try:
            for _ in range(60):
                try:
                    run("docker", "exec", container, "pg_isready", "-h", "127.0.0.1", "-U", "postgres")
                    break
                except subprocess.CalledProcessError:
                    time.sleep(1)
            else:
                raise RuntimeError("drill startup")
            with (directory / FILES[0]).open("rb") as src:
                run("docker", "exec", "-i", container, "pg_restore", "--exit-on-error", "--no-owner",
                    "--no-privileges", "-U", "postgres", "-d", "postgres", source=src)
            count = run("docker", "exec", container, "psql", "-U", "postgres", "-XAtqc",
                        "SELECT count(*) FROM pg_tables WHERE schemaname='public'")
            if int(count) < 1:
                raise ValueError("empty database")
        finally:
            run("docker", "rm", "-fv", container)

    def execute(self, action, snapshot):
        if action == "status":
            self.stage = "freshness"
            latest = max(datetime.fromisoformat(item["time"]).timestamp() for item in self.snapshots())
            age = time.time() - latest
            if age < 0 or age > number("BACKUP_MAX_AGE_MIN", 300, 525600) * 60:
                raise RuntimeError("stale snapshot or clock drift")
            return {"age_seconds": int(age)}
        if action == "list":
            self.stage = "listing"
            return [{"id": item["id"], "time": item["time"]} for item in self.snapshots()]
        if action == "check":
            self.stage = "repository-check"
            run("restic", "check", "--read-data")
            return
        if action == "retention":
            self.stage = "retention"
            policy = []
            for period, default in (("daily", 14), ("weekly", 8), ("monthly", 6)):
                policy.extend(["--keep-" + period, str(number("BACKUP_KEEP_" + period.upper(), default))])
            apply = os.getenv("BACKUP_APPLY_RETENTION") == "true"
            result = run("restic", "forget", "--json", *self.filters, "--group-by", "host,tags",
                         *policy, *([] if apply else ["--dry-run"]))
            return {"applied": apply, "removed_or_proposed": [
                s["id"] for group in (json.loads(result) or []) for s in (group.get("remove") or [])]}
        with tempfile.TemporaryDirectory(dir=self.work, prefix="mds-") as folder:
            directory = Path(folder)
            if action == "backup":
                return self.capture(directory)
            self.restore(snapshot, directory)
            if action == "drill":
                self.drill(directory)
            elif action == "recover":
                # Keep only a verified set and never overwrite existing data.
                target = self.work / ("recovered-" + uuid.uuid4().hex)
                directory.rename(target)
                return target.name


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["backup", "status", "list", "check", "retention", "drill", "recover"])
    parser.add_argument("--snapshot", default="")
    args = parser.parse_args()
    os.umask(0o077)
    tool = None
    try:
        import fcntl
        deploy = PROJECT / ".deploy"
        deploy.mkdir(exist_ok=True)
        with (deploy / "pull.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            tool = Recovery()
            result = tool.execute(args.action, args.snapshot)
        print(json.dumps({"event": "recovery." + args.action, "ok": True, "result": result}))
    except Exception as exc:
        print(json.dumps({"event": "recovery." + args.action, "ok": False,
                          "stage": tool.stage if tool else "configuration-or-lock",
                          "error": type(exc).__name__}), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
