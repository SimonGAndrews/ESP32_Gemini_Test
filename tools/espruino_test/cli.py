"""Command-line entry point for espruino_test."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from . import __version__
from .bundle import bundle_test


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PRELUDE = REPO_ROOT / "tests" / "lib" / "prelude.js"


def _cmd_export(args: argparse.Namespace) -> int:
    test_path = Path(args.test)
    if not test_path.is_file():
        print(f"error: test file not found: {test_path}", file=sys.stderr)
        return 2

    prelude_path: Path | None = None
    if not args.raw:
        prelude_path = Path(args.prelude) if args.prelude else DEFAULT_PRELUDE
        if not prelude_path.is_file():
            print(f"error: prelude file not found: {prelude_path}", file=sys.stderr)
            return 2

    target_config = None
    if args.target_config:
        cfg_path = Path(args.target_config)
        target_config = json.loads(cfg_path.read_text(encoding="utf-8"))

    bundled = bundle_test(
        test_path=test_path,
        prelude_path=prelude_path,
        target_config=target_config,
    )

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(bundled, encoding="utf-8")
    else:
        sys.stdout.write(bundled)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="espruino-test",
        description="HIL test runner and utilities for Espruino on ESP32-family targets.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")

    subparsers = parser.add_subparsers(dest="command", required=True)

    export_p = subparsers.add_parser(
        "export",
        help="Bundle a modular JS test into a single standalone Web IDE / REPL script.",
    )
    export_p.add_argument("test", help="Path to the JS test file.")
    export_p.add_argument("--prelude", help="Override path to shared JS prelude.")
    export_p.add_argument(
        "--target-config",
        help="Optional JSON target/harness pin-map config to embed as BENCH_TARGET.",
    )
    export_p.add_argument(
        "--raw",
        action="store_true",
        help="Export without prepending the shared prelude.",
    )
    export_p.add_argument("-o", "--output", help="Write bundled JS to file instead of stdout.")
    export_p.set_defaults(func=_cmd_export)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
