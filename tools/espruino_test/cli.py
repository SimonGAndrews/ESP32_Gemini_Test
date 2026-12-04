"""Command-line entry point for espruino_test."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys

from . import __version__
from .board import (
    BoardConfigError,
    BoardExpectation,
    check_unique_ports,
    discover_ports,
    format_identity_summary,
    probe_port,
    probe_session,
    verify_identity,
)
from .bundle import bundle_test
from .protocol import parse_output
from .transport import ReplSession, TransportError


REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PRELUDE = REPO_ROOT / "tests" / "lib" / "prelude.js"


def _is_modular_default(script_path: Path) -> bool:
    """Default to modular mode for JS files inside `tests/`, raw mode elsewhere."""
    try:
        rel = script_path.resolve().relative_to(REPO_ROOT / "tests")
    except ValueError:
        return False
    return bool(rel.parts) and rel.parts[0] != "unit"


def _add_expectation_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--expect-board", help="Require exact process.env.BOARD value.")
    parser.add_argument("--expect-version", help="Require exact process.version value.")
    parser.add_argument(
        "--expect-commit",
        help="Require process.env.GIT_COMMIT to start with this prefix.",
    )
    parser.add_argument(
        "--require",
        action="append",
        choices=("wifi", "ble"),
        default=[],
        help="Require a board capability (repeatable).",
    )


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
        compact=args.compact,
    )

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(bundled, encoding="utf-8")
    else:
        sys.stdout.write(bundled)
    return 0


def _cmd_probe(args: argparse.Namespace) -> int:
    ports = args.port or discover_ports()
    if not ports:
        print("error: no serial ports discovered (pass --port explicitly)", file=sys.stderr)
        return 2

    try:
        check_unique_ports(ports)
    except BoardConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    expected = BoardExpectation(
        board=args.expect_board,
        version=args.expect_version,
        git_commit=args.expect_commit,
        capabilities=tuple(args.require),
    )

    records: list[dict] = []
    had_error = False

    for port in ports:
        try:
            identity = probe_port(port, baud=args.baud)
        except TransportError as exc:
            had_error = True
            records.append({"port": port, "error": str(exc)})
            if not args.json:
                print(f"ERROR port={port} {exc}", file=sys.stderr)
            continue

        mismatches = verify_identity(identity, expected)
        if mismatches:
            had_error = True

        record = identity.to_dict()
        if mismatches:
            record["mismatches"] = mismatches
        records.append(record)

        if not args.json:
            print(format_identity_summary(identity))
            for item in mismatches:
                print(f"  MISMATCH: {item}", file=sys.stderr)

    if args.json:
        print(json.dumps(records, indent=2))

    return 2 if had_error else 0


def _cmd_run(args: argparse.Namespace) -> int:
    script_path = Path(args.script)
    if not script_path.is_file():
        print(f"error: script file not found: {script_path}", file=sys.stderr)
        return 2

    if args.raw and args.modular:
        print("error: --raw and --modular are mutually exclusive", file=sys.stderr)
        return 2

    is_raw = args.raw or (not args.modular and not _is_modular_default(script_path))
    timeout = args.timeout if args.timeout is not None else (10.0 if is_raw else 30.0)

    target_config = None
    if args.target_config:
        cfg_path = Path(args.target_config)
        target_config = json.loads(cfg_path.read_text(encoding="utf-8"))

    if is_raw:
        payload = script_path.read_text(encoding="utf-8")
    else:
        prelude_path = Path(args.prelude) if args.prelude else DEFAULT_PRELUDE
        if not prelude_path.is_file():
            print(f"error: prelude file not found: {prelude_path}", file=sys.stderr)
            return 2
        payload = bundle_test(
            test_path=script_path,
            prelude_path=prelude_path,
            target_config=target_config,
            compact=not args.no_compact,
        )

    expected = BoardExpectation(
        board=args.expect_board,
        version=args.expect_version,
        git_commit=args.expect_commit,
        capabilities=tuple(args.require),
    )

    on_line = None if args.quiet else (lambda line: print(line, flush=True))

    try:
        with ReplSession(port=args.port, baud=args.baud) as session:
            session.sync()
            if args.reset == "reboot":
                session.reboot(method=args.reboot_method)
            elif args.reset == "soft":
                session.soft_reset()

            identity = probe_session(session, args.port)
            if not args.quiet:
                print(f"# {format_identity_summary(identity)}", flush=True)

            mismatches = verify_identity(identity, expected)
            if mismatches:
                for item in mismatches:
                    print(f"error: {item}", file=sys.stderr)
                return 2

            capture = session.run_script(
                payload,
                timeout=timeout,
                upload=args.upload,
                wait_mode="raw" if is_raw else "done",
                wait_for=args.wait_for,
                on_line=on_line,
            )
    except TransportError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    parsed = parse_output(capture.raw_text)
    if is_raw:
        ok = capture.completed and not capture.panicked and not capture.timed_out
        if parsed.failed_count > 0 or (
            parsed.done_marker and parsed.done_marker.upper() == "FAIL"
        ):
            ok = False
    else:
        ok = parsed.ok and not capture.timed_out and not capture.panicked

    summary = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "script": str(script_path),
        "mode": "raw" if is_raw else "modular",
        "upload": args.upload,
        "reset": args.reset,
        "elapsed_s": capture.elapsed_s,
        "ok": ok,
        "completed": capture.completed,
        "timed_out": capture.timed_out,
        "panicked": capture.panicked,
        "panic_lines": capture.panic_lines,
        "board": identity.to_dict(),
        "parsed": {
            "test_name": parsed.test_name,
            "target": parsed.target,
            "done_marker": parsed.done_marker,
            "passed": parsed.passed_count,
            "failed": parsed.failed_count,
            "skipped": parsed.skipped_count,
            "info": parsed.info,
            "metrics": parsed.metrics,
        },
        "lines": capture.lines,
    }

    if args.json_out:
        out_path = Path(args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    status_label = "PASS" if ok else ("PANIC" if capture.panicked else ("TIMEOUT" if capture.timed_out else "FAIL"))
    print(
        f"# RESULT={status_label} elapsed={capture.elapsed_s:.2f}s "
        f"passed={parsed.passed_count} failed={parsed.failed_count} "
        f"skipped={parsed.skipped_count} panics={len(capture.panic_lines)}",
        flush=True,
    )
    return 0 if ok else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="espruino-test",
        description="HIL test runner and utilities for Espruino on ESP32-family targets.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")

    subparsers = parser.add_subparsers(dest="command", required=True)

    # export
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
    export_p.add_argument(
        "--compact",
        action="store_true",
        help="Strip full-line comments and blank lines.",
    )
    export_p.add_argument("-o", "--output", help="Write bundled JS to file instead of stdout.")
    export_p.set_defaults(func=_cmd_export)

    # probe
    probe_p = subparsers.add_parser(
        "probe",
        help="Discover and probe connected Espruino boards for identity and capabilities.",
    )
    probe_p.add_argument(
        "--port",
        action="append",
        help="Serial port path (repeatable; defaults to auto-discovered ports).",
    )
    probe_p.add_argument("--baud", type=int, default=115200, help="Serial baud rate.")
    probe_p.add_argument("--json", action="store_true", help="Emit JSON output.")
    _add_expectation_args(probe_p)
    probe_p.set_defaults(func=_cmd_probe)

    # run
    run_p = subparsers.add_parser(
        "run",
        help="Run a modular test or raw Web IDE reproducer on a connected board.",
    )
    run_p.add_argument("script", help="Path to the JS test or reproducer script.")
    run_p.add_argument("--port", required=True, help="Serial port path (/dev/serial/by-path/... preferred).")
    run_p.add_argument("--baud", type=int, default=115200, help="Serial baud rate.")
    run_p.add_argument("--raw", action="store_true", help="Upload script verbatim without prelude.")
    run_p.add_argument("--modular", action="store_true", help="Force modular prelude bundling.")
    run_p.add_argument("--prelude", help="Override path to shared JS prelude.")
    run_p.add_argument("--target-config", help="Optional JSON target/harness pin-map config.")
    run_p.add_argument(
        "--no-compact",
        action="store_true",
        help="Do not strip comments/blank lines when uploading modular tests.",
    )
    run_p.add_argument(
        "--reset",
        choices=("soft", "reboot", "none"),
        default="soft",
        help="Reset strategy before probing and running (default: soft).",
    )
    run_p.add_argument(
        "--reboot-method",
        choices=("soft", "rts"),
        default="soft",
        help="Chip reboot trigger when --reset=reboot (default: soft E.reboot()).",
    )
    run_p.add_argument(
        "--upload",
        choices=("paced", "storage"),
        default="paced",
        help="Upload method (default: paced).",
    )
    run_p.add_argument(
        "--timeout",
        type=float,
        help="Execution timeout in seconds (default: 30s modular, 10s raw).",
    )
    run_p.add_argument(
        "--wait-for",
        help="Stop early once a serial line contains this marker.",
    )
    run_p.add_argument("--quiet", action="store_true", help="Suppress live serial streaming.")
    run_p.add_argument("--json-out", help="Write structured run evidence JSON to this path.")
    _add_expectation_args(run_p)
    run_p.set_defaults(func=_cmd_run)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
