"""Structured JSON and Markdown provenance reporting plus A/B run comparison."""

from __future__ import annotations

import json
from pathlib import Path

from .orchestrator import SuiteOutcome


def write_json_report(outcome: SuiteOutcome, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(outcome.to_dict(), indent=2) + "\n", encoding="utf-8")


def render_markdown_report(
    outcome: SuiteOutcome,
    *,
    title: str | None = None,
) -> str:
    """Render a concise, commit-ready Markdown provenance and results summary."""
    board = outcome.board
    heading = title or f"Espruino Suite Run — {board.board} ({board.git_commit})"
    overall = "PASS" if outcome.ok else "FAIL"
    caps = ", ".join(k for k, v in sorted(board.capabilities.items()) if v) or "none"
    jsvars = (
        f"{board.jsvars_free}/{board.jsvars_total}"
        if board.jsvars_free is not None and board.jsvars_total is not None
        else "n/a"
    )
    free_heap = f"{board.free_heap}" if board.free_heap is not None else "n/a"

    lines: list[str] = [
        f"# {heading}",
        "",
        f"**Overall**: `{overall}` — "
        f"{outcome.passed_count} passed, {outcome.failed_count} failed, "
        f"{outcome.skipped_count} skipped ({outcome.elapsed_s:.2f}s)",
        "",
        "## Provenance",
        "",
        "| Field | Value |",
        "|---|---|",
        f"| Timestamp (UTC) | `{outcome.timestamp_utc}` |",
        f"| Board | `{board.board}` |",
        f"| Espruino version | `{board.version}` |",
        f"| Firmware commit | `{board.git_commit}` |",
        f"| Serial port | `{board.port}` (`{board.resolved_tty}`) |",
        f"| Initial JSVars | `{jsvars}` |",
        f"| Initial native freeHeap | `{free_heap}` |",
        f"| Detected capabilities | `{caps}` |",
    ]

    if outcome.target_mode is not None:
        lines.append(
            f"| Target profile / mode | `{outcome.target_mode.target_name}` / `{outcome.target_mode.mode_name}` |"
        )
        lines.append(f"| Harness selectors | `{outcome.target_mode.selectors}` |")
    if outcome.upload_override:
        lines.append(f"| Upload override | `{outcome.upload_override}` |")
    if outcome.reset_override:
        lines.append(f"| Reset override | `{outcome.reset_override}` |")

    lines.extend(
        [
            "",
            "## Test Results",
            "",
            "| Test | Status | Checks (P/F/S) | Free Heap | Elapsed | Notes |",
            "|---|---|---|---:|---:|---|",
        ]
    )

    for res in outcome.results:
        heap = res.metrics.get("native_free_heap") or res.metrics.get("final_free_heap") or "—"
        checks = f"{res.passed}/{res.failed}/{res.skipped}"
        note = res.reason.replace("|", "\\|") if res.reason else ""
        lines.append(
            f"| `{res.name}` | `{res.status}` | `{checks}` | {heap} | {res.elapsed_s:.2f}s | {note} |"
        )

    failures = [r for r in outcome.results if r.status not in ("PASS", "SKIP")]
    if failures:
        lines.extend(["", "## Failure & Panic Details", ""])
        for res in failures:
            lines.append(f"### `{res.name}` (`{res.status}`)")
            lines.append("")
            if res.reason:
                lines.append(f"- Reason: `{res.reason}`")
            if res.panic_lines:
                lines.append("- Panic/reboot lines:")
                lines.append("```text")
                lines.extend(res.panic_lines)
                lines.append("```")
            if res.lines:
                tail = res.lines[-20:]
                lines.append("- Serial tail:")
                lines.append("```text")
                lines.extend(tail)
                lines.append("```")
            lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def write_markdown_report(
    outcome: SuiteOutcome,
    path: Path,
    *,
    title: str | None = None,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(render_markdown_report(outcome, title=title), encoding="utf-8")


def compare_suite_dicts(baseline: dict, candidate: dict) -> dict:
    """Compute structured A/B differences between two saved suite JSON records."""
    base_map = {r["name"]: r for r in baseline.get("results", [])}
    cand_map = {r["name"]: r for r in candidate.get("results", [])}
    all_names = list(dict.fromkeys([*base_map.keys(), *cand_map.keys()]))

    rows: list[dict] = []
    regressions: list[str] = []
    fixes: list[str] = []

    for name in all_names:
        b = base_map.get(name)
        c = cand_map.get(name)
        b_status = b["status"] if b else "ABSENT"
        c_status = c["status"] if c else "ABSENT"

        if b_status == c_status:
            delta = "unchanged"
        elif b_status == "PASS" and c_status not in ("PASS", "SKIP", "ABSENT"):
            delta = "REGRESSION"
            regressions.append(name)
        elif b_status not in ("PASS", "SKIP", "ABSENT") and c_status == "PASS":
            delta = "FIXED"
            fixes.append(name)
        else:
            delta = f"{b_status}->{c_status}"

        rows.append(
            {
                "name": name,
                "baseline_status": b_status,
                "candidate_status": c_status,
                "delta": delta,
                "baseline_elapsed_s": b.get("elapsed_s") if b else None,
                "candidate_elapsed_s": c.get("elapsed_s") if c else None,
            }
        )

    base_heap = baseline.get("board", {}).get("free_heap")
    cand_heap = candidate.get("board", {}).get("free_heap")
    heap_delta = (
        cand_heap - base_heap
        if isinstance(base_heap, int) and isinstance(cand_heap, int)
        else None
    )

    return {
        "baseline_board": baseline.get("board", {}),
        "candidate_board": candidate.get("board", {}),
        "heap_delta": heap_delta,
        "regressions": regressions,
        "fixes": fixes,
        "rows": rows,
    }


def render_comparison_markdown(baseline: dict, candidate: dict) -> str:
    """Render an A/B comparison table suitable for upstream PRs and results logs."""
    diff = compare_suite_dicts(baseline, candidate)
    b_board = diff["baseline_board"]
    c_board = diff["candidate_board"]

    lines: list[str] = [
        "# Espruino Suite Comparison (Baseline vs. Candidate)",
        "",
        "| Metric | Baseline | Candidate |",
        "|---|---|---|",
        f"| Board | `{b_board.get('board', 'UNKNOWN')}` | `{c_board.get('board', 'UNKNOWN')}` |",
        f"| Version | `{b_board.get('version', 'UNKNOWN')}` | `{c_board.get('version', 'UNKNOWN')}` |",
        f"| Git commit | `{b_board.get('git_commit', 'UNKNOWN')}` | `{c_board.get('git_commit', 'UNKNOWN')}` |",
        f"| Initial freeHeap | `{b_board.get('free_heap', 'n/a')}` | `{c_board.get('free_heap', 'n/a')}` |",
    ]

    if diff["heap_delta"] is not None:
        sign = "+" if diff["heap_delta"] >= 0 else ""
        lines.append(f"| Heap delta | — | `{sign}{diff['heap_delta']}` bytes |")

    lines.extend(
        [
            "",
            f"- **Regressions**: {len(diff['regressions'])}",
            f"- **Fixes**: {len(diff['fixes'])}",
            "",
            "## Per-Test Delta",
            "",
            "| Test | Baseline | Candidate | Delta |",
            "|---|---|---|---|",
        ]
    )

    for row in diff["rows"]:
        lines.append(
            f"| `{row['name']}` | `{row['baseline_status']}` | "
            f"`{row['candidate_status']}` | `{row['delta']}` |"
        )

    return "\n".join(lines) + "\n"
