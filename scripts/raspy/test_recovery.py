import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import recovery


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        key = self.root / "fixture"
        key.touch(mode=0o600)
        self.work = self.root / "staging"
        self.work.mkdir(mode=0o700)
        env = patch.dict(os.environ, {"BACKUP_HOST": "test", "BACKUP_PROJECT": "clinic",
                        "RESTIC_REPOSITORY": "fixture", "RESTIC_PASSWORD_FILE": str(key),
                        "BACKUP_WORK_DIR": str(self.work)}, clear=True)
        env.start()
        self.addCleanup(env.stop)
        # Windows does not implement POSIX permission bits.
        mode = patch.object(Path, "stat", autospec=True, side_effect=self.mode_stub)
        if os.name == "nt":
            mode.start()
        try:
            self.tool = recovery.Recovery()
        finally:
            if os.name == "nt":
                mode.stop()
        runner = patch("recovery.run", side_effect=self.fake)
        self.run_cmd = runner.start()
        self.addCleanup(runner.stop)
        space = patch("recovery.shutil.disk_usage")
        self.space = space.start()
        self.addCleanup(space.stop)
        self.space.return_value.free = 2**32
        self.member = "./fixture.txt"
        self.snapshot = "a" * 64

    @staticmethod
    def mode_stub(path, **kwargs):
        st = os.stat(path, **kwargs)
        return os.stat_result((st.st_mode & ~0o077, *st[1:]))

    def fake(self, *args, output=None, cwd=None, **kwargs):
        if "snapshots" in args:
            return json.dumps([{"id": self.snapshot, "time": "fixture"}])
        if "backup" in args:
            self.bundle = {p.name: p.read_bytes() for p in cwd.iterdir()}
            return json.dumps({"snapshot_id": self.snapshot})
        if "restore" in args:
            for name, data in self.bundle.items():
                (Path(args[-1]) / name).write_bytes(data)
        if "forget" in args:
            return "[]"
        if output and "tar" in args:
            with tarfile.open(fileobj=output, mode="w:gz") as archive:
                item = tarfile.TarInfo(self.member)
                item.size = 4
                archive.addfile(item, io.BytesIO(b"test"))
        elif output:
            output.write(b"PGDMP-fixture")
        if "run" in args:
            return "disposable-id"
        return "10"

    def test_capture_restore_and_cleanup(self):
        self.assertEqual(self.tool.execute("backup", ""), self.snapshot)
        self.assertEqual(list(self.work.iterdir()), [])
        name = self.tool.execute("recover", self.snapshot)
        self.assertEqual((self.work / name / "postgres.dump").read_bytes(), b"PGDMP-fixture")
        self.assertNotEqual(name, self.tool.execute("recover", self.snapshot))

    def test_corrupt_snapshot(self):
        self.tool.execute("backup", "")
        self.bundle["postgres.dump"] = b"corrupt"
        with self.assertRaises(ValueError):
            self.tool.execute("drill", self.snapshot)
        self.assertFalse(any("run" in c.args for c in self.run_cmd.call_args_list))
        self.assertEqual(list(self.work.iterdir()), [])

    def test_wrong_snapshot(self):
        for value in ["latest", "b" * 64, "--help", ""]:
            with self.assertRaises(ValueError):
                self.tool.execute("recover", value)
        self.assertFalse(any("restore" in c.args for c in self.run_cmd.call_args_list))

    def test_reject_traversal(self):
        self.member = "../outside"
        with self.assertRaises(ValueError):
            self.tool.execute("backup", "")
        self.assertFalse(any("backup" in c.args for c in self.run_cmd.call_args_list))

    def test_low_disk(self):
        self.space.return_value.free = 1
        with self.assertRaises(RuntimeError):
            self.tool.execute("backup", "")
        self.assertEqual(list(self.work.iterdir()), [])

    @patch("recovery.time.time", return_value=7200)
    def test_status_fails_for_empty_or_stale_repository(self, _now):
        self.run_cmd.return_value = "[]"
        self.run_cmd.side_effect = None
        with self.assertRaises(ValueError):
            self.tool.execute("status", "")
        self.run_cmd.return_value = '[{"time":"1970-01-01T01:00:00Z"}]'
        self.assertEqual(self.tool.execute("status", ""), {"age_seconds": 3600})
        os.environ["BACKUP_MAX_AGE_MIN"] = "30"
        with self.assertRaises(RuntimeError):
            self.tool.execute("status", "")

    def test_restore_failure_cleans_only_new_container(self):
        self.tool.execute("backup", "")

        def fail(*args, **kwargs):
            if "pg_restore" in args:
                raise subprocess.CalledProcessError(1, "pg_restore")
            return self.fake(*args, **kwargs)

        self.run_cmd.side_effect = fail
        with self.assertRaises(subprocess.CalledProcessError):
            self.tool.execute("drill", self.snapshot)
        self.run_cmd.assert_called_with("docker", "rm", "-fv", "disposable-id")
        self.assertEqual(list(self.work.iterdir()), [])

    def test_drill_is_isolated(self):
        self.tool.execute("backup", "")
        self.tool.execute("drill", self.snapshot)
        command = next(c.args for c in self.run_cmd.call_args_list if "run" in c.args)
        self.assertIn("--network=none", command)
        self.assertNotIn("-v", command)
        self.run_cmd.assert_called_with("docker", "rm", "-fv", "disposable-id")

    def test_retention_is_preview_and_scoped(self):
        os.environ["BACKUP_KEEP_DAILY"] = "20"
        self.assertFalse(self.tool.execute("retention", "")["applied"])
        args = self.run_cmd.call_args.args
        for value in ("--dry-run", "20", "mdsystem-clinic", "test"):
            self.assertIn(value, args)
        os.environ["BACKUP_KEEP_DAILY"] = "0"
        with self.assertRaises(ValueError):
            self.tool.execute("retention", "")
