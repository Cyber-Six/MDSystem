import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import urllib.request
import zipfile


spec = importlib.util.spec_from_file_location("pull", Path(__file__).with_name("mdsystem-pull.py"))
pull = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pull)

OLD = "a" * 40
NEW = "b" * 40
INPUTS = "c" * 64
IMAGE = f"{pull.IMAGE}@sha256:{'d' * 64}"
RELEASE = {"revision": NEW, "image": IMAGE, "run_id": 123, "inputs_sha256": INPUTS}


def artifact(manifest):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w") as archive:
        archive.writestr("release.json", json.dumps(manifest))
    data = stream.getvalue()
    metadata = {"id": 42, "name": f"mdsystem-raspy-{NEW}", "digest": f"sha256:{pull.checksum(data)}",
                "expired": False}
    return data, metadata


class SelectionTests(unittest.TestCase):
    def test_notification_schema_is_part_of_release_inputs(self):
        with patch.object(pull, "git", return_value=b"tree") as git:
            pull.install_inputs(Path("."), NEW)
        self.assertIn("schemas/MDSystem_additionals.sql", git.call_args.args)

    def setUp(self):
        self.github = object.__new__(pull.GitHub)
        self.github.actors = {"maintainer"}
        self.run = {
            "id": 123, "head_sha": NEW, "head_branch": "development", "event": "push",
            "status": "completed", "conclusion": "success", "run_attempt": 1,
            "head_repository": {"full_name": pull.REPOSITORY}, "actor": {"login": "Maintainer"},
        }

    def test_successful_run_supplies_one_immutable_image(self):
        data, metadata = artifact(RELEASE)
        self.github.request = Mock(side_effect=[{"workflow_runs": [self.run]}, {"artifacts": [metadata]}, data])
        self.assertEqual(self.github.release(NEW), RELEASE)
        self.github.request.assert_called_with("actions/artifacts/42/zip", archive=True)

    def test_ineligible_workflow_runs_are_ignored(self):
        for overrides in ({"conclusion": "failure"}, {"status": "in_progress"}, {"run_attempt": 2},
                          {"event": "pull_request"}, {"head_sha": OLD}, {"head_branch": "deployment"},
                          {"actor": {"login": "unapproved"}}, {"head_repository": {"full_name": "fork/MDSystem"}}):
            with self.subTest(overrides=overrides):
                self.github.request = Mock(return_value={"workflow_runs": [{**self.run, **overrides}]})
                self.assertIsNone(self.github.release(NEW))
                self.assertEqual(self.github.request.call_count, 1)

    def test_bad_checksum_or_wrong_revision_is_rejected(self):
        data, metadata = artifact(RELEASE)
        with self.assertRaisesRegex(RuntimeError, "checksum mismatch"):
            pull.read_manifest(data + b"extra", metadata, NEW, 123)
        data, metadata = artifact({**RELEASE, "revision": OLD})
        with self.assertRaisesRegex(RuntimeError, "approved run"):
            pull.read_manifest(data, metadata, NEW, 123)

    def test_artifact_redirect_does_not_receive_the_github_token(self):
        request = urllib.request.Request("https://api.github.com/artifact")
        request.add_unredirected_header("Authorization", "Bearer test-token")
        handler = pull.HttpsRedirect()
        redirected = handler.redirect_request(request, None, 302, "Found", {}, "https://storage.example/zip")
        self.assertIsNone(redirected.get_header("Authorization"))
        with self.assertRaisesRegex(RuntimeError, "non-HTTPS"):
            handler.redirect_request(request, None, 302, "Found", {}, "http://storage.example/zip")

    def test_adoption_can_skip_a_missing_manifest_without_loosening_automatic_pulls(self):
        for allow_missing in (False, True):
            self.github.request = Mock(side_effect=[{"workflow_runs": [self.run]}, {"artifacts": []}])
            if allow_missing:
                self.assertIsNone(self.github.release(NEW, allow_missing_artifact=True))
            else:
                with self.assertRaisesRegex(RuntimeError, "unexpired artifact"):
                    self.github.release(NEW)

    def test_manual_deployment_reuses_a_record_if_the_first_response_was_lost(self):
        payload = {"source": "mdsystem-pull", "image": IMAGE, "run_id": 123,
                   "trigger": "manual", "adoption_id": "first-adoption"}
        self.github.request = Mock(side_effect=[[], RuntimeError("GitHub is unreachable"),
                                               [{"id": 456, "payload": payload}]])
        with self.assertRaisesRegex(RuntimeError, "unreachable"):
            self.github.deployment(RELEASE, adoption_id="first-adoption")
        self.assertEqual(self.github.deployment(RELEASE, adoption_id="first-adoption"), 456)
        listing, creation, retry = self.github.request.call_args_list
        self.assertEqual(listing, retry)
        self.assertIn(f"sha={NEW}&environment={pull.ENVIRONMENT}", listing.args[0])
        self.assertEqual(creation.args[0], "deployments")
        self.assertEqual(creation.args[1]["payload"], payload)
        self.assertEqual(creation.args[1]["ref"], NEW)


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.project = Path(self.directory.name)
        (self.project / "compose.yaml").write_bytes(b"name: mdsystem\n")
        self.state_path = self.project / "state.json"
        self.state = {"image": "old-image", "revision": OLD, "inputs_sha256": INPUTS,
                      "compose_sha256": pull.checksum(b"name: mdsystem\n")}
        pull.save_state(self.state_path, self.state)
        self.host = Mock(project=self.project)
        self.services = {name: {"image": pull.CURRENT_IMAGE} for name in pull.SERVICES}
        self.services.update(postgres={"image": "postgres:17-bookworm"}, redis={"image": "redis:7.4-bookworm"})
        self.host.compose.side_effect = self.compose_config
        self.host.healthy.return_value = True
        self.host.candidate.return_value = "new-image"
        self.github = Mock()
        self.github.head.return_value = NEW
        self.github.release.return_value = RELEASE
        self.github.deployment.return_value = 456

    def compose_config(self, *args):
        if args == ("config", "--images", *pull.SERVICES):
            return "\n".join(service["image"] for service in self.services.values())
        self.assertEqual(args, ("config", "--format", "json", "--no-env-resolution", *pull.SERVICES))
        return json.dumps({"services": self.services})

    def poll(self, dry_run=False):
        pull.poll(self.host, self.github, self.state_path, self.state, dry_run)

    def test_success_reports_only_after_activation_and_updates_baseline(self):
        def during_activation(image):
            self.assertEqual(json.loads(self.state_path.read_text())["pending"]["image"], image)
            self.assertEqual(self.github.status.call_count, 1)
        self.host.activate.side_effect = during_activation
        self.poll()
        self.host.backup.assert_called_once_with(OLD)
        self.host.activate.assert_called_once_with("new-image")
        self.assertEqual(self.state["revision"], NEW)
        self.assertEqual([call.args[2] for call in self.github.status.call_args_list], ["in_progress", "success"])

    def test_dry_run_checks_image_without_activation_or_reporting(self):
        self.poll(dry_run=True)
        self.host.candidate.assert_called_once_with(RELEASE)
        self.host.backup.assert_not_called()
        self.host.activate.assert_not_called()
        self.github.deployment.assert_not_called()

    def test_mismatched_app_image_is_rejected_before_polling_github(self):
        self.services["staff"]["image"] = "mdsystem:local"
        with self.assertRaisesRegex(RuntimeError, "IMAGE_TAG=raspy-current"):
            self.poll(dry_run=True)
        self.github.head.assert_not_called()

    def test_head_change_during_prepare_keeps_the_current_image(self):
        self.github.head.side_effect = [NEW, "e" * 40]
        with self.assertRaisesRegex(RuntimeError, "advanced"):
            self.poll()
        self.host.activate.assert_not_called()
        self.github.deployment.assert_not_called()

    def test_releases_with_install_input_changes_are_left_for_manual_upgrade(self):
        self.github.release.return_value = {**RELEASE, "inputs_sha256": "e" * 64}
        with self.assertRaisesRegex(RuntimeError, "Compose or migrations changed"):
            self.poll()
        self.host.candidate.assert_not_called()

    def test_failed_activation_rolls_back_and_does_not_retry_same_revision(self):
        self.host.activate.side_effect = [RuntimeError("portal failed"), None]
        with self.assertRaisesRegex(RuntimeError, "previous deployment restored"):
            self.poll()
        self.assertEqual([call.args[0] for call in self.host.activate.call_args_list], ["new-image", "old-image"])
        self.assertEqual(self.state["revision"], OLD)
        self.assertEqual(self.state["failed_revision"], NEW)
        self.assertEqual(self.github.status.call_args.args[2], "failure")
        self.poll()
        self.assertEqual(self.host.activate.call_count, 2)

    def test_rollback_failure_keeps_pending_recovery_and_reports_error(self):
        self.host.activate.side_effect = RuntimeError("portal failed")
        with self.assertRaisesRegex(RuntimeError, "pending recovery was retained"):
            self.poll()
        self.assertIn("pending", json.loads(self.state_path.read_text()))
        self.assertEqual(self.github.status.call_args.args[2], "error")

    def test_status_failure_after_activation_can_be_retried(self):
        self.github.status.side_effect = [None, RuntimeError("Github unavailable"), None]
        with self.assertRaisesRegex(RuntimeError, "unavailable"):
            self.poll()
        self.assertEqual(self.state["revision"], NEW)
        self.assertEqual(json.loads(self.state_path.read_text())["report"]["status"], "success")
        self.poll()
        self.assertNotIn("report", json.loads(self.state_path.read_text()))
        self.host.activate.assert_called_once()

    def adopt(self):
        config = self.project / "config"
        state = json.loads(self.state_path.read_text())
        with patch.object(pull, "GitHub", return_value=self.github), \
                patch.object(pull, "git", return_value=(self.project / "compose.yaml").read_bytes()), \
                patch.object(pull, "install_inputs", return_value=INPUTS):
            pull.adopt_running(self.host, config, self.state_path, state)
        self.state = json.loads(self.state_path.read_text())

    def configure_adoption(self, with_credentials=True):
        config = self.project / "config"
        config.mkdir()
        if with_credentials:
            for name in ("github-token", "actors"):
                (config / name).touch()
        self.host.running.return_value = "new-image"
        self.host.image.return_value = ("new-image", NEW, [IMAGE])

    def test_manual_adoption_reports_verified_running_release_once(self):
        self.configure_adoption()

        def during_report(deployment, run_id, status, description):
            saved = json.loads(self.state_path.read_text())
            self.assertEqual(saved["revision"], NEW)
            self.assertEqual(saved["report"]["deployment"], deployment)
            self.assertEqual((deployment, run_id, status), (456, 123, "success"))
            self.assertIn("manually deployed", description)

        self.github.status.side_effect = during_report
        self.adopt()
        self.adopt()
        self.github.release.assert_called_once_with(NEW, allow_missing_artifact=True)
        self.github.deployment.assert_called_once()
        self.github.status.assert_called_once()
        self.host.activate.assert_not_called()
        self.host.candidate.assert_not_called()
        self.assertEqual(self.state["reported_revision"], NEW)

    def test_adoption_without_credentials_still_sets_up_local_baseline(self):
        self.configure_adoption(with_credentials=False)
        self.adopt()
        self.assertEqual(self.state["revision"], NEW)
        self.assertNotIn("report", self.state)
        self.github.release.assert_not_called()
        self.github.deployment.assert_not_called()

    def test_mismatched_image_digest_is_not_reported(self):
        self.configure_adoption()
        self.host.image.return_value = ("new-image", NEW, [])
        self.adopt()
        self.github.deployment.assert_not_called()
        self.github.status.assert_not_called()
        self.assertNotIn("report", self.state)

    def test_unhealthy_image_cannot_be_adopted(self):
        self.configure_adoption()
        self.host.healthy.return_value = False
        with self.assertRaisesRegex(RuntimeError, "must be healthy"):
            self.adopt()
        self.assertEqual(json.loads(self.state_path.read_text())["revision"], OLD)
        self.github.deployment.assert_not_called()

    def test_failed_adoption_creation_is_retried_with_the_same_id_by_the_timer(self):
        self.configure_adoption()
        self.github.deployment.side_effect = [RuntimeError("GitHub is unreachable"), 456]
        self.adopt()
        adoption_id = self.state["report"]["adoption_id"]
        self.poll()
        self.assertEqual([call.kwargs["adoption_id"] for call in self.github.deployment.call_args_list],
                         [adoption_id, adoption_id])
        self.assertEqual(self.state["reported_revision"], NEW)
        self.host.activate.assert_not_called()

    def test_queued_success_requires_a_healthy_release_and_reuses_the_deployment(self):
        self.configure_adoption()
        self.github.status.side_effect = [RuntimeError("GitHub is unreachable"), None]
        self.adopt()
        self.assertEqual(self.state["report"]["deployment"], 456)
        self.host.healthy.return_value = False
        with self.assertRaisesRegex(RuntimeError, "must be running and healthy"):
            self.poll()
        self.github.status.assert_called_once()
        self.host.healthy.return_value = True
        self.poll()
        self.github.deployment.assert_called_once()
        self.assertEqual(self.state["reported_revision"], NEW)


