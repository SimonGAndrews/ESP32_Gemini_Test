"""Compose modular JS tests with shared prelude and optional target config."""

from __future__ import annotations

import json
from pathlib import Path


def bundle_test(
    test_path: Path,
    prelude_path: Path | None = None,
    target_config: dict | None = None,
) -> str:
    """Return a single standalone Espruino JS script ready for REPL or Web IDE."""
    sections: list[str] = [
        f"// Generated standalone bundle for {test_path.name}",
    ]

    if target_config is not None:
        encoded = json.dumps(target_config, indent=2)
        sections.append(f"var BENCH_TARGET = {encoded};")

    if prelude_path is not None:
        sections.append(prelude_path.read_text(encoding="utf-8").rstrip())

    sections.append(test_path.read_text(encoding="utf-8").rstrip())
    return "\n\n".join(sections) + "\n"
