"""Unit tests for espruino_test.transport using an in-memory fake Espruino stream."""

from __future__ import annotations

import json
import re
import time
import unittest
import zlib

from espruino_test.transport import ReplSession, UploadError


class FakeEspruinoStream:
    """In-memory SerialStream simulator for deterministic ReplSession tests."""

    def __init__(self, *, handler=None) -> None:
        self.rx = bytearray()
        self.tx_log: list[bytes] = []
        self._handler = handler
        self.closed = False

    @property
    def in_waiting(self) -> int:
        return len(self.rx)

    def feed(self, text: str) -> None:
        self.rx.extend(text.encode("utf-8"))

    def read(self, size: int = 1) -> bytes:
        if not self.rx:
            return b""
        n = min(size, len(self.rx))
        out = bytes(self.rx[:n])
        del self.rx[:n]
        return out

    def write(self, data: bytes) -> int:
        self.tx_log.append(data)
        if self._handler:
            self._handler(self, data)
        return len(data)

    def flush(self) -> None:
        pass

    def reset_input_buffer(self) -> None:
        self.rx.clear()

    def reset_output_buffer(self) -> None:
        pass

    def close(self) -> None:
        self.closed = True


class ReplSessionTests(unittest.TestCase):
    def test_sync_and_single_roundtrip_probe(self) -> None:
        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            text = data.decode("utf-8", "replace")
            if text.endswith("\x03\n"):
                stream.feed("\r\n>")
            elif "__ESPR_JSON_" in text:
                match = re.search(r"(__ESPR_JSON_\d+__=)", text)
                assert match is not None
                payload = {
                    "board": "ESP32C3",
                    "version": "2v29.512",
                    "git_commit": "6e717dea0",
                    "jsvars_free": 2400,
                    "jsvars_total": 2500,
                    "free_heap": 123456,
                    "capabilities": {"wifi": True, "ble": True},
                }
                stream.feed(f"{match.group(1)}{json.dumps(payload)}\r\n>")

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
        session.sync(timeout=1.0)
        info = session.probe(timeout=1.0)

        self.assertEqual(info["board"], "ESP32C3")
        self.assertEqual(info["git_commit"], "6e717dea0")
        self.assertEqual(info["free_heap"], 123456)
        self.assertTrue(info["capabilities"]["wifi"])
        # Probe command must use \x10 echo-suppress prefix.
        probe_writes = [w for w in fake.tx_log if b"__ESPR_JSON_" in w]
        self.assertEqual(len(probe_writes), 1)
        self.assertTrue(probe_writes[0].startswith(b"\x10"))

    def test_paced_run_streams_lines_and_restores_echo(self) -> None:
        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            text = data.decode("utf-8", "replace")
            if "T.finish()" in text:
                stream.feed(
                    "TEST=sample\r\n"
                    "INFO note=not DONE=yet\r\n"
                    "PASS check_1\r\n"
                    "DONE=PASS\r\n>"
                )

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
        streamed: list[str] = []

        cap = session.run_script(
            'T.start("sample");\nT.finish();\n',
            timeout=2.0,
            upload="paced",
            on_line=streamed.append,
        )

        self.assertTrue(cap.completed)
        self.assertFalse(cap.timed_out)
        self.assertFalse(cap.panicked)
        self.assertIn("PASS check_1", streamed)
        self.assertIn("DONE=PASS", streamed)
        self.assertIn(b"\x10echo(0);\n", fake.tx_log)
        self.assertIn(b"\x10echo(1);\n", fake.tx_log)

    def test_panic_fails_fast_instead_of_waiting_full_timeout(self) -> None:
        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            if b"crash();" in data:
                stream.feed(
                    "TEST=crash_test\r\n"
                    "Guru Meditation Error: Core  0 panic'ed (LoadProhibited).\r\n"
                    "Backtrace: 0x400d1234:0x3ffb1230\r\n"
                )

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)

        t0 = time.monotonic()
        cap = session.run_script(
            "crash();\n",
            timeout=30.0,
            panic_drain=0.05,
        )
        elapsed = time.monotonic() - t0

        self.assertTrue(cap.panicked)
        self.assertFalse(cap.completed)
        self.assertLess(elapsed, 2.0)
        self.assertEqual(len(cap.panic_lines), 2)

    def test_storage_upload_verifies_crc_runs_and_erases(self) -> None:
        script = 'print("TEST=st");\nprint("PASS ok");\nprint("DONE=PASS");\n'
        payload = script.encode("utf-8")
        expected_crc = zlib.crc32(payload) & 0xFFFFFFFF
        erased = {"count": 0}

        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            text = data.decode("utf-8", "replace")
            match = re.search(r"(__ESPR_JSON_\d+__=)", text)
            if 'Storage").erase(' in text and match:
                erased["count"] += 1
                stream.feed(f"{match.group(1)}true\r\n")
            elif 'Storage").write(' in text and match:
                stream.feed(f"{match.group(1)}true\r\n")
            elif 'Storage").read(' in text and match:
                verify = {"ok": True, "len": len(payload), "crc": expected_crc}
                stream.feed(f"{match.group(1)}{json.dumps(verify)}\r\n")
            elif 'eval(require("Storage").read(' in text:
                stream.feed("TEST=st\r\nPASS ok\r\nDONE=PASS\r\n>")

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
        cap = session.run_script(script, timeout=2.0, upload="storage")

        self.assertTrue(cap.completed)
        self.assertFalse(cap.panicked)
        self.assertGreaterEqual(erased["count"], 2)  # pre-upload erase + finally cleanup

    def test_storage_upload_raises_on_crc_mismatch(self) -> None:
        script = 'print("hi");\n'

        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            text = data.decode("utf-8", "replace")
            match = re.search(r"(__ESPR_JSON_\d+__=)", text)
            if not match:
                return
            if 'Storage").erase(' in text or 'Storage").write(' in text:
                stream.feed(f"{match.group(1)}true\r\n")
            elif 'Storage").read(' in text:
                verify = {"ok": True, "len": len(script), "crc": 0xDEADBEEF}
                stream.feed(f"{match.group(1)}{json.dumps(verify)}\r\n")

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
        with self.assertRaises(UploadError):
            session.run_script(script, timeout=2.0, upload="storage")

    def test_raw_mode_completes_on_duration_without_done_marker(self) -> None:
        def handler(stream: FakeEspruinoStream, data: bytes) -> None:
            if b"print(1+1)" in data:
                stream.feed("2\r\n>")

        fake = FakeEspruinoStream(handler=handler)
        session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
        cap = session.run_script(
            "print(1+1);\n",
            timeout=0.08,
            wait_mode="raw",
        )
        self.assertTrue(cap.completed)
        self.assertFalse(cap.timed_out)
        self.assertFalse(cap.panicked)
        self.assertIn("2", cap.lines)


if __name__ == "__main__":
    unittest.main()
