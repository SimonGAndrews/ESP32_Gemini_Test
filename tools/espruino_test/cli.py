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
from .orchestrator import (
    DEFAULT_PRELUDE,
    DEFAULT_SECRETS,
    REPO_ROOT,
    discover_tests,
    load_secrets,
    load_target_mode,
    resolve_target_config_path,
    run_suite_on_session,
)
from .protocol import parse_output
from .report import (
    compare_suite_dicts,
    render_comparison_markdown,
    write_json_report,
    write_markdown_report,
)
from .transport import ReplSession, TransportError


def _is_modular_default(script_path: Path) -> bool:
    """Default to modular mode for JS files inside `tests/`, raw mode elsewhere."""
    try:
        rel = script_path.resolve().relative_to(REPO_ROOT / "tests")
    except ValueError:
        return False
    return bool(rel.parts) and rel.parts[0] != "unit"


def _resolve_single_port(explicit_port: str | None) -> str:
    if explicit_port:
        return explicit_port
    discovered = discover_ports()
    if len(discovered) == 1:
        return discovered[0]
    if not discovered:
        raise BoardConfigError("no serial ports discovered; pass --port explicitly")
    joined = ", ".join(discovered)
    raise BoardConfigError(
        f"multiple serial ports discovered ({joined}); pass --port explicitly"
    )


def _resolve_secrets(secrets_arg: str | None) -> dict | None:
    if secrets_arg == "none":
        return None
    if secrets_arg is not None:
        path = Path(secrets_arg)
        if not path.is_file():
            raise ValueError(f"secrets file not found: {path}")
        return load_secrets(path)
    if DEFAULT_SECRETS.is_file():
        return load_secrets(DEFAULT_SECRETS)
    return None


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
        try:
            cfg_path = resolve_target_config_path(args.target_config)
            mode_cfg = load_target_mode(cfg_path, args.mode)
            target_config = mode_cfg.to_bench_payload()
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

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

    try:
        port = _resolve_single_port(args.port)
    except BoardConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    is_raw = args.raw or (not args.modular and not _is_modular_default(script_path))
    timeout = args.timeout if args.timeout is not None else (10.0 if is_raw else 30.0)

    target_config = None
    if args.target_config:
        try:
            cfg_path = resolve_target_config_path(args.target_config)
            mode_cfg = load_target_mode(cfg_path, args.mode)
            target_config = mode_cfg.to_bench_payload()
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    try:
        secrets = _resolve_secrets(args.secrets)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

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
        with ReplSession(port=port, baud=args.baud) as session:
            session.sync()
            if args.reset == "reboot":
                session.reboot(method=args.reboot_method)
            elif args.reset == "soft":
                session.soft_reset()

            identity = probe_session(session, port)
            if not args.quiet:
                print(f"# {format_identity_summary(identity)}", flush=True)

            mismatches = verify_identity(identity, expected)
            if mismatches:
                for item in mismatches:
                    print(f"error: {item}", file=sys.stderr)
                return 2

            if secrets is not None and not is_raw:
                session.inject_json_global("BENCH_SECRETS", secrets)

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
    try:
        secrets = _resolve_secrets(args.secrets)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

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

    status_label = (
        "PASS"
        if ok
        else (
            "PANIC"
            if capture.panicked
            else ("TIMEOUT" if capture.timed_out else "FAIL")
        )
    )
    print(
        f"# RESULT={status_label} elapsed={capture.elapsed_s:.2f}s "
        f"passed={parsed.passed_count} failed={parsed.failed_count} "
        f"skipped={parsed.skipped_count} panics={len(capture.panic_lines)}",
        flush=True,
    )
    return 0 if ok else 1


