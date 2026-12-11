"""Serial REPL transport for Espruino on ESP32-family microcontrollers."""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import time
from typing import Callable, Protocol
import zlib

import serial

from .protocol import PANIC_PATTERNS, strip_repl_prompt


class TransportError(RuntimeError):
    """Base error for serial REPL transport failures."""


class SyncError(TransportError):
    """Raised when the host cannot synchronize with the Espruino REPL."""


class UploadError(TransportError):
    """Raised when script upload or verification fails."""


class SerialStream(Protocol):
    """Minimal serial-like interface so ReplSession is unit-testable without hardware."""

    @property
    def in_waiting(self) -> int: ...

    def read(self, size: int = 1) -> bytes: ...

    def write(self, data: bytes) -> int | None: ...

    def flush(self) -> None: ...

    def reset_input_buffer(self) -> None: ...

    def reset_output_buffer(self) -> None: ...

    def close(self) -> None: ...


LineCallback = Callable[[str], None]


CAPABILITY_EXPRESSIONS: dict[str, str] = {
    "wifi": (
        '(function(){try{return typeof require("Wifi").connect==="function"}'
        "catch(e){return false}})()"
    ),
    "ble": '(typeof NRF!=="undefined"&&typeof NRF.setAdvertising==="function")',
}


@dataclass
class ScriptCapture:
    """Raw execution capture returned by ReplSession.run_script."""

    lines: list[str] = field(default_factory=list)
    elapsed_s: float = 0.0
    completed: bool = False
    timed_out: bool = False
    panicked: bool = False
    panic_lines: list[str] = field(default_factory=list)

    @property
    def raw_text(self) -> str:
        return "\n".join(self.lines) + ("\n" if self.lines else "")


def is_panic_line(line: str) -> bool:
    return any(pattern.search(line) for pattern in PANIC_PATTERNS)


def open_serial_port(
    port: str,
    baud: int = 115200,
    timeout: float = 0.05,
) -> serial.Serial:
    """Open a serial port without unintentionally pulsing ESP32 auto-reset lines."""
    ser = serial.Serial()
    ser.port = port
    ser.baudrate = baud
    ser.timeout = timeout
    ser.write_timeout = 2.0
    ser.dtr = False
    ser.rts = False
    ser.open()
    return ser


