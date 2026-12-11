"""Suite discovery, target/mode capability filtering, and test orchestration."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import time
from typing import Callable

from .board import (
    BoardExpectation,
    BoardIdentity,
    probe_session,
    verify_identity,
)
from .bundle import bundle_test
from .protocol import RunResult, parse_output
from .transport import ReplSession, TransportError


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PRELUDE = REPO_ROOT / "tests" / "lib" / "prelude.js"
DEFAULT_SECRETS = REPO_ROOT / "bench" / "local_secrets.json"

_META_RE = re.compile(r"^\s*//\s*@([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$")


@dataclass(frozen=True)
class TestSpec:
    path: Path
    name: str
    requires: tuple[str, ...] = ("bare",)
    timeout_s: float = 30.0
    reset: str = "soft"
    upload: str = "paced"


@dataclass(frozen=True)
class TargetModeConfig:
    target_name: str
    board_ids: tuple[str, ...]
    mode_name: str
    selectors: str
    capabilities: tuple[str, ...]
    pins: dict[str, object] = field(default_factory=dict)
    devices: dict[str, object] = field(default_factory=dict)

    def to_bench_payload(self) -> dict:
        return {
            "target": self.target_name,
            "mode": self.mode_name,
            "selectors": self.selectors,
            "pins": dict(self.pins),
            "devices": dict(self.devices),
        }


@dataclass
class TestCaseOutcome:
    name: str
    path: str
    status: str  # "PASS", "FAIL", "SKIP", "PANIC", "TIMEOUT", "ERROR"
    elapsed_s: float = 0.0
    passed: int = 0
    failed: int = 0
    skipped: int = 0
    reason: str = ""
    info: dict[str, str] = field(default_factory=dict)
    metrics: dict[str, str] = field(default_factory=dict)
    panic_lines: list[str] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "path": self.path,
            "status": self.status,
            "elapsed_s": self.elapsed_s,
            "passed": self.passed,
            "failed": self.failed,
            "skipped": self.skipped,
            "reason": self.reason,
            "info": dict(self.info),
            "metrics": dict(self.metrics),
            "panic_lines": list(self.panic_lines),
            "lines": list(self.lines),
        }


@dataclass
class SuiteOutcome:
    timestamp_utc: str
    board: BoardIdentity
    target_mode: TargetModeConfig | None
    upload_override: str | None
    reset_override: str | None
    elapsed_s: float
    results: list[TestCaseOutcome] = field(default_factory=list)

    @property
    def passed_count(self) -> int:
        return sum(1 for r in self.results if r.status == "PASS")

    @property
    def failed_count(self) -> int:
        return sum(1 for r in self.results if r.status in ("FAIL", "PANIC", "TIMEOUT", "ERROR"))

    @property
    def skipped_count(self) -> int:
        return sum(1 for r in self.results if r.status == "SKIP")

    @property
    def ok(self) -> bool:
        return self.failed_count == 0 and len(self.results) > 0

    def to_dict(self) -> dict:
        return {
            "schema_version": 1,
            "timestamp_utc": self.timestamp_utc,
            "elapsed_s": self.elapsed_s,
            "ok": self.ok,
            "summary": {
                "total": len(self.results),
                "passed": self.passed_count,
                "failed": self.failed_count,
                "skipped": self.skipped_count,
            },
            "board": self.board.to_dict(),
            "target_mode": (
                {
                    "target": self.target_mode.target_name,
                    "mode": self.target_mode.mode_name,
                    "selectors": self.target_mode.selectors,
                    "capabilities": list(self.target_mode.capabilities),
                }
                if self.target_mode
                else None
            ),
            "upload_override": self.upload_override,
            "reset_override": self.reset_override,
            "results": [r.to_dict() for r in self.results],
        }


def parse_test_spec(path: Path) -> TestSpec:
    """Parse lightweight `// @key: value` header metadata from a JS test file."""
    requires: tuple[str, ...] = ("bare",)
    timeout_s = 30.0
    reset = "soft"
    upload = "paced"

    for line in path.read_text(encoding="utf-8").splitlines()[:25]:
        stripped = line.strip()
        if not stripped:
            continue
        if not stripped.startswith("//"):
            break
        match = _META_RE.match(stripped)
        if not match:
            continue
        key, val = match.group(1).lower(), match.group(2).strip()
        if key == "requires":
            items = [item.strip() for item in val.split(",") if item.strip()]
            requires = tuple(items) if items else ("bare",)
        elif key == "timeout":
            timeout_s = float(val)
        elif key == "reset":
            if val not in ("soft", "reboot", "none"):
                raise ValueError(f"{path}: invalid @reset value {val!r}")
            reset = val
        elif key == "upload":
            if val not in ("paced", "storage"):
                raise ValueError(f"{path}: invalid @upload value {val!r}")
            upload = val

    return TestSpec(
        path=path,
        name=path.stem,
        requires=requires,
        timeout_s=timeout_s,
        reset=reset,
        upload=upload,
    )


def discover_tests(paths: list[Path]) -> list[TestSpec]:
    """Discover JS test files from files or directories, excluding `lib/` and `unit/`."""
    found: list[Path] = []
    seen: set[Path] = set()

    for raw_path in paths:
        if raw_path.is_file():
            resolved = raw_path.resolve()
            if resolved not in seen:
                seen.add(resolved)
                found.append(raw_path)
        elif raw_path.is_dir():
            for candidate in sorted(raw_path.rglob("*.js")):
                if any(part in ("lib", "unit", "__pycache__") for part in candidate.parts):
                    continue
                resolved = candidate.resolve()
                if resolved not in seen:
                    seen.add(resolved)
                    found.append(candidate)
        else:
            raise FileNotFoundError(f"test path not found: {raw_path}")

    return [parse_test_spec(p) for p in found]


def load_target_mode(config_path: Path, mode_name: str | None = None) -> TargetModeConfig:
    """Load a target profile JSON and select one active harness mode."""
    data = json.loads(config_path.read_text(encoding="utf-8"))
    target_name = str(data.get("name") or config_path.stem)
    board_ids = tuple(str(b) for b in data.get("board_ids", []))
    modes = data.get("modes")
    if not isinstance(modes, dict) or not modes:
        raise ValueError(f"{config_path}: target profile must define a non-empty 'modes' object")

    chosen = mode_name or data.get("default_mode") or next(iter(modes))
    if chosen not in modes:
        available = ", ".join(sorted(modes))
        raise ValueError(
            f"{config_path}: unknown mode {chosen!r} (available: {available})"
        )
    mode_data = modes[chosen]
    caps = tuple(str(c) for c in mode_data.get("capabilities", ["bare"]))
    selectors = str(mode_data.get("selectors", "none"))
    pins = dict(mode_data.get("pins", {}))
    devices = dict(mode_data.get("devices", {}))

    return TargetModeConfig(
        target_name=target_name,
        board_ids=board_ids,
        mode_name=chosen,
        selectors=selectors,
        capabilities=caps,
        pins=pins,
        devices=devices,
    )


def resolve_target_config_path(target_or_path: str) -> Path:
    """Resolve either a direct JSON path or a short target name in `bench/targets/`."""
    direct = Path(target_or_path)
    if direct.is_file():
        return direct
    candidate = REPO_ROOT / "bench" / "targets" / f"{target_or_path}.json"
    if candidate.is_file():
        return candidate
    raise FileNotFoundError(
        f"target config not found: {target_or_path!r} (checked {direct} and {candidate})"
    )


def load_secrets(secrets_path: Path) -> dict:
    """Load local secrets JSON and verify its root is a JSON object."""
    data = json.loads(secrets_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"{secrets_path}: secrets file must be a JSON object")
    return data


def _has_valid_wifi_secrets(secrets: dict | None) -> bool:
    if not isinstance(secrets, dict):
        return False
    wifi = secrets.get("wifi")
    if not isinstance(wifi, dict):
        return False
    ssid = wifi.get("ssid")
    password = wifi.get("password")
    if not isinstance(ssid, str) or not ssid or "REPLACE_WITH" in ssid:
        return False
    if not isinstance(password, str) or not password or "REPLACE_WITH" in password:
        return False
    return True


def active_capabilities(
    identity: BoardIdentity,
    target_mode: TargetModeConfig | None,
    secrets: dict | None = None,
) -> set[str]:
    """Compute effective capabilities from board probe, target mode, and secrets."""
    caps: set[str] = {"bare"}
    for cap, enabled in identity.capabilities.items():
        if enabled:
            caps.add(cap)
    if target_mode is not None:
        caps.update(target_mode.capabilities)
    if _has_valid_wifi_secrets(secrets):
        caps.add("wifi_secrets")
    return caps


def _classify_outcome(
    spec: TestSpec,
    parsed: RunResult,
    *,
    elapsed_s: float,
    timed_out: bool,
    panicked: bool,
    panic_lines: list[str],
    lines: list[str],
) -> TestCaseOutcome:
    if panicked:
        status = "PANIC"
        reason = panic_lines[0] if panic_lines else "ESP-IDF panic/reboot detected"
    elif timed_out:
        status = "TIMEOUT"
        reason = f"timed out after {spec.timeout_s:.1f}s without DONE="
    elif parsed.ok:
        status = "PASS"
        reason = ""
    else:
        status = "FAIL"
        if parsed.done_marker is None:
            reason = "missing DONE= marker"
        elif parsed.failed_count > 0:
            first_fail = next((c for c in parsed.checks if c.status == "FAIL"), None)
            reason = (
                f"{first_fail.name} {first_fail.details}".strip()
                if first_fail
                else "check failed"
            )
        else:
            reason = f"DONE={parsed.done_marker}"

    return TestCaseOutcome(
        name=parsed.test_name or spec.name,
        path=str(spec.path),
        status=status,
        elapsed_s=elapsed_s,
        passed=parsed.passed_count,
        failed=parsed.failed_count,
        skipped=parsed.skipped_count,
        reason=reason,
        info=dict(parsed.info),
        metrics=dict(parsed.metrics),
        panic_lines=list(panic_lines),
        lines=list(lines),
    )


def run_suite_on_session(
    session: ReplSession,
    port: str,
    specs: list[TestSpec],
    *,
    prelude_path: Path = DEFAULT_PRELUDE,
    target_mode: TargetModeConfig | None = None,
    expected: BoardExpectation | None = None,
    secrets: dict | None = None,
    upload_override: str | None = None,
    reset_override: str | None = None,
    reboot_method: str = "soft",
    compact: bool = True,
    fail_fast: bool = False,
    on_event: Callable[[str], None] | None = None,
    on_line: Callable[[str], None] | None = None,
) -> SuiteOutcome:
    """Execute a list of modular TestSpecs on one ReplSession with clean isolation."""
    suite_start = time.monotonic()

    session.sync()
    identity = probe_session(session, port)

    if expected is not None:
        mismatches = verify_identity(identity, expected)
        if mismatches:
            raise ValueError("; ".join(mismatches))

    if target_mode is not None and target_mode.board_ids:
        if identity.board not in target_mode.board_ids:
            raise ValueError(
                f"target profile {target_mode.target_name!r} expects board in "
                f"{list(target_mode.board_ids)}, got {identity.board!r}"
            )

    avail_caps = active_capabilities(identity, target_mode, secrets=secrets)
    target_payload = target_mode.to_bench_payload() if target_mode else None

    results: list[TestCaseOutcome] = []
    needs_resync = False

    for spec in specs:
        missing = [req for req in spec.requires if req not in avail_caps]
        if missing:
            reason = f"missing capability: {', '.join(missing)}"
            outcome = TestCaseOutcome(
                name=spec.name,
                path=str(spec.path),
                status="SKIP",
                skipped=1,
                reason=reason,
            )
            results.append(outcome)
            if on_event:
                on_event(f"[SKIP] {spec.name} ({reason})")
            continue

        if on_event:
            on_event(f"[RUN ] {spec.name} ({spec.path})")

        reset_mode = reset_override or spec.reset
        upload_mode = upload_override or spec.upload

        try:
            if needs_resync:
                session.reopen()
                session.sync()
                needs_resync = False

            if reset_mode == "reboot":
                session.reboot(method=reboot_method)
            elif reset_mode == "soft":
                session.soft_reset()

            if secrets is not None and "wifi_secrets" in spec.requires:
                session.inject_json_global("BENCH_SECRETS", secrets)

            script = bundle_test(
                test_path=spec.path,
                prelude_path=prelude_path,
                target_config=target_payload,
                compact=compact,
            )
            capture = session.run_script(
                script,
                timeout=spec.timeout_s,
                upload=upload_mode,
                wait_mode="done",
                on_line=on_line,
            )
            parsed = parse_output(capture.raw_text)
            outcome = _classify_outcome(
                spec,
                parsed,
                elapsed_s=capture.elapsed_s,
                timed_out=capture.timed_out,
                panicked=capture.panicked,
                panic_lines=capture.panic_lines,
                lines=capture.lines,
            )
            if capture.panicked or capture.timed_out:
                needs_resync = True
        except TransportError as exc:
            outcome = TestCaseOutcome(
                name=spec.name,
                path=str(spec.path),
                status="ERROR",
                reason=str(exc),
            )
            needs_resync = True

        results.append(outcome)
        if on_event:
            extra = f" — {outcome.reason}" if outcome.reason else ""
            on_event(
                f"[{outcome.status:<4}] {outcome.name} "
                f"({outcome.elapsed_s:.2f}s, {outcome.passed}P/{outcome.failed}F/{outcome.skipped}S){extra}"
            )

        if fail_fast and outcome.status not in ("PASS", "SKIP"):
            break

    return SuiteOutcome(
        timestamp_utc=datetime.now(timezone.utc).isoformat(),
        board=identity,
        target_mode=target_mode,
        upload_override=upload_override,
        reset_override=reset_override,
        elapsed_s=round(time.monotonic() - suite_start, 3),
        results=results,
    )