def _cmd_suite(args: argparse.Namespace) -> int:
    try:
        port = _resolve_single_port(args.port)
    except BoardConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    raw_paths = [Path(p) for p in args.paths] if args.paths else [REPO_ROOT / "tests" / "core"]
    try:
        specs = discover_tests(raw_paths)
    except (FileNotFoundError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if not specs:
        print("error: no JS test files discovered", file=sys.stderr)
        return 2

    target_mode = None
    if args.target_config:
        try:
            cfg_path = resolve_target_config_path(args.target_config)
            target_mode = load_target_mode(cfg_path, args.mode)
        except (OSError, ValueError, json.JSONDecodeError) as exc:
            print(f"error: {exc}", file=sys.stderr)
            return 2

    prelude_path = Path(args.prelude) if args.prelude else DEFAULT_PRELUDE
    if not prelude_path.is_file():
        print(f"error: prelude file not found: {prelude_path}", file=sys.stderr)
        return 2

    try:
        secrets = _resolve_secrets(args.secrets)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    expected = BoardExpectation(
        board=args.expect_board,
        version=args.expect_version,
        git_commit=args.expect_commit,
        capabilities=tuple(args.require),
    )

    if target_mode is not None and not args.quiet:
        print(
            f"# TARGET={target_mode.target_name} MODE={target_mode.mode_name} "
            f"SELECTORS={target_mode.selectors}",
            flush=True,
        )

    on_event = None if args.quiet else (lambda msg: print(msg, flush=True))
    on_line = (
        (lambda line: print(f"  | {line}", flush=True))
        if (args.verbose and not args.quiet)
        else None
    )

    try:
        with ReplSession(port=port, baud=args.baud) as session:
            outcome = run_suite_on_session(
                session,
                port,
                specs,
                prelude_path=prelude_path,
                target_mode=target_mode,
                expected=expected,
                secrets=secrets,
                upload_override=args.upload,
                reset_override=args.reset,
                reboot_method=args.reboot_method,
                compact=not args.no_compact,
                fail_fast=args.fail_fast,
                on_event=on_event,
                on_line=on_line,
            )
    except (TransportError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if args.json_out:
        write_json_report(outcome, Path(args.json_out))
    if args.md_out:
        write_markdown_report(outcome, Path(args.md_out), title=args.title)

    print(f"# {format_identity_summary(outcome.board)}", flush=True)
    print(
        f"# SUITE={'PASS' if outcome.ok else 'FAIL'} "
        f"total={len(outcome.results)} passed={outcome.passed_count} "
        f"failed={outcome.failed_count} skipped={outcome.skipped_count} "
        f"elapsed={outcome.elapsed_s:.2f}s",
        flush=True,
    )
    return 0 if outcome.ok else 1


def _cmd_compare(args: argparse.Namespace) -> int:
    try:
        baseline = json.loads(Path(args.baseline).read_text(encoding="utf-8"))
        candidate = json.loads(Path(args.candidate).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"error: cannot load suite JSON: {exc}", file=sys.stderr)
        return 2

    md = render_comparison_markdown(baseline, candidate)
    if args.md_out:
        out_path = Path(args.md_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(md, encoding="utf-8")
    else:
        sys.stdout.write(md)

    diff = compare_suite_dicts(baseline, candidate)
    return 1 if diff["regressions"] else 0


def _cmd_modes(args: argparse.Namespace) -> int:
    try:
        cfg_path = resolve_target_config_path(args.target)
        data = json.loads(cfg_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    print(f"Target: {data.get('name', cfg_path.stem)} ({data.get('description', '')})")
    print(f"Boards: {', '.join(data.get('board_ids', []))}")
    if data.get("console"):
        print(f"Console: {data['console']}")
    print()
    default_mode = data.get("default_mode")
    for mode_name, mode_data in data.get("modes", {}).items():
        tag = " [default]" if mode_name == default_mode else ""
        legacy = mode_data.get("legacy_name")
        legacy_str = f" ({legacy})" if legacy else ""
        caps = ", ".join(mode_data.get("capabilities", []))
        print(f"Mode: {mode_name}{tag}{legacy_str}")
        print(f"  Capabilities: {caps}")
        print(f"  Silkscreen selectors: {mode_data.get('selectors', 'none')}")
    return 0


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
        "--target",
        dest="target_config",
        help="Target profile name (e.g. esp32_v1) or JSON path to embed as BENCH_TARGET.",
    )
    export_p.add_argument("--mode", help="Harness mode inside --target-config.")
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
    run_p.add_argument(
        "--port",
        help="Serial port path (auto-selected when exactly one board is connected).",
    )
    run_p.add_argument("--baud", type=int, default=115200, help="Serial baud rate.")
    run_p.add_argument("--raw", action="store_true", help="Upload script verbatim without prelude.")
    run_p.add_argument("--modular", action="store_true", help="Force modular prelude bundling.")
    run_p.add_argument("--prelude", help="Override path to shared JS prelude.")
    run_p.add_argument(
        "--target-config",
        "--target",
        dest="target_config",
        help="Target profile name (e.g. esp32_v1) or JSON path.",
    )
    run_p.add_argument("--mode", help="Harness mode inside --target-config.")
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
    run_p.add_argument(
        "--secrets",
        help="Path to local secrets JSON (auto-loads bench/local_secrets.json when present; pass 'none' to disable).",
    )
    _add_expectation_args(run_p)
    run_p.set_defaults(func=_cmd_run)

    # suite
    suite_p = subparsers.add_parser(
        "suite",
        help="Discover and execute a suite of modular JS tests with provenance reporting.",
    )
    suite_p.add_argument(
        "paths",
        nargs="*",
        help="Test files or directories to run (default: tests/core).",
    )
    suite_p.add_argument(
        "--port",
        help="Serial port path (auto-selected when exactly one board is connected).",
    )
    suite_p.add_argument("--baud", type=int, default=115200, help="Serial baud rate.")
    suite_p.add_argument(
        "--target-config",
        "--target",
        dest="target_config",
        help="Target profile name (e.g. esp32_v1) or JSON path under bench/targets/.",
    )
    suite_p.add_argument("--mode", help="Harness mode inside --target-config.")
    suite_p.add_argument("--prelude", help="Override path to shared JS prelude.")
    suite_p.add_argument(
        "--upload",
        choices=("paced", "storage"),
        help="Override per-test @upload method.",
    )
    suite_p.add_argument(
        "--reset",
        choices=("soft", "reboot", "none"),
        help="Override per-test @reset policy.",
    )
    suite_p.add_argument(
        "--reboot-method",
        choices=("soft", "rts"),
        default="soft",
        help="Chip reboot trigger when reset=reboot (default: soft).",
    )
    suite_p.add_argument(
        "--no-compact",
        action="store_true",
        help="Do not strip comments/blank lines before upload.",
    )
    suite_p.add_argument(
        "--fail-fast",
        action="store_true",
        help="Stop suite execution after the first failure, panic, or timeout.",
    )
    suite_p.add_argument(
        "--verbose",
        action="store_true",
        help="Stream every serial output line during suite execution.",
    )
    suite_p.add_argument("--quiet", action="store_true", help="Suppress progress output.")
    suite_p.add_argument("--json-out", help="Write structured suite JSON evidence to this path.")
    suite_p.add_argument("--md-out", help="Write Markdown provenance summary to this path.")
    suite_p.add_argument("--title", help="Custom heading for Markdown report.")
    suite_p.add_argument(
        "--secrets",
        help="Path to local secrets JSON (auto-loads bench/local_secrets.json when present; pass 'none' to disable).",
    )
    _add_expectation_args(suite_p)
    suite_p.set_defaults(func=_cmd_suite)

    # compare
    cmp_p = subparsers.add_parser(
        "compare",
        help="Compare two saved suite JSON reports (baseline vs. candidate) in Markdown.",
    )
    cmp_p.add_argument("baseline", help="Baseline suite JSON report path.")
    cmp_p.add_argument("candidate", help="Candidate suite JSON report path.")
    cmp_p.add_argument("--md-out", help="Write comparison Markdown to file instead of stdout.")
    cmp_p.set_defaults(func=_cmd_compare)

    # modes
    modes_p = subparsers.add_parser(
        "modes",
        help="Display silkscreen jumper/selector checklists and capabilities for a target profile.",
    )
    modes_p.add_argument("target", help="Target profile name (e.g. esp32_v1, esp32_c3_v1) or JSON path.")
    modes_p.set_defaults(func=_cmd_modes)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