class ReplSession:
    """Context-managed Espruino REPL session with streaming and fast-fail panic detection."""

    def __init__(
        self,
        port: str | None = None,
        baud: int = 115200,
        *,
        stream: SerialStream | None = None,
        opener: Callable[[str, int], SerialStream] | None = None,
        line_pace_s: float = 0.005,
        drain_every: int = 8,
        drain_s: float = 0.04,
    ) -> None:
        if port is None and stream is None:
            raise ValueError("either port or stream must be provided")
        self.port = port
        self.baud = baud
        self._stream: SerialStream | None = stream
        self._owns_stream = stream is None
        self._opener = opener or (lambda p, b: open_serial_port(p, b))
        self.line_pace_s = line_pace_s
        self.drain_every = drain_every
        self.drain_s = drain_s
        self._rx_buf = ""
        self._marker_seq = 0

    def __enter__(self) -> ReplSession:
        self.open()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()

    @property
    def stream(self) -> SerialStream:
        if self._stream is None:
            raise TransportError("serial session is not open")
        return self._stream

    def open(self) -> None:
        if self._stream is not None:
            return
        assert self.port is not None
        try:
            self._stream = self._opener(self.port, self.baud)
        except OSError as exc:
            raise TransportError(f"cannot open serial port {self.port}: {exc}") from exc
        self._owns_stream = True
        self._rx_buf = ""

    def close(self) -> None:
        if self._stream is not None and self._owns_stream:
            try:
                self._stream.close()
            except OSError:
                pass
        if self._owns_stream:
            self._stream = None
        self._rx_buf = ""

    def reopen(self, timeout: float = 8.0) -> None:
        """Close and reopen an owned serial port after a panic or USB re-enumeration."""
        if not (self.port and self._owns_stream):
            return
        self.close()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline and not Path(self.port).exists():
            time.sleep(0.1)
        if not Path(self.port).exists():
            raise TransportError(f"serial path {self.port} did not reappear after reset")
        time.sleep(0.3)
        self.open()
        time.sleep(1.2)

    def _write_bytes(self, data: bytes) -> None:
        try:
            self.stream.write(data)
            self.stream.flush()
        except OSError as exc:
            raise TransportError(f"serial write failed: {exc}") from exc

    def _read_chunk(self) -> str:
        try:
            waiting = self.stream.in_waiting
            raw = self.stream.read(waiting if waiting > 0 else 1)
        except OSError as exc:
            raise TransportError(f"serial read failed: {exc}") from exc
        if not raw:
            return ""
        return raw.decode("utf-8", "replace")

    def _pop_complete_lines(self) -> list[str]:
        """Extract complete CR/LF-terminated lines from the receive buffer."""
        if "\n" not in self._rx_buf and "\r" not in self._rx_buf:
            return []
        normalized = self._rx_buf.replace("\r\n", "\n").replace("\r", "\n")
        parts = normalized.split("\n")
        self._rx_buf = parts[-1]
        return parts[:-1]

    def drain(self, duration: float = 0.1) -> list[str]:
        """Drain incoming bytes for a bounded interval and return complete lines."""
        deadline = time.monotonic() + duration
        lines: list[str] = []
        while time.monotonic() < deadline:
            chunk = self._read_chunk()
            if chunk:
                self._rx_buf += chunk
                lines.extend(self._pop_complete_lines())
            else:
                time.sleep(0.01)
        return lines

    def _buffer_has_prompt(self) -> bool:
        tail = self._rx_buf.rstrip(" \t\r")
        return tail.endswith(">")

    def wait_for_prompt(self, timeout: float = 3.0) -> list[str]:
        """Read until the Espruino `>` prompt appears or timeout expires."""
        deadline = time.monotonic() + timeout
        lines: list[str] = []
        while time.monotonic() < deadline:
            if self._buffer_has_prompt():
                return lines
            chunk = self._read_chunk()
            if chunk:
                self._rx_buf += chunk
                lines.extend(self._pop_complete_lines())
                if self._buffer_has_prompt():
                    return lines
            else:
                time.sleep(0.01)
        raise SyncError(f"timed out waiting for Espruino '>' prompt after {timeout:.1f}s")

    def sync(self, timeout: float = 3.0) -> None:
        """Interrupt any running REPL input and synchronize on the `>` prompt."""
        try:
            self.stream.reset_input_buffer()
            self.stream.reset_output_buffer()
        except OSError:
            pass
        self._rx_buf = ""
        self._write_bytes(b"\x03")
        time.sleep(0.05)
        self._write_bytes(b"\x03\n")
        self.wait_for_prompt(timeout=timeout)
        self._rx_buf = ""

    def send_command_no_echo(self, js_line: str) -> None:
        """Send a single-line JS statement prefixed with `\\x10` (echo off for that line)."""
        if "\n" in js_line or "\r" in js_line:
            raise ValueError("send_command_no_echo accepts a single line only")
        self._write_bytes(b"\x10" + js_line.encode("utf-8") + b"\n")

    def eval_json(self, js_expr: str, timeout: float = 2.5) -> object:
        """Evaluate a JS expression with `\\x10` echo-off and parse its JSON result."""
        self._marker_seq += 1
        marker = f"__ESPR_JSON_{self._marker_seq}__="
        self._rx_buf = ""
        self.send_command_no_echo(f'print("{marker}"+JSON.stringify({js_expr}));')

        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            chunk = self._read_chunk()
            if chunk:
                self._rx_buf += chunk
                for line in self._pop_complete_lines():
                    stripped = line.strip()
                    idx = stripped.find(marker)
                    if idx >= 0:
                        payload = stripped[idx + len(marker) :]
                        try:
                            return json.loads(payload)
                        except json.JSONDecodeError as exc:
                            raise TransportError(
                                f"invalid JSON from board: {payload!r}"
                            ) from exc
            else:
                time.sleep(0.01)
        raise TransportError(f"timed out waiting for JSON response after {timeout:.1f}s")

    def probe(
        self,
        capabilities: tuple[str, ...] = ("wifi", "ble"),
        timeout: float = 2.5,
    ) -> dict:
        """Collect board identity, memory, and capabilities in one echo-free round-trip."""
        cap_parts = []
        for cap in capabilities:
            expr = CAPABILITY_EXPRESSIONS.get(cap)
            if expr is None:
                raise ValueError(f"unknown capability: {cap!r}")
            cap_parts.append(f'"{cap}":{expr}')
        cap_obj = "{" + ",".join(cap_parts) + "}"

        expr = (
            "(function(){"
            "var m=process.memory();"
            'var h=(typeof ESP32!=="undefined"&&ESP32.getState)?ESP32.getState().freeHeap:null;'
            "return {"
            'board:process.env.BOARD||"UNKNOWN",'
            'version:process.version||"UNKNOWN",'
            'git_commit:process.env.GIT_COMMIT||"UNKNOWN",'
            "jsvars_free:m.free,"
            "jsvars_total:m.total,"
            "free_heap:h,"
            f"capabilities:{cap_obj}"
            "};})()"
        )
        data = self.eval_json(expr, timeout=timeout)
        if not isinstance(data, dict):
            raise TransportError(f"unexpected probe payload: {data!r}")
        return data

    def soft_reset(self, timeout: float = 6.0) -> list[str]:
        """Run `reset()` on the board and wait for the clean REPL prompt."""
        self._rx_buf = ""
        self.send_command_no_echo("reset();")
        # Wait briefly so we don't match a stale prompt before reset output begins.
        time.sleep(0.15)
        lines = self.wait_for_prompt(timeout=timeout)
        self._rx_buf = ""
        return lines

    def reboot(
        self,
        *,
        method: str = "soft",
        timeout: float = 12.0,
        settle_s: float = 1.5,
    ) -> list[str]:
        """Trigger a full chip reboot and re-synchronize with the REPL.

        Handles both UART0 bridges (port stays open) and native USB-Serial-JTAG
        ports (device briefly disappears and re-enumerates).
        """
        if method not in ("soft", "rts"):
            raise ValueError(f"unsupported reboot method: {method!r}")

        self._rx_buf = ""
        if method == "soft":
            self.send_command_no_echo("E.reboot();")
        else:
            if not hasattr(self.stream, "rts"):
                raise TransportError("RTS reset requested but stream does not expose .rts")
            self.stream.rts = True  # type: ignore[attr-defined]
            time.sleep(0.1)
            self.stream.rts = False  # type: ignore[attr-defined]

        deadline = time.monotonic() + timeout
        boot_lines: list[str] = []

        # If using a real filesystem device path, watch for USB re-enumeration.
        if self.port and self._owns_stream:
            reopened = False
            time.sleep(0.25)
            while time.monotonic() < deadline:
                if not Path(self.port).exists():
                    self.close()
                    while time.monotonic() < deadline and not Path(self.port).exists():
                        time.sleep(0.1)
                    if not Path(self.port).exists():
                        raise TransportError(
                            f"serial path {self.port} did not reappear after reboot"
                        )
                    # Brief settle after udev symlink reappears.
                    time.sleep(0.3)
                    self.open()
                    reopened = True
                    break
                try:
                    chunk = self._read_chunk()
                except TransportError:
                    self.close()
                    continue
                if chunk:
                    self._rx_buf += chunk
                    boot_lines.extend(self._pop_complete_lines())
                    if self._buffer_has_prompt():
                        break
                elif time.monotonic() >= deadline - max(0.0, timeout - settle_s):
                    break
                else:
                    time.sleep(0.05)

            if reopened:
                time.sleep(min(settle_s, max(0.1, deadline - time.monotonic())))
        else:
            time.sleep(min(settle_s, 0.2))

        remaining = max(1.0, deadline - time.monotonic())
        self.sync(timeout=remaining)
        return boot_lines

    def inject_json_global(self, var_name: str, payload: dict) -> None:
        """Assign a JSON object to `global.<var_name>` without echoing secrets."""
        encoded = json.dumps(payload, separators=(",", ":"))
        self.eval_json(f"(function(){{global.{var_name}={encoded};return true;}})()", timeout=2.5)

    def _upload_paced_lines(
        self,
        script: str,
        capture: ScriptCapture,
        on_line: LineCallback | None,
    ) -> None:
        lines = script.splitlines()
        self.send_command_no_echo("echo(0);")
        time.sleep(0.05)
        try:
            self.stream.reset_input_buffer()
        except OSError:
            pass
        self._rx_buf = ""

        for idx, line in enumerate(lines):
            self._write_bytes((line + "\n").encode("utf-8"))
            if idx == len(lines) - 1 or (idx + 1) % self.drain_every == 0:
                for rx_line in self.drain(self.drain_s):
                    self._record_line(rx_line, capture, on_line)
            else:
                time.sleep(self.line_pace_s)

    def _upload_storage_file(
        self,
        script: str,
        storage_name: str,
        chunk_size: int = 192,
    ) -> None:
        payload_bytes = script.encode("utf-8")
        total_len = len(payload_bytes)
        expected_crc = zlib.crc32(payload_bytes) & 0xFFFFFFFF
        name_json = json.dumps(storage_name)

        self.eval_json(
            f'(function(){{try{{require("Storage").erase({name_json});}}catch(e){{}}return true;}})()',
            timeout=3.0,
        )

        offset = 0
        while offset < total_len:
            chunk_bytes = payload_bytes[offset : offset + chunk_size]
            if chunk_bytes.isascii():
                data_expr = json.dumps(chunk_bytes.decode("ascii"))
            else:
                b64 = base64.b64encode(chunk_bytes).decode("ascii")
                data_expr = f"atob({json.dumps(b64)})"

            if offset == 0:
                expr = f'require("Storage").write({name_json},{data_expr},0,{total_len})'
            else:
                expr = f'require("Storage").write({name_json},{data_expr},{offset})'
            wrote = self.eval_json(expr, timeout=3.0)
            if not wrote:
                raise UploadError(
                    f"Storage.write failed at offset {offset} for {storage_name!r}"
                )
            offset += len(chunk_bytes)

        verify_expr = (
            "(function(){"
            f'var d=require("Storage").read({name_json});'
            "if(d===undefined)return {ok:false};"
            'var c=(typeof E!=="undefined"&&E.CRC32)?E.CRC32(d):null;'
            "return {ok:true,len:d.length,crc:c};})()"
        )
        info = self.eval_json(verify_expr, timeout=3.0)
        if not isinstance(info, dict) or not info.get("ok"):
            raise UploadError(f"Storage file {storage_name!r} missing after upload")
        if info.get("len") != total_len:
            raise UploadError(
                f"Storage length mismatch for {storage_name!r}: "
                f"got={info.get('len')} expected={total_len}"
            )
        board_crc = info.get("crc")
        if board_crc is not None and (int(board_crc) & 0xFFFFFFFF) != expected_crc:
            raise UploadError(
                f"Storage CRC-32 mismatch for {storage_name!r}: "
                f"got={int(board_crc) & 0xFFFFFFFF:#010x} expected={expected_crc:#010x}"
            )

    def _erase_storage_file(self, storage_name: str) -> None:
        name_json = json.dumps(storage_name)
        try:
            self.eval_json(
                f'(function(){{try{{require("Storage").erase({name_json});}}catch(e){{}}return true;}})()',
                timeout=2.5,
            )
        except TransportError:
            pass

    @staticmethod
    def _record_line(
        line: str,
        capture: ScriptCapture,
        on_line: LineCallback | None,
    ) -> None:
        capture.lines.append(line)
        if is_panic_line(line):
            capture.panicked = True
            capture.panic_lines.append(line)
        if on_line is not None:
            on_line(line)

    @staticmethod
    def _matches_completion(line: str, wait_mode: str, wait_for: str | None) -> bool:
        cleaned = strip_repl_prompt(line)
        if wait_for is not None:
            return wait_for in cleaned
        if wait_mode in ("done", "raw"):
            return cleaned.startswith("DONE=")
        return False

    def run_script(
        self,
        script: str,
        *,
        timeout: float = 30.0,
        upload: str = "paced",
        wait_mode: str = "done",
        wait_for: str | None = None,
        panic_drain: float = 0.8,
        on_line: LineCallback | None = None,
        storage_name: str = "__test.js",
    ) -> ScriptCapture:
        """Upload and execute a JS script, streaming lines and failing fast on panics.

        wait_mode:
          - "done": wait until a line starts with `DONE=` (or `wait_for`), panic, or timeout.
          - "raw":  for minimal Web IDE repros; stops early on `DONE=`/`wait_for`/panic,
                    or completes cleanly once `timeout` elapses without panic.
        """
        if upload not in ("paced", "storage"):
            raise ValueError(f"unsupported upload mode: {upload!r}")
        if wait_mode not in ("done", "raw"):
            raise ValueError(f"unsupported wait mode: {wait_mode!r}")

        capture = ScriptCapture()
        start = time.monotonic()
        used_storage = False

        try:
            if upload == "storage":
                self._upload_storage_file(script, storage_name=storage_name)
                used_storage = True
                self._rx_buf = ""
                self.send_command_no_echo(
                    f'eval(require("Storage").read({json.dumps(storage_name)}));'
                )
            else:
                self._upload_paced_lines(script, capture, on_line)

            # Check whether completion or panic already arrived during upload draining.
            for existing in capture.lines:
                if self._matches_completion(existing, wait_mode, wait_for):
                    capture.completed = True

            deadline = start + timeout
            panic_deadline: float | None = (
                min(deadline, time.monotonic() + panic_drain)
                if capture.panicked
                else None
            )

            usb_gone_since: float | None = None
            while not capture.completed:
                now = time.monotonic()
                active_deadline = (
                    min(deadline, panic_deadline)
                    if panic_deadline is not None
                    else deadline
                )
                if now >= active_deadline:
                    if not capture.panicked:
                        if wait_mode == "raw" and wait_for is None:
                            capture.completed = True
                        else:
                            capture.timed_out = True
                    break

                try:
                    chunk = self._read_chunk()
                except TransportError as exc:
                    capture.panicked = True
                    capture.panic_lines.append(f"serial disconnected during run ({exc})")
                    break
                if chunk:
                    usb_gone_since = None
                    self._rx_buf += chunk
                    for line in self._pop_complete_lines():
                        self._record_line(line, capture, on_line)
                        if capture.panicked and panic_deadline is None:
                            panic_deadline = min(deadline, time.monotonic() + panic_drain)
                        if self._matches_completion(line, wait_mode, wait_for):
                            capture.completed = True
                            break
                else:
                    if self.port and self._owns_stream and not Path(self.port).exists():
                        if usb_gone_since is None:
                            usb_gone_since = now
                        elif now - usb_gone_since >= 0.3:
                            capture.panicked = True
                            capture.panic_lines.append(
                                "USB serial device disappeared (unexpected chip reset/panic)"
                            )
                            break
                    else:
                        usb_gone_since = None
                    time.sleep(0.01)

            # Drain any trailing line fragments briefly after clean completion.
            if capture.completed and not capture.panicked:
                for line in self.drain(0.15):
                    self._record_line(line, capture, on_line)
            if self._rx_buf.strip():
                trailing = self._rx_buf.strip()
                if trailing != ">":
                    self._record_line(trailing, capture, on_line)
                self._rx_buf = ""
        finally:
            if not capture.panicked:
                try:
                    self.send_command_no_echo("echo(1);")
                except TransportError:
                    pass
                if used_storage:
                    self._erase_storage_file(storage_name)
            capture.elapsed_s = round(time.monotonic() - start, 3)

        return capture


def resolve_real_tty(path: str) -> str:
    """Return canonical resolved path for duplicate-device checking."""
    return os.path.realpath(path)
