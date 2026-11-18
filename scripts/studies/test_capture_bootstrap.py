"""Native capture infrastructure regressions: mocks/temp files, no sockets or devices."""

import base64
from dataclasses import replace
import fnmatch
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import signal
import shlex
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import MagicMock, patch

REPO = Path(__file__).resolve().parents[2]
SOURCE = REPO / "nofluxo_estudos/tool/capture_mobile_evidence.py"
spec = importlib.util.spec_from_file_location("review_native_capture", SOURCE)
capture = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = capture
spec.loader.exec_module(capture)
IOS = "11111111-2222-3333-4444-555555555555"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aEn8AAAAASUVORK5CYII="
)


class NativeMock:
    def __init__(self):
        self.commands = []
        self.appearance = "light"
        self.content_size = "large"
        self.scale = 1.0
        self.remote_path = None
        self.remote_pid = "1234"
        self.remote_alive = False
        self.remote_starttime = 876543
        self.remote_state = "S"
        self.process = MagicMock()
        self.process.poll.return_value = None
        self.timer = MagicMock()
        self.png = PNG

    def run(self, argv, **kwargs):
        self.commands.append((argv, kwargs))
        output = b""
        if argv[:3] == ["xcrun", "simctl", "ui"]:
            field = argv[4]
            if len(argv) == 6:
                setattr(self, field, argv[5])
            output = getattr(self, field).encode()
        elif argv[:3] == ["xcrun", "simctl", "io"]:
            if "screenshot" in argv:
                Path(argv[-1]).write_bytes(self.png)
        elif argv[3:6] == ["shell", "sh", "-c"]:
            self.remote_path = re.search(r"/sdcard/[^ ]+\.mp4", argv[-1])[0]
            self.remote_alive = True
            output = self.remote_pid.encode()
        elif argv[3:5] == ["shell", "cat"] and argv[-1].endswith("/stat"):
            fields = (
                [self.remote_state]
                + ["0"] * 18
                + [str(self.remote_starttime)]
                + ["0"] * 30
            )
            output = (self.remote_pid + " (screenrecord) " + " ".join(fields)).encode()
        elif argv[3:5] == ["shell", "ps"]:
            # Unrelated recorder proves cleanup cannot substring-kill the process list.
            output = b"PID ARGS\n9999 screenrecord /sdcard/nofluxo-study-flow.mp4\n\n"
            if self.remote_alive:
                if self.remote_state == "Z":
                    output += f"{self.remote_pid} [screenrecord]\n".encode()
                else:
                    output += f"{self.remote_pid} screenrecord --time-limit 180 {self.remote_path}\n".encode()
        elif argv[3:5] == ["shell", "kill"]:
            if argv[-1] == self.remote_pid:
                self.remote_alive = False
        elif argv[3:5] == ["exec-out", "screencap"]:
            output = self.png
        elif argv[3] == "pull":
            Path(argv[-1]).write_bytes(b"synthetic-owned-video")
        elif argv[3:7] == ["shell", "cmd", "uimode", "night"]:
            if len(argv) == 8:
                self.appearance = "dark" if argv[-1] == "yes" else "light"
            output = (
                "Night mode: " + ("yes" if self.appearance == "dark" else "no")
            ).encode()
        elif argv[3:7] == ["shell", "settings", "put", "system"]:
            self.scale = float(argv[-1])
        elif argv[3:7] == ["shell", "settings", "get", "system"]:
            output = str(self.scale).encode()
        return subprocess.CompletedProcess(argv, 0, stdout=output, stderr=b"")


class CaptureBootstrapTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="capture-review-")
        self.root = Path(self.temp.name).resolve()
        self.adb = self.root / "adb"
        self.adb.write_text("mock-only; never executed")
        self.adb.chmod(0o700)
        self.config = capture.CaptureConfig(
            self.root / "output", IOS, "emulator-5554", str(self.adb)
        )
        self.native = NativeMock()
        self.coordinator = capture.CaptureCoordinator(
            self.config,
            run=self.native.run,
            popen=MagicMock(return_value=self.native.process),
            sleep=MagicMock(),
            timer=MagicMock(return_value=self.native.timer),
        )

    def tearDown(self):
        # Clear only mocked ownership; close() must never dispatch a real command.
        self.coordinator.recorders.clear()
        self.temp.cleanup()

    def request(
        self, body, *, path="/capture", length=None, origin=None, host="127.0.0.1:58431"
    ):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        handler = capture.create_handler(self.coordinator).__new__(
            capture.create_handler(self.coordinator)
        )
        handler.path = path
        handler.headers = {
            "Host": host,
            "Content-Length": str(len(raw)) if length is None else length,
        }
        if origin is not None:
            handler.headers["Origin"] = origin
        handler.rfile = io.BytesIO(raw)
        handler.response = MagicMock()
        handler.do_POST()
        return handler.response.call_args.args

    def test_recording_includes_entry_and_is_not_restarted_at_course_navigation(self):
        for platform in ["ios", "android"]:
            with self.subTest(platform=platform):
                self.coordinator.capture(platform, "subjects")
                owned = self.coordinator.recorders[platform]
                self.coordinator.capture(platform, "tree")
                self.assertIs(self.coordinator.recorders[platform], owned)
                self.coordinator.stop_recording(platform)
                self.assertNotIn(platform, self.coordinator.recorders)

    def test_auth_capture_and_settings_rejected_before_any_native_effect(self):
        for platform in ["ios", "android"]:
            for name in ["login", "motion-keyboard"]:
                for method in ["settings", "capture"]:
                    with self.subTest(platform=platform, name=name, method=method):
                        with patch.object(self.coordinator, "operation") as operation:
                            with self.assertRaisesRegex(
                                capture.CaptureError,
                                "^AUTH_SCREEN_CAPTURE_FORBIDDEN$",
                            ):
                                getattr(self.coordinator, method)(platform, name)
                            operation.assert_not_called()
                        self.assertEqual(self.native.commands, [])
                        self.coordinator.popen.assert_not_called()
                        self.assertEqual(self.coordinator.recorders, {})
                        self.assertEqual(self.coordinator.trace, [])

    def test_http_auth_capture_denial_is_fixed_and_does_not_create_outputs(self):
        for platform in ["ios", "android"]:
            for name in ["login", "motion-keyboard"]:
                for endpoint in ["/settings", "/capture"]:
                    with self.subTest(platform=platform, name=name, endpoint=endpoint):
                        status, body = self.request(
                            {"platform": platform, "name": name}, path=endpoint
                        )
                        self.assertEqual(status, 400)
                        self.assertEqual(
                            body,
                            {
                                "accepted": False,
                                "code": "AUTH_SCREEN_CAPTURE_FORBIDDEN",
                            },
                        )
                        self.assertEqual(self.native.commands, [])
                        self.assertFalse((self.config.output_dir / platform).exists())

    def test_motion_journey_records_only_authenticated_flow_and_stops_before_logout(
        self,
    ):
        source = (
            REPO / "nofluxo_estudos/integration_test/motion_journey_test.dart"
        ).read_text()
        captures = re.findall(r"await capture\('([^']+)'\)", source)
        self.assertEqual(captures[0], "subjects")
        self.assertNotIn("login", captures)
        self.assertNotIn("motion-keyboard", captures)
        self.assertLess(
            source.index("await tap(find.byKey(const Key('login-submit')))"),
            source.index("await capture('subjects')"),
        )
        self.assertIn("await wait(find.byType(CourseCard));", source)
        self.assertLess(
            source.index("await stopRecording();"),
            source.index("await tap(find.byKey(const Key('logout')))"),
        )
        cleanup = source.split("} finally {", 1)[1]
        self.assertLess(
            cleanup.index("await stopRecording();"),
            cleanup.index("await c.auth.logout();"),
        )
        self.assertIn("if (name == 'subjects') recordingMayBeActive = true;", source)
        self.assertIn("expect(jsonDecode(stopped.body)['accepted'], true);", source)
        self.assertIn("expect(router.canPop(), false);", source)
        self.assertIn("router.go('/account');", source)

    def test_import_has_no_cli_server_signal_or_subprocess_side_effects(self):
        again = importlib.util.module_from_spec(spec)
        with patch.object(subprocess, "run") as run, patch.object(
            subprocess, "Popen"
        ) as popen, patch.object(
            capture.ThreadingHTTPServer, "__init__"
        ) as server, patch.object(
            signal, "signal"
        ) as signals:
            spec.loader.exec_module(again)
        run.assert_not_called()
        popen.assert_not_called()
        server.assert_not_called()
        signals.assert_not_called()

    def test_default_and_physical_device_selectors_are_rejected(self):
        for ios in ["booted", "all", "", "physical-device"]:
            with self.subTest(ios=ios), self.assertRaises(capture.CaptureError):
                capture.validate_config(replace(self.config, ios=ios))
        for android in [
            "",
            "device",
            "R58M12345",
            "emulator-foo",
            "emulator-5555",
            "emulator-1234",
        ]:
            with self.subTest(android=android), self.assertRaises(capture.CaptureError):
                capture.validate_config(replace(self.config, android=android))
        for adb in ["adb", "/missing/adb", str(self.root / "not-adb")]:
            with self.subTest(adb=adb), self.assertRaises(capture.CaptureError):
                capture.validate_config(replace(self.config, adb=adb))
        capture.validate_config(self.config)
        self.assertEqual(self.native.commands, [])

    def test_output_symlink_parent_subdirectory_artifact_and_trace_are_refused(self):
        foreign = self.root / "foreign"
        foreign.mkdir()
        link = self.root / "link"
        link.symlink_to(foreign, target_is_directory=True)
        for output in [link, link / "nested"]:
            with self.subTest(output=output), self.assertRaises(capture.CaptureError):
                capture.validate_config(replace(self.config, output_dir=output))
        out = self.coordinator.root
        (out / "ios").symlink_to(foreign, target_is_directory=True)
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture("ios", "topic")
        (out / "ios").unlink()
        (out / "ios").mkdir()
        private = foreign / "private"
        private.write_bytes(b"preserve")
        (out / "ios/topic.png").symlink_to(private)
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture("ios", "topic")
        (out / "trace.json").symlink_to(private)
        with self.assertRaises(capture.CaptureError):
            self.coordinator.settings("android", "topic")
        self.assertEqual(private.read_bytes(), b"preserve")
        self.assertEqual(self.native.commands, [])

    def test_hard_link_capture_cannot_overwrite_unrelated_file(self):
        foreign = self.root / "foreign-file"
        foreign.write_bytes(b"preserve")
        path = self.coordinator.path("android", "topic.png")
        os.link(foreign, path)
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture("android", "topic")
        self.assertEqual(foreign.read_bytes(), b"preserve")
        self.assertEqual(self.native.commands, [])

    def test_command_identity_deadline_and_secret_free_environment(self):
        with patch.dict(
            os.environ,
            {
                "SUPABASE_SERVICE_ROLE_KEY": "private",
                "ADB_SERVER_SOCKET": "tcp:remote:5037",
                "ANDROID_SERIAL": "physical",
            },
        ):
            c = capture.CaptureCoordinator(
                self.config, run=self.native.run, popen=MagicMock()
            )
        c.capture("android", "topic")
        c.capture("ios", "topic")
        for argv, kwargs in self.native.commands:
            if argv[0] == str(self.adb):
                self.assertEqual(argv[1:3], ["-s", "emulator-5554"])
            else:
                self.assertIn(IOS, argv)
            self.assertEqual(kwargs["timeout"], capture.COMMAND_TIMEOUT)
            self.assertNotIn("SUPABASE_SERVICE_ROLE_KEY", kwargs["env"])
            self.assertNotIn("ADB_SERVER_SOCKET", kwargs["env"])
            self.assertNotIn("ANDROID_SERIAL", kwargs["env"])

    def test_malformed_lengths_short_bodies_and_private_fields_never_dispatch(self):
        for length in ["", "garbage", "-1", "999999999", "0", "2049"]:
            status, _ = self.request(b"{}", length=length)
            self.assertEqual(status, 400)
        for raw in [b"{", b"[]", b'{"platform":[]}', b"null"]:
            status, _ = self.request(raw)
            self.assertEqual(status, 400)
        self.assertEqual(self.request(b"{}", length="9")[0], 400)
        self.assertEqual(
            self.request({"platform": "android", "name": "topic", "token": "private"})[
                0
            ],
            400,
        )
        self.assertEqual(
            self.request(
                {"platform": "android", "name": "topic"},
                origin="https://foreign.invalid",
            )[0],
            403,
        )
        self.assertEqual(self.native.commands, [])

    def test_body_timeout_and_native_failures_return_fixed_errors_without_details(self):
        handler_type = capture.create_handler(self.coordinator)
        handler = handler_type.__new__(handler_type)
        handler.path = "/capture"
        handler.headers = {"Host": "127.0.0.1:58431", "Content-Length": "2"}
        handler.rfile = MagicMock()
        handler.rfile.read.side_effect = TimeoutError("private-body")
        handler.response = MagicMock()
        handler.do_POST()
        self.assertEqual(
            handler.response.call_args.args,
            (503, {"accepted": False, "code": "CAPTURE_FAILED"}),
        )
        self.coordinator.run_command = MagicMock(
            side_effect=subprocess.CalledProcessError(
                1, "tool", stderr=b"private-password"
            )
        )
        status, response = self.request({"platform": "android", "name": "topic"})
        self.assertEqual(status, 503)
        self.assertNotIn("private", json.dumps(response))

    def test_close_restores_original_ios_settings_after_interrupted_capture(self):
        self.native.appearance = "dark"
        self.native.content_size = "extra-large"
        self.coordinator.settings("ios", "dark")
        self.coordinator.settings("ios", "large-text")
        self.coordinator.close()
        self.assertEqual(self.native.appearance, "dark")
        self.assertEqual(self.native.content_size, "extra-large")
        self.assertEqual(self.coordinator.original_settings, {})

    def test_close_restores_original_android_settings_after_interrupted_capture(self):
        self.native.appearance = "dark"
        self.native.scale = 1.2
        self.coordinator.settings("android", "dark")
        self.coordinator.settings("android", "large-text")
        self.coordinator.close()
        self.assertEqual(self.native.appearance, "dark")
        self.assertEqual(self.native.scale, 1.2)

    def test_partial_settings_failure_still_restores_prior_values(self):
        failed = False

        def partial_failure(argv, **kwargs):
            nonlocal failed
            result = self.native.run(argv, **kwargs)
            if argv[-2:] == ["appearance", "dark"] and not failed:
                failed = True
                raise subprocess.SubprocessError("failed after applying")
            return result

        self.coordinator.run_command = partial_failure
        with self.assertRaises(subprocess.SubprocessError):
            self.coordinator.settings("ios", "dark")
        self.coordinator.close()
        self.assertEqual(self.native.appearance, "light")
        self.assertEqual(self.native.content_size, "large")

    def test_settings_os_readback_and_render_ticket_bind_capture(self):
        with self.assertRaisesRegex(capture.CaptureError, "SETTINGS_ORDER"):
            self.coordinator.capture("ios", "dark")
        setting = self.coordinator.settings("ios", "dark")
        for ticket, rendered in [
            ("stale", {"brightness": "dark", "text_scale": 1}),
            (setting["settings_id"], {"brightness": "light", "text_scale": 1}),
            (setting["settings_id"], None),
        ]:
            with self.subTest(ticket=ticket, rendered=rendered), self.assertRaises(
                capture.CaptureError
            ):
                self.coordinator.capture("ios", "dark", rendered, ticket)
        result = self.coordinator.capture(
            "ios",
            "dark",
            {"brightness": "dark", "text_scale": 1},
            setting["settings_id"],
        )
        self.assertEqual(result["settings_id"], setting["settings_id"])
        self.assertEqual(result["rendered"]["brightness"], "dark")
        self.assertEqual(result["os_settings"]["appearance"], "dark")
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture(
                "ios", "dark", result["rendered"], setting["settings_id"]
            )

    def test_changed_os_after_settings_cannot_produce_accepted_capture(self):
        setting = self.coordinator.settings("ios", "dark")
        self.native.appearance = "light"
        with self.assertRaisesRegex(capture.CaptureError, "OS_SETTINGS_NOT_CONFIRMED"):
            self.coordinator.capture(
                "ios",
                "dark",
                {"brightness": "dark", "text_scale": 1},
                setting["settings_id"],
            )
        self.assertFalse((self.coordinator.root / "ios/dark.png").exists())

    def test_large_text_and_restore_require_actual_render_metrics(self):
        setting = self.coordinator.settings("android", "large-text")
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture(
                "android",
                "large-text",
                {"brightness": "light", "text_scale": 1},
                setting["settings_id"],
            )
        self.coordinator.capture(
            "android",
            "large-text",
            {"brightness": "light", "text_scale": 1.5},
            setting["settings_id"],
        )
        setting = self.coordinator.settings("android", "restore")
        with self.assertRaises(capture.CaptureError):
            self.coordinator.capture(
                "android",
                "restore",
                {"brightness": "light", "text_scale": 1.5},
                setting["settings_id"],
            )
        self.coordinator.capture(
            "android",
            "restore",
            {"brightness": "light", "text_scale": 1},
            setting["settings_id"],
        )

    def test_adb_joined_remote_shell_keeps_recorder_script_as_one_c_argument(self):
        self.coordinator.start_recording("android")
        command = next(
            argv
            for argv, _ in self.native.commands
            if argv[3:6] == ["shell", "sh", "-c"]
        )
        # adb concatenates arguments after "shell" into remote shell source.
        # Without quoting, sh -c receives only "nohup" and the remaining
        # screenrecord/background/redirection tokens execute at the wrong level.
        remote_argv = shlex.split(" ".join(command[4:]))
        self.assertEqual(remote_argv[:2], ["sh", "-c"])
        self.assertEqual(len(remote_argv), 3)
        self.assertIn("nohup screenrecord --time-limit 180", remote_argv[2])
        self.assertIn(self.coordinator.recorders["android"].remote_path, remote_argv[2])
        self.assertTrue(remote_argv[2].endswith("& echo $!"))

    def test_android_cleanup_kills_only_owned_exact_pid_and_path(self):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        self.assertIn(self.coordinator.session, recorder.remote_path)
        self.coordinator.stop_recording("android")
        kills = [argv for argv, _ in self.native.commands if "kill" in argv]
        self.assertEqual(len(kills), 1)
        self.assertEqual(kills[0][-1], self.native.remote_pid)
        self.assertNotIn("9999", kills[0])
        self.assertNotIn("android", self.coordinator.recorders)
        self.native.timer.cancel.assert_called_once()

    def test_android_ps_missing_pid_is_terminal_but_permission_failure_remains_error(
        self,
    ):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        native_run = self.native.run

        def selected_pid_run(argv, **kwargs):
            if argv[3:5] == ["shell", "ps"] and not self.native.remote_alive:
                raise subprocess.CalledProcessError(
                    1, argv, output=b"  PID ARGS \n", stderr=b""
                )
            return native_run(argv, **kwargs)

        self.coordinator.run_command = selected_pid_run
        self.coordinator.stop_recording("android")
        kills = [argv for argv, _ in self.native.commands if "kill" in argv]
        self.assertEqual(len(kills), 1)
        self.assertEqual(kills[0][-1], recorder.remote_pid)
        self.assertNotIn("android", self.coordinator.recorders)
        self.assertTrue(recorder.path.is_file())
        self.coordinator.run_command = MagicMock(
            side_effect=subprocess.CalledProcessError(
                1,
                "ps",
                output=b"PID ARGS\n",
                stderr=b"Permission denied private-fixture",
            )
        )
        with self.assertRaises(subprocess.CalledProcessError):
            self.coordinator.remote_owned(recorder)
        self.assertEqual(
            len([argv for argv, _ in self.native.commands if "kill" in argv]), 1
        )

    def test_reused_remote_pid_is_not_signalled_and_ownership_stays_for_diagnosis(self):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        self.native.remote_path = "/sdcard/foreign.mp4"
        with self.assertRaisesRegex(capture.CaptureError, "OWNERSHIP_LOST"):
            self.coordinator.stop_recording("android")
        self.assertIs(self.coordinator.recorders["android"], recorder)
        self.assertFalse(any("kill" in argv for argv, _ in self.native.commands))

    def test_exit_between_ps_and_proc_is_rechecked_without_signalling(self):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        raced = False

        def race(argv, **kwargs):
            nonlocal raced
            if argv[3:5] == ["shell", "cat"] and not raced:
                raced = True
                self.native.remote_alive = False
                raise subprocess.CalledProcessError(
                    1,
                    argv,
                    stderr=f"cat: /proc/{recorder.remote_pid}/stat: No such file or directory\n".encode(),
                )
            return self.native.run(argv, **kwargs)

        self.coordinator.run_command = race
        self.coordinator.stop_recording("android")
        self.assertTrue(raced)
        self.assertFalse(
            any(argv[3:5] == ["shell", "kill"] for argv, _ in self.native.commands)
        )
        self.assertNotIn("android", self.coordinator.recorders)

    def test_pid_reuse_after_proc_exit_race_remains_rejected(self):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        raced = False

        def race(argv, **kwargs):
            nonlocal raced
            if argv[3:5] == ["shell", "cat"] and not raced:
                raced = True
                self.native.remote_starttime += 1
                raise subprocess.CalledProcessError(
                    1,
                    argv,
                    stderr=f"cat: /proc/{recorder.remote_pid}/stat: No such file or directory\n".encode(),
                )
            return self.native.run(argv, **kwargs)

        self.coordinator.run_command = race
        with self.assertRaisesRegex(capture.CaptureError, "RECORDER_OWNERSHIP_LOST"):
            self.coordinator.stop_recording("android")
        self.assertFalse(
            any(argv[3:5] == ["shell", "kill"] for argv, _ in self.native.commands)
        )
        self.native.remote_starttime = recorder.remote_starttime

    def test_matching_birth_zombie_is_exited_and_never_signalled(self):
        self.coordinator.start_recording("android")
        recorder = self.coordinator.recorders["android"]
        self.assertEqual(recorder.remote_starttime, self.native.remote_starttime)
        self.native.remote_state = "Z"
        self.coordinator.stop_recording("android")
        self.assertFalse(any("kill" in argv for argv, _ in self.native.commands))
        self.assertNotIn("android", self.coordinator.recorders)
        self.assertTrue(recorder.path.is_file())

    def test_reused_birth_rejected_even_with_same_path_or_zombie_name(self):
        for state in ["S", "Z"]:
            with self.subTest(state=state):
                self.native.remote_state = "S"
                self.coordinator.start_recording("android")
                recorder = self.coordinator.recorders["android"]
                self.native.remote_starttime += 1
                self.native.remote_state = state
                with self.assertRaisesRegex(capture.CaptureError, "OWNERSHIP_LOST"):
                    self.coordinator.stop_recording("android")
                self.assertFalse(
                    any("kill" in argv for argv, _ in self.native.commands)
                )
                self.assertIs(self.coordinator.recorders["android"], recorder)
                # Restore solely our mock birth so normal teardown can clean it.
                self.native.remote_starttime = recorder.remote_starttime
                self.native.remote_state = "S"
                self.coordinator.stop_recording("android")
                recorder.path.unlink()
                self.native.commands.clear()

    def test_malformed_or_permission_denied_birth_never_allows_signal(self):
        self.coordinator.start_recording("android")
        native_run = self.native.run

        def malformed(argv, **kwargs):
            if argv[3:5] == ["shell", "cat"]:
                return subprocess.CompletedProcess(
                    argv, 0, stdout=b"1234 malformed", stderr=b""
                )
            return native_run(argv, **kwargs)

        self.coordinator.run_command = malformed
        with self.assertRaisesRegex(capture.CaptureError, "BIRTH_UNVERIFIED"):
            self.coordinator.stop_recording("android")
        self.assertFalse(any("kill" in argv for argv, _ in self.native.commands))

        def denied(argv, **kwargs):
            if argv[3:5] == ["shell", "cat"]:
                raise subprocess.CalledProcessError(
                    1, argv, output=b"", stderr=b"Permission denied"
                )
            return native_run(argv, **kwargs)

        self.coordinator.run_command = denied
        with self.assertRaises(subprocess.CalledProcessError):
            self.coordinator.stop_recording("android")
        self.assertFalse(any("kill" in argv for argv, _ in self.native.commands))
        self.coordinator.run_command = native_run

    def test_ios_timeout_uses_owned_process_fallback_and_failed_cleanup_remains_owned(
        self,
    ):
        self.coordinator.start_recording("ios")
        self.native.process.wait.side_effect = [
            subprocess.TimeoutExpired("mock", 5),
            subprocess.TimeoutExpired("mock", 1),
            0,
        ]
        self.coordinator.stop_recording("ios")
        self.native.process.send_signal.assert_called_once_with(signal.SIGINT)
        self.native.process.terminate.assert_called_once()
        self.native.process.kill.assert_called_once()
        self.assertNotIn("ios", self.coordinator.recorders)
        self.coordinator.start_recording("ios")
        self.native.process.wait.side_effect = subprocess.TimeoutExpired("mock", 1)
        with self.assertRaisesRegex(capture.CaptureError, "CLEANUP_FAILED"):
            self.coordinator.close()
        self.assertIn("ios", self.coordinator.recorders)

    def _assert_final_checkpoint_stops_before_ack(self, platform):
        self.coordinator.capture(platform, "tree")
        owned = self.coordinator.recorders[platform]
        timer = self.coordinator.timers[platform]
        self.coordinator.capture(platform, "comments")
        self.assertIs(self.coordinator.recorders[platform], owned)
        status, result = self.request(
            {"platform": platform, "name": "account-restored"}
        )
        self.assertEqual(status, 200)
        self.assertTrue(result["accepted"])
        self.assertNotIn(platform, self.coordinator.recorders)
        self.assertNotIn(platform, self.coordinator.timers)
        timer.cancel.assert_called_once()
        return owned

    def test_final_account_checkpoint_stops_ios_recorder_before_http_ack(self):
        self._assert_final_checkpoint_stops_before_ack("ios")
        self.native.process.send_signal.assert_called_once_with(signal.SIGINT)
        self.native.process.wait.assert_called_once_with(timeout=5)

    def test_final_account_checkpoint_stops_only_owned_android_recorder(self):
        owned = self._assert_final_checkpoint_stops_before_ack("android")
        kills = [
            argv for argv, _ in self.native.commands if argv[3:5] == ["shell", "kill"]
        ]
        self.assertTrue(kills)
        self.assertTrue(all(argv[-1] == owned.remote_pid for argv in kills))
        self.assertFalse(self.native.remote_alive)
        self.assertEqual(owned.path.read_bytes(), b"synthetic-owned-video")
        self.assertTrue(
            any(
                argv[3:6] == ["shell", "rm", "--"] and argv[-1] == owned.remote_path
                for argv, _ in self.native.commands
            )
        )

    def test_final_capture_cleanup_failure_has_no_success_ack_and_retains_owner(self):
        self.coordinator.capture("ios", "tree")
        owned = self.coordinator.recorders["ios"]
        self.native.process.wait.side_effect = subprocess.TimeoutExpired("mock", 1)
        status, result = self.request({"platform": "ios", "name": "account-restored"})
        self.assertEqual(status, 503)
        self.assertFalse(result.get("accepted", False))
        self.assertIs(self.coordinator.recorders["ios"], owned)
        self.assertIn("ios", self.coordinator.timers)
        self.assertFalse(
            any(
                entry.get("name") == "account-restored"
                for entry in self.coordinator.trace
            )
        )

    def test_http_stop_is_idempotent_and_preserves_other_platform_ownership(self):
        self.coordinator.start_recording("ios")
        self.coordinator.start_recording("android")
        android = self.coordinator.recorders["android"]
        body = {"platform": "ios", "name": "account-restored"}
        for _ in range(2):
            status, result = self.request(body, path="/stop")
            self.assertEqual(status, 200)
            self.assertTrue(result["accepted"])
            self.assertEqual(result["phase"], "/stop")
            self.assertNotIn("ios", self.coordinator.recorders)
            self.assertIs(self.coordinator.recorders["android"], android)
        self.native.process.send_signal.assert_called_once_with(signal.SIGINT)
        self.native.process.wait.assert_called_once_with(timeout=5)
        body["platform"] = "android"
        for _ in range(2):
            self.assertEqual(self.request(body, path="/stop")[0], 200)
        self.assertEqual(self.coordinator.recorders, {})
        kills = [
            argv for argv, _ in self.native.commands if argv[3:5] == ["shell", "kill"]
        ]
        self.assertEqual(len(kills), 1)
        self.assertEqual(kills[0][-1], android.remote_pid)
        self.assertFalse(self.native.remote_alive)

    def test_http_offline_pending_stop_acks_only_after_owned_recorders_stop(self):
        self.coordinator.start_recording("ios")
        self.coordinator.start_recording("android")
        android = self.coordinator.recorders["android"]
        for platform in ["ios", "android"]:
            for _ in range(2):
                status, result = self.request(
                    {"platform": platform, "name": "offline-pending"}, path="/stop"
                )
                self.assertEqual(status, 200)
                self.assertEqual(
                    result,
                    {
                        "platform": platform,
                        "name": "offline-pending",
                        "phase": "/stop",
                        "accepted": True,
                    },
                )
                self.assertNotIn(platform, self.coordinator.recorders)
                if platform == "ios":
                    self.assertIs(self.coordinator.recorders["android"], android)
        self.native.process.send_signal.assert_called_once_with(signal.SIGINT)
        self.native.process.wait.assert_called_once_with(timeout=5)
        kills = [
            argv for argv, _ in self.native.commands if argv[3:5] == ["shell", "kill"]
        ]
        self.assertEqual(len(kills), 1)
        self.assertEqual(kills[0][-1], android.remote_pid)
        self.assertFalse(self.native.remote_alive)
        self.assertEqual(self.coordinator.recorders, {})
        self.assertEqual(
            [entry["name"] for entry in self.coordinator.trace],
            ["offline-pending"] * 4,
        )

    def test_http_stop_accepts_only_two_exact_names_and_exact_body_shape(self):
        with patch.object(self.coordinator, "finish") as finish:
            for name in capture.NAMES - {"offline-pending", "account-restored"}:
                with self.subTest(name=name):
                    self.assertEqual(
                        self.request({"platform": "ios", "name": name}, path="/stop")[
                            0
                        ],
                        400,
                    )
            for extra in [
                {"settings_id": "not-allowed"},
                {"rendered": {"text_scale": 1}},
                {"token": "not-allowed"},
            ]:
                self.assertEqual(
                    self.request(
                        {"platform": "ios", "name": "offline-pending", **extra},
                        path="/stop",
                    )[0],
                    400,
                )
            finish.assert_not_called()
        self.assertEqual(self.native.commands, [])

    def test_http_stop_failed_cleanup_has_no_ack_and_retains_exact_owner(self):
        self.coordinator.start_recording("ios")
        owned = self.coordinator.recorders["ios"]
        self.native.process.wait.side_effect = subprocess.TimeoutExpired("mock", 1)
        status, result = self.request(
            {"platform": "ios", "name": "account-restored"}, path="/stop"
        )
        self.assertEqual(status, 503)
        self.assertFalse(result["accepted"])
        self.assertIs(self.coordinator.recorders["ios"], owned)
        self.assertIn("ios", self.coordinator.timers)
        self.assertFalse(
            any(entry.get("phase") == "/stop" for entry in self.coordinator.trace)
        )

    def test_http_stop_requires_exact_final_body_local_host_and_no_origin(self):
        valid = {"platform": "ios", "name": "account-restored"}
        invalid = [
            {},
            {"platform": "ios"},
            {"name": "account-restored"},
            {"platform": "ios", "name": "progress"},
            {"platform": "physical", "name": "account-restored"},
            {**valid, "rendered": {"brightness": "light", "text_scale": 1}},
            {**valid, "settings_id": "old-ticket"},
            {**valid, "token": "private"},
        ]
        with patch.object(self.coordinator, "finish") as finish:
            for body in invalid:
                with self.subTest(body=body):
                    self.assertEqual(self.request(body, path="/stop")[0], 400)
            self.assertEqual(
                self.request(valid, path="/stop", host="foreign.invalid")[0], 403
            )
            self.assertEqual(
                self.request(valid, path="/stop", origin="https://foreign.invalid")[0],
                403,
            )
            self.assertEqual(
                self.request(valid, path="/stop?name=account-restored")[0], 400
            )
            finish.assert_not_called()
        self.assertEqual(self.native.commands, [])

    def test_expired_recorder_timer_cannot_stop_a_new_owned_recording(self):
        self.coordinator.start_recording("ios")
        old = self.coordinator.recorders["ios"]
        self.native.process.poll.return_value = 0
        self.coordinator.stop_recording("ios")
        self.coordinator.start_recording("ios")
        self.coordinator.expire_recording("ios", old)
        self.assertIn("ios", self.coordinator.recorders)
        self.assertEqual(self.coordinator.timer.call_args.args[0], 180)

    def test_non_png_and_trace_overflow_do_not_report_accepted_capture(self):
        self.native.png = b"private arbitrary output"
        with self.assertRaisesRegex(capture.CaptureError, "INVALID_PNG"):
            self.coordinator.capture("android", "topic")
        self.assertEqual(self.coordinator.trace, [])
        self.coordinator.trace = [{}] * capture.MAX_TRACE
        with self.assertRaisesRegex(capture.CaptureError, "TRACE_LIMIT"):
            self.coordinator.capture("android", "topic")

    def test_http_threads_and_socket_reads_are_bounded_without_starting_server(self):
        server = capture.BoundedServer.__new__(capture.BoundedServer)
        server.slots = threading.BoundedSemaphore(8)
        server.shutdown_request = MagicMock()
        with patch.object(capture.ThreadingHTTPServer, "process_request") as dispatch:
            for i in range(9):
                server.process_request(MagicMock(), ("127.0.0.1", i))
        self.assertEqual(dispatch.call_count, 8)
        server.shutdown_request.assert_called_once()
        connection = MagicMock()
        with patch.object(
            capture.ThreadingHTTPServer,
            "get_request",
            return_value=(connection, ("127.0.0.1", 1)),
        ):
            server.get_request()
        connection.settimeout.assert_called_once_with(capture.BODY_TIMEOUT)

    def test_trace_write_failure_never_publishes_accepted_entry_or_false_ticket(self):
        trace = self.coordinator.root / "trace.json"
        trace.write_text("[]\n")
        with patch.object(
            capture.os, "replace", side_effect=OSError("synthetic disk failure")
        ), self.assertRaises(OSError):
            self.coordinator.settings("android", "topic")
        self.assertEqual(trace.read_text(), "[]\n")
        self.assertEqual(self.coordinator.trace, [])
        self.assertEqual(self.coordinator.pending, {})
        self.assertEqual(list(self.coordinator.root.glob("capture-trace-*")), [])

    def test_learning_video_stops_before_account_switch_credentials(self):
        source = (
            REPO / "nofluxo_estudos/integration_test/journey_test.dart"
        ).read_text()
        pending = source.index("await checkpoint('offline-pending');")
        stop = source.index("await coordinate('stop', 'offline-pending');", pending)
        signout = source.index("await c.auth.logout();", pending)
        login = source.index("STUDY_TEST_B_PASSWORD", signout)
        self.assertLess(pending, stop)
        self.assertLess(stop, signout)
        self.assertLess(signout, login)
        coordinate = source.split("Future<void> coordinate(", 1)[1].split(
            "Future<void> checkpoint(", 1
        )[0]
        self.assertIn("response.statusCode", coordinate)
        self.assertIn("ack['accepted']", coordinate)

    def test_stale_video_is_not_relabelled_as_a_new_recording(self):
        movie = self.coordinator.path("ios", "flow.mp4")
        movie.write_bytes(b"previous-run-owned-evidence")
        with self.assertRaisesRegex(capture.CaptureError, "ALREADY_EXISTS"):
            self.coordinator.capture("ios", "tree")
        self.coordinator.popen.assert_not_called()
        self.assertEqual(movie.read_bytes(), b"previous-run-owned-evidence")
        self.assertEqual(self.coordinator.trace, [])

    def test_ci_studies_filter_watches_actual_native_helper_path(self):
        workflow = (REPO / ".github/workflows/pipelineCI.yml").read_text()
        filters = workflow.split("            studies:\n", 1)[1].split(
            "            flutter:\n", 1
        )[0]
        patterns = re.findall(r"- '([^']+)'", filters)
        self.assertTrue(
            any(
                fnmatch.fnmatch(
                    "nofluxo_estudos/tool/capture_mobile_evidence.py", pattern
                )
                for pattern in patterns
            )
        )


if __name__ == "__main__":
    unittest.main()
