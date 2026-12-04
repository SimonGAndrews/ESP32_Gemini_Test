"""Structured REPL output parser and crash/reboot detector."""

from __future__ import annotations

from dataclasses import dataclass, field
import re


PANIC_PATTERNS = (
    re.compile(r"Guru Meditation Error", re.IGNORECASE),
    re.compile(r"abort\(\)\s+was called", re.IGNORECASE),
    re.compile(r"Backtrace:\s*0x[0-9a-fA-F]+"),
    re.compile(r"\brst:0x[0-9a-fA-F]+\s*\("),
    re.compile(r"ESP-ROM:"),
)


@dataclass(frozen=True)
class CheckResult:
    status: str  # "PASS", "FAIL", or "SKIP"
    name: str
    details: str = ""


@dataclass
class RunResult:
    test_name: str | None = None
    target: str | None = None
    done_marker: str | None = None
    info: dict[str, str] = field(default_factory=dict)
    metrics: dict[str, str] = field(default_factory=dict)
    checks: list[CheckResult] = field(default_factory=list)
    panic_lines: list[str] = field(default_factory=list)

    @property
    def passed_count(self) -> int:
        return sum(1 for c in self.checks if c.status == "PASS")

    @property
    def failed_count(self) -> int:
        return sum(1 for c in self.checks if c.status == "FAIL")

    @property
    def skipped_count(self) -> int:
        return sum(1 for c in self.checks if c.status == "SKIP")

    @property
    def ok(self) -> bool:
        """True only when DONE= was seen cleanly with zero failures and zero panics."""
        if self.done_marker is None or self.done_marker.upper() == "FAIL":
            return False
        if self.failed_count > 0 or self.panic_lines:
            return False
        return True


def _split_kv(text: str) -> tuple[str, str] | None:
    if "=" not in text:
        return None
    key, value = text.split("=", 1)
    key = key.strip()
    if not key:
        return None
    return key, value.strip()


def _split_check(text: str) -> tuple[str, str]:
    parts = text.strip().split(None, 1)
    if not parts:
        return ("", "")
    if len(parts) == 1:
        return (parts[0], "")
    return (parts[0], parts[1])


def strip_repl_prompt(line: str) -> str:
    """Strip any leading Espruino `>` prompt character(s) and surrounding whitespace."""
    return line.strip().lstrip(">").strip()


def parse_output(raw_text: str) -> RunResult:
    """Parse structured test protocol lines and panic indicators from REPL output."""
    result = RunResult()
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue

        if any(p.search(line) for p in PANIC_PATTERNS):
            result.panic_lines.append(line)

        cleaned = strip_repl_prompt(line)
        if cleaned.startswith("TEST="):
            result.test_name = cleaned[len("TEST=") :].strip()
        elif cleaned.startswith("TARGET="):
            result.target = cleaned[len("TARGET=") :].strip()
        elif cleaned.startswith("INFO "):
            kv = _split_kv(cleaned[len("INFO ") :])
            if kv:
                result.info[kv[0]] = kv[1]
        elif cleaned.startswith("METRIC "):
            kv = _split_kv(cleaned[len("METRIC ") :])
            if kv:
                result.metrics[kv[0]] = kv[1]
        elif cleaned.startswith("PASS "):
            name, details = _split_check(cleaned[len("PASS ") :])
            if name:
                result.checks.append(CheckResult("PASS", name, details))
        elif cleaned.startswith("FAIL "):
            name, details = _split_check(cleaned[len("FAIL ") :])
            if name:
                result.checks.append(CheckResult("FAIL", name, details))
        elif cleaned.startswith("SKIP "):
            name, details = _split_check(cleaned[len("SKIP ") :])
            if name:
                result.checks.append(CheckResult("SKIP", name, details))
        elif cleaned.startswith("DONE="):
            result.done_marker = cleaned[len("DONE=") :].strip()

    return result
