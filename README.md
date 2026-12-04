# ESP32_Gemini_Test

Automated hardware-in-the-loop (HIL) test libraries, execution tooling, and firmware investigation records for contributing to [Espruino](https://github.com/espruino/Espruino) on ESP32-family microcontrollers (ESP-IDF 5).

## Repository Scope & Relationship to Espruino

- **Espruino firmware development** happens in the sibling checkout [`../Espruino`](../Espruino) on focused branches, pushed to [`SimonGAndrews/Espruino`](https://github.com/SimonGAndrews/Espruino) for upstream PRs against `espruino/Espruino` (`master`).
- **This repository (`ESP32_Gemini_Test`)** owns:
  1. **Investigations** (`investigations/`) — root-cause analyses, minimal Web IDE reproducers, and upstream issue/PR drafts.
  2. **Automated test libraries** (`tests/`) — reusable JavaScript test suites targeting ESP32-family boards (`ESP32`, `ESP32C3`, `ESP32S3`, etc.) on both bare boards and V1 test harness boards.
  3. **Test tooling** (`tools/`) — Python automation for probing connected boards, uploading/running tests over REPL, orchestrating multi-board radio tests, exporting standalone scripts, and recording structured results.
- **Test harness hardware development** (V1 schematics/PCBs and V2 harness design) is out of scope here; this repo consumes the existing V1 harness boards purely as runtime test infrastructure.

## Two-Tier JavaScript Philosophy

1. **Minimal issue reproducers (`investigations/<area>/<topic>/repros/`)**: Short, plain, zero-boilerplate Espruino JavaScript that can be pasted directly into the Espruino Web IDE or an upstream GitHub issue for `@gfwilliams`.
2. **Automated test libraries (`tests/`)**: Modular JavaScript tests using a lightweight shared prelude and declarative target/harness pin maps for scalable mass execution across targets — with an exporter to emit a single pasteable `.js` file whenever needed.

## Repository Layout

```text
ESP32_Gemini_Test/
├── README.md
├── AGENTS.md                  # Repo conventions & AI agent instructions
├── pyproject.toml             # Python runner package (`espruino_test`)
├── docs/                      # Operational docs (workflow, testing, V1 target usage, handoffs)
├── investigations/            # Root-level issue & code analysis workspaces + INDEX.md
├── bench/                     # Bench topology, V1 target pin/mode maps, secret templates
├── tests/                     # Automated JS test suites (core, peripherals, radio) & runner unit tests
├── tools/                     # Unified Python runner package (`espruino_test`)
└── results/                   # Dated test run summaries & provenance evidence
```

## Quick Start

Requires Python 3.12+ and `pyserial`.

```bash
# Run host unit tests for the runner tooling
PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v

# Invoke the CLI directly (or install editable with pip install -e .)
PYTHONPATH=tools python3 -m espruino_test --help
```

See [docs/README.md](docs/README.md) for the documentation map and [docs/workflow.md](docs/workflow.md) for the Espruino development and evidence workflow.
