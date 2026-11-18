import argparse
import socket
import queue
import base64
import io
from unittest import mock
import importlib.util
from pathlib import Path
import tempfile
import unittest


spec = importlib.util.spec_from_file_location(
    "cold_host", Path(__file__).with_name("run_cold_proof.py")
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class HostProofSourceTest(unittest.TestCase):
    def test_port_probe_rejects_an_active_reusable_listener(self):
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            with self.assertRaises(OSError):
                module.require_free_loopback_port(listener.getsockname()[1])

    def test_port_probe_accepts_closed_server_after_active_connection(self):
        # Make the server close first, producing the condition that can leave
        # the server port in TIME_WAIT after HTTPServer has closed its listener.
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            port = listener.getsockname()[1]
            with socket.create_connection(("127.0.0.1", port), timeout=2) as client:
                accepted, _ = listener.accept()
                with accepted:
                    accepted.shutdown(socket.SHUT_WR)
                    self.assertEqual(client.recv(1), b"")
                client.shutdown(socket.SHUT_WR)
        module.require_free_loopback_port(port)

    def test_ios_uuid_relocation_preserves_identity_and_exact_install_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            old = Path(directory) / "old-uuid"
            (old / "Documents").mkdir(parents=True)
            db = old / "Documents/nofluxo_studies_v1.db"
            db.write_bytes(b"SQLite main fixture")
            db.with_name(db.name + "-wal").write_bytes(b"WAL fixture")
            db.with_name(db.name + "-shm").write_bytes(b"SHM fixture")
            before = {
                "path": str(old),
                "database_identity": module.ios_database_identity(old),
            }
            snapshot = module.local_database_snapshot(old)
            moved = Path(directory) / "new-uuid"
            old.rename(moved)
            after = {
                "path": str(moved),
                "database_identity": module.ios_database_identity(moved),
            }
            self.assertNotEqual(before["path"], after["path"])
            self.assertTrue(module.same_container("ios", before, after))
            module.require_same_install_snapshot(
                snapshot, module.local_database_snapshot(moved)
            )
            self.assertFalse(module.same_container("android", before, after))

    def test_ios_replaced_database_or_changed_install_content_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Documents").mkdir()
            db = root / "Documents/nofluxo_studies_v1.db"
            db.write_bytes(b"original bytes")
            before = {
                "path": str(root),
                "database_identity": module.ios_database_identity(root),
            }
            snapshot = module.local_database_snapshot(root)
            db.write_bytes(b"changed bytes")
            self.assertTrue(
                module.same_container(
                    "ios",
                    before,
                    {
                        "path": str(root),
                        "database_identity": module.ios_database_identity(root),
                    },
                )
            )
            with self.assertRaises(RuntimeError):
                module.require_same_install_snapshot(
                    snapshot, module.local_database_snapshot(root)
                )
            replacement = root / "replacement"
            replacement.write_bytes(b"original bytes")
            replacement.replace(db)
            self.assertFalse(
                module.same_container(
                    "ios",
                    before,
                    {
                        "path": str(root),
                        "database_identity": module.ios_database_identity(root),
                    },
                )
            )
            with self.assertRaises(RuntimeError):
                module.require_same_install_snapshot(
                    snapshot, module.local_database_snapshot(root)
                )

    def test_ios_install_rejects_changed_content_before_returning_for_launch(self):
        harness = object.__new__(module.Harness)
        harness.pids = lambda platform: []
        harness.container = lambda *args: {
            "path": "relocated",
            "database_identity": "1:2",
        }
        snapshots = iter(
            [
                {"main": {"sha256": "before"}, "sidecars": {}},
                {"main": {"sha256": "after"}, "sidecars": {}},
            ]
        )
        harness.database_snapshot = lambda *args: next(snapshots)
        commands = []
        harness.command = lambda stage, command, **kwargs: commands.append(command)
        with self.assertRaises(RuntimeError):
            harness.install_preserving(
                "ios",
                ["simctl", "install"],
                "ios/resume",
                {"path": "old", "database_identity": "1:2"},
            )
        self.assertEqual(commands, [["simctl", "install"]])

    def test_ios_missing_database_or_symlink_sidecar_fails(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "Documents").mkdir()
            with self.assertRaises(FileNotFoundError):
                module.local_database_snapshot(root)
            db = root / "Documents/nofluxo_studies_v1.db"
            db.write_bytes(b"original bytes")
            outside = root / "outside"
            outside.write_bytes(b"sidecar")
            db.with_name(db.name + "-wal").symlink_to(outside)
            with self.assertRaises(RuntimeError):
                module.local_database_snapshot(root)

    def test_ios_sdk_pretty_json_event_message_decodes_escaped_slashes(self):
        line = r'  "eventMessage" : "The Dart VM service is listening on http:\/\/127.0.0.1:54321\/privateAuth\/",'
        self.assertEqual(
            module.vm_event_message(line),
            "The Dart VM service is listening on http://127.0.0.1:54321/privateAuth/",
        )
        self.assertNotIn("Dart VM service", module.vm_event_message("getpwuid warning"))

    def test_ios_unified_log_is_started_before_normal_launch_no_console_pty(self):
        harness = object.__new__(module.Harness)
        harness.args = argparse.Namespace(xcrun="xcrun", ios="simulator")
        actions = []
        lines = queue.Queue()
        lines.put("getpwuid warning")
        lines.put(
            r'  "eventMessage" : "The Dart VM service is listening on http:\/\/127.0.0.1:54321\/privateAuth\/",'
        )
        process = mock.Mock()
        process.poll.return_value = None

        def start(command):
            actions.append(("stream", command))
            return process, lines

        harness.start_stream = start
        harness.command = lambda stage, command, **kwargs: actions.append(
            ("command", command)
        )
        harness.pids = lambda platform: [14339]
        harness.note = lambda *args, **kwargs: None
        with tempfile.TemporaryDirectory() as directory:
            harness.output = Path(directory)
            harness.base_defines = {}
            self.assertEqual(
                harness.launch_vm("ios"), "http://127.0.0.1:54321/privateAuth/"
            )
            diagnostic = next(Path(directory).glob("*vm-discovery*.log"))
            self.assertNotIn("privateAuth", diagnostic.read_text())
            self.assertEqual(diagnostic.stat().st_mode & 0o777, 0o600)
        self.assertEqual(actions[0][0], "stream")
        self.assertIn("stream", actions[0][1])
        self.assertIn("json", actions[0][1])
        self.assertIn("launch", actions[1][1])
        self.assertNotIn("--console-pty", actions[1][1])

    def test_vm_service_argument_redacted(self):
        harness = object.__new__(module.Harness)
        result = harness.safe_args(
            ["flutter", "drive", "--use-existing-app=http://127.0.0.1:1/private/"]
        )
        self.assertEqual(result[-1], "--use-existing-app=<redacted>")

    def test_private_failure_diagnostic_redacts_qa_vm_and_encodings(self):
        harness = object.__new__(module.Harness)
        password = "synthetic-private-password"
        vm = "http://127.0.0.1:55446/privateVMAuth/"
        harness.base_defines = {"STUDY_TEST_A_PASSWORD": password}
        harness.private_vm_values = {vm, "privateVMAuth"}
        text = (
            password
            + " "
            + vm
            + " "
            + base64.b64encode(("STUDY_TEST_A_PASSWORD=" + password).encode()).decode()
            + "\nAttach failed: actionable diagnostic\n"
        )
        fake = mock.Mock()
        fake.stdout = io.StringIO(text)
        fake.poll.return_value = 1
        fake.wait.return_value = 1
        with tempfile.TemporaryDirectory() as temp:
            harness.output = Path(temp)
            harness.cwd = Path(temp)
            harness.children = []
            events = []
            harness.note = lambda stage, **values: events.append(values)
            with mock.patch.object(module.subprocess, "Popen", return_value=fake):
                with self.assertRaises(RuntimeError):
                    harness.command("android/prepare/attach-driver", ["fake-driver"])
            logs = list(Path(temp).glob("*.log"))
            self.assertEqual(len(logs), 1)
            contents = logs[0].read_text()
            self.assertIn("actionable diagnostic", contents)
            self.assertNotIn(password, contents)
            self.assertNotIn("privateVMAuth", contents)
            self.assertNotIn(
                base64.b64encode(
                    ("STUDY_TEST_A_PASSWORD=" + password).encode()
                ).decode(),
                contents,
            )
            self.assertEqual(logs[0].stat().st_mode & 0o777, 0o600)
            self.assertIn("private_log", events[-1])
            self.assertFalse(any(password in str(event) for event in events))

    def test_phase_installs_explicitly_and_driver_only_attaches(self):
        harness = object.__new__(module.Harness)
        with tempfile.TemporaryDirectory() as temp:
            harness.output = Path(temp)
            harness.cwd = Path(temp)
            harness.base_defines = {"STUDY_TEST_A_PASSWORD": "synthetic-only"}
            harness.run_id = "cold_unit_test"
            harness.args = argparse.Namespace(
                release="release",
                subject="subject",
                flutter="flutter",
                adb="adb",
                android="test-device",
                ios="test-simulator",
            )
            commands = []
            harness.command = lambda stage, argv, **kwargs: commands.append(argv)
            harness.container = lambda *args: {"path": "same-container"}
            harness.launch_vm = lambda platform: "http://127.0.0.1:1/private/"
            harness.marker = lambda *args: {"release": "release", "subject": "subject"}
            harness.phase("android", "prepare", {"path": "same-container"})
            install = next(c for c in commands if "install" in c)
            self.assertIn("-r", install)
            self.assertIn("-t", install)
            drive = next(c for c in commands if "drive" in c)
            self.assertIn("--use-existing-app=http://127.0.0.1:1/private/", drive)
            self.assertIn("--keep-app-running", drive)
            self.assertFalse(any("uninstall" in str(x) for c in commands for x in c))

    def test_container_change_stops_before_launch_and_driver(self):
        harness = object.__new__(module.Harness)
        with tempfile.TemporaryDirectory() as temp:
            harness.output = Path(temp)
            harness.cwd = Path(temp)
            harness.base_defines = {}
            harness.run_id = "cold_unit_test"
            harness.args = argparse.Namespace(
                release="release",
                subject="subject",
                flutter="flutter",
                adb="adb",
                android="test-device",
            )
            commands = []
            harness.command = lambda stage, argv, **kwargs: commands.append(argv)
            harness.container = lambda *args: {"path": "replaced-container"}
            harness.launch_vm = lambda platform: self.fail(
                "Must not launch after container changed"
            )
            with self.assertRaises(RuntimeError):
                harness.phase("android", "resume", {"path": "original-container"})
            self.assertFalse(any("drive" in c for c in commands))


if __name__ == "__main__":
    unittest.main()
