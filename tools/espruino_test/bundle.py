"""Compose modular JS tests with shared prelude and optional target config."""

from __future__ import annotations

import json
from pathlib import Path


def compact_js(source: str) -> str:
    """Conservatively strip full-line `//` comments and blank lines.

    Intended for modular test uploads to minimize serial transfer time and
    JSVar parser overhead without risking mutation of string literals.
    """
    out: list[str] = []
    for raw_line in source.splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        out.append(stripped)
    return "\n".join(out) + ("\n" if out else "")


def bundle_test(
    test_path: Path,
    prelude_path: Path | None = None,
    target_config: dict | None = None,
    *,
    compact: bool = False,
) -> str:
    """Return a single standalone Espruino JS script ready for REPL or Web IDE."""
    sections: list[str] = []

    if not compact:
        sections.append(f"// Generated standalone bundle for {test_path.name}")

    if target_config is not None:
        encoded = (
            json.dumps(target_config, separators=(",", ":"))
            if compact
            else json.dumps(target_config, indent=2)
        )
        sections.append(f"var BENCH_TARGET = {encoded};")

    if prelude_path is not None:
        prelude_src = prelude_path.read_text(encoding="utf-8")
        sections.append(
            compact_js(prelude_src).rstrip() if compact else prelude_src.rstrip()
        )

    test_src = test_path.read_text(encoding="utf-8")
    sections.append(compact_js(test_src).rstrip() if compact else test_src.rstrip())
    return ("\n" if compact else "\n\n").join(sections) + "\n"