class HostTests(unittest.TestCase):
    def test_registry_digest_and_source_revision_are_both_required(self):
        host = pull.Host(Path("/unused"))
        host.docker = Mock()
        host.image = Mock(return_value=("new-image", NEW, [IMAGE]))
        self.assertEqual(host.candidate(RELEASE), "new-image")
        host.docker.assert_called_once_with("pull", IMAGE)
        for revision, digests in ((OLD, [IMAGE]), (NEW, [])):
            host.image.return_value = ("new-image", revision, digests)
            with self.assertRaisesRegex(RuntimeError, "does not match the manifest"):
                host.candidate(RELEASE)

    def test_backup_retains_both_files_in_the_same_snapshot(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory)
            host = pull.Host(home / "MDSystem")

            def compose(*args, output=None):
                if output is not None:
                    output.write(b"database" if args[2] == "postgres" else b"media")
                    return None
                return "100" if args[2] == "postgres" else "100\t/app/media"

            host.compose = Mock(side_effect=compose)
            with patch.object(pull.Path, "home", return_value=home):
                host.backup(OLD)
            snapshots = list((home / "srv/backups/MDSystem").iterdir())
            self.assertEqual(len(snapshots), 1)
            self.assertEqual((snapshots[0] / "postgres.dump").read_bytes(), b"database")
            self.assertEqual((snapshots[0] / "media.tar.gz").read_bytes(), b"media")
