"""Board discovery, identity probing, and firmware provenance verification."""

from __future__ import annotations

from dataclasses import dataclass, field
import os
from pathlib import Path

from .transport import ReplSession, resolve_real_tty


class BoardConfigError(ValueError):
    """Raised when configured serial paths are invalid or duplicated."""


@dataclass(frozen=True)
class BoardIdentity:
    port: str
    resolved_tty: str
    board: str
    version: str
    git_commit: str
    jsvars_free: int | None = None
    jsvars_total: int | None = None
    free_heap: int | None = None
    capabilities: dict[str, bool] = field(default_factory=dict)

    def to_dict(self) -> dict:
        return {
            "port": self.port,
            "resolved_tty": self.resolved_tty,
            "board": self.board,
            "version": self.version,
            "git_commit": self.git_commit,
            "jsvars_free": self.jsvars_free,
            "jsvars_total": self.jsvars_total,
            "free_heap": self.free_heap,
            "capabilities": dict(self.capabilities),
        }


@dataclass(frozen=True)
class BoardExpectation:
    board: str | None = None
    version: str | None = None
    git_commit: str | None = None
    capabilities: tuple[str, ...] = ()


def discover_ports(
    *,
    by_path_dir: Path = Path("/dev/serial/by-path"),
    dev_dir: Path = Path("/dev"),
) -> list[str]:
    """Discover connected serial ports, preferring stable `/dev/serial/by-path/` entries.

    Deduplicates aliases that resolve to the same physical TTY (for example,
    systemd-udev creating both `-usb-` and `-usbv2-` symlinks for one port),
    preferring the standard `-usb-` naming over `-usbv2-`.
    """
    if by_path_dir.is_dir():
        entries = sorted(
            (str(entry) for entry in by_path_dir.iterdir() if entry.is_symlink() or entry.exists()),
            key=lambda p: ("-usbv2-" in p, p),
        )
        deduped: list[str] = []
        seen_ttys: set[str] = set()
        for entry in entries:
            tty = resolve_real_tty(entry)
            if tty not in seen_ttys:
                seen_ttys.add(tty)
                deduped.append(entry)
        if deduped:
            return deduped

    candidates: list[str] = []
    if dev_dir.is_dir():
        for pattern in ("ttyUSB*", "ttyACM*"):
            candidates.extend(str(p) for p in sorted(dev_dir.glob(pattern)))
    return candidates


def check_unique_ports(ports: list[str]) -> dict[str, str]:
    """Verify no two port paths resolve to the same physical TTY device."""
    seen: dict[str, str] = {}
    for port in ports:
        resolved = resolve_real_tty(port)
        if resolved in seen:
            raise BoardConfigError(
                f"duplicate serial device: {port} and {seen[resolved]} both resolve to {resolved}"
            )
        seen[resolved] = port
    return seen


def is_stable_by_path(port: str) -> bool:
    return port.startswith("/dev/serial/by-path/")


def probe_session(
    session: ReplSession,
    port: str,
    *,
    capabilities: tuple[str, ...] = ("wifi", "ble"),
    timeout: float = 2.5,
) -> BoardIdentity:
    """Probe an already-synchronized ReplSession and return BoardIdentity."""
    raw = session.probe(capabilities=capabilities, timeout=timeout)
    caps = raw.get("capabilities")
    parsed_caps = (
        {str(k): bool(v) for k, v in caps.items()} if isinstance(caps, dict) else {}
    )
    return BoardIdentity(
        port=port,
        resolved_tty=resolve_real_tty(port) if os.path.exists(port) else port,
        board=str(raw.get("board", "UNKNOWN")),
        version=str(raw.get("version", "UNKNOWN")),
        git_commit=str(raw.get("git_commit", "UNKNOWN")),
        jsvars_free=raw.get("jsvars_free"),
        jsvars_total=raw.get("jsvars_total"),
        free_heap=raw.get("free_heap"),
        capabilities=parsed_caps,
    )


def probe_port(
    port: str,
    *,
    baud: int = 115200,
    capabilities: tuple[str, ...] = ("wifi", "ble"),
    sync_timeout: float = 3.0,
    probe_timeout: float = 2.5,
) -> BoardIdentity:
    """Open a serial port, sync the REPL, and return its BoardIdentity."""
    with ReplSession(port=port, baud=baud) as session:
        session.sync(timeout=sync_timeout)
        return probe_session(
            session, port, capabilities=capabilities, timeout=probe_timeout
        )


def verify_identity(
    identity: BoardIdentity,
    expected: BoardExpectation,
) -> list[str]:
    """Return a list of provenance/capability mismatches (empty when all match)."""
    mismatches: list[str] = []

    if expected.board and identity.board != expected.board:
        mismatches.append(
            f"board mismatch: got={identity.board!r} expected={expected.board!r}"
        )
    if expected.version and identity.version != expected.version:
        mismatches.append(
            f"version mismatch: got={identity.version!r} expected={expected.version!r}"
        )
    if expected.git_commit and not identity.git_commit.startswith(expected.git_commit):
        mismatches.append(
            f"git_commit mismatch: got={identity.git_commit!r} expected prefix {expected.git_commit!r}"
        )
    for cap in expected.capabilities:
        if not identity.capabilities.get(cap, False):
            mismatches.append(f"missing required capability: {cap}")

    return mismatches


def format_identity_summary(identity: BoardIdentity) -> str:
    caps = ",".join(k for k, v in sorted(identity.capabilities.items()) if v) or "none"
    heap_str = f"{identity.free_heap}" if identity.free_heap is not None else "n/a"
    jsvars_str = (
        f"{identity.jsvars_free}/{identity.jsvars_total}"
        if identity.jsvars_free is not None and identity.jsvars_total is not None
        else "n/a"
    )
    return (
        f"port={identity.port} board={identity.board} version={identity.version} "
        f"commit={identity.git_commit} jsvars={jsvars_str} freeHeap={heap_str} caps={caps}"
    )
