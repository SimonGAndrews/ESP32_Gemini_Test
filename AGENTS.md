# Repository Instructions (AGENTS.md)

## Mission & Scope

`ESP32_Gemini_Test` supports testing, debugging, and upstream contributions to [Espruino](https://github.com/espruino/Espruino) on ESP32-family microcontrollers (ESP-IDF 5).

- **In scope**: firmware investigations, minimal Web IDE reproducers, automated JS test libraries (`ESP32`, `ESP32C3`, `ESP32S3`, etc.), Python test-execution tooling, V1 harness operational usage/pin maps, and structured test results.
- **Out of scope**: test harness hardware design, KiCad/PCB development, and V2 harness architecture (those live outside this repo).

## Session Start & Context Bootstrap

At the start of a new thread (or when resuming an investigation):
1. Read [`docs/handoff/CURRENT_STATUS.md`](docs/handoff/CURRENT_STATUS.md) and [`investigations/INDEX.md`](investigations/INDEX.md) for current branches, open issues, connected bench targets, and deferred work.
2. Follow [`docs/workflow.md`](docs/workflow.md) for ESP-IDF 5 build/flash commands, `espruino_test` usage, and upstream PR standards, plus [`docs/targets/README.md`](docs/targets/README.md) before touching V1 harness boards.
3. Update `investigations/INDEX.md` and `docs/handoff/CURRENT_STATUS.md` at the end of every milestone.

## Espruino Source & PR Workflow

- Firmware source lives in the sibling checkout `../Espruino` (`~/EspruinoIDF5/Espruino`). Follow upstream `../Espruino/AGENTS.md` and `../Espruino/CONTRIBUTING.md` for all firmware changes.
- Always branch from up-to-date `upstream/master` (`espruino/Espruino`) when developing fixes, and push to `origin` (`SimonGAndrews/Espruino`) for PRs. Build, test, and verify firmware changes in the working tree on that named local branch first; **only commit changes in `../Espruino` after verification/testing is complete and with explicit user approval**, and only push branches or open upstream issues/PRs when explicitly instructed by the user.
- Keep upstream issues and PRs **small, focused, and minimal** — one confirmed defect per issue/PR, aligned with Espruino maintainer (`@gfwilliams`) expectations.
- **Flash, IRAM, and RAM are scarce**: avoid code duplication, unnecessary abstraction, and new static variables. Never add peripheral code to IRAM (`IRAM_ATTR` / `HOT_FUNCTION`) without A/B testing a **0-IRAM** (flash-only) alternative first.
- **Core vs. target review before editing**: Espruino separates shared core files (`src/`, shared `libs/`) from target-specific files (`targets/esp32/`, `libs/*/esp32/`, `boards/ESP32*.py`). Before editing any shared core file, explicitly identify core vs. target scope and discuss target-only alternatives and pros/cons with the user first, as core changes require stronger justification for upstream acceptance.
- **Zero-impact non-ESP32 isolation**: when an ESP32 fix touches shared `src/` files, isolate it via purely additive `#ifdef ESP32` / `#else` (or pure guard) and verify identical non-ESP32 `obj/src/<file>.o` output.
- **Single-binary hardware coverage**: test `BOARD=ESP32` pin/PSRAM/boot fixes with the exact same compiled binary on both non-PSRAM (WROOM) and PSRAM (WROVER) hardware when applicable.
- **Git & IDF5 discipline**: full migration to ESP-IDF 5 is complete (no legacy IDF4 guards needed); always build from a named local branch in `../Espruino` (never from a detached `HEAD`, e.g., create a local tracking branch when evaluating an upstream branch); never use `git worktree` in `../Espruino`; leave unrelated user WIP branches untouched; always `make clean` when switching `BOARD=` targets.
- Measure and report **before/after flash size** (and `freeHeap` / IRAM impact on `ESP32C3`) from clean builds, and run `scripts/check_code_patterns.py` on all modified C files in `../Espruino` before opening a PR (noting explicitly if blocked by missing `tree-sitter`).
- When touching shared interpreter/core code, also run `bin/espruino --test-all` (Linux build) before/after and compare the exact failing-test list; watch out for unlocked `JsVar` pointers across allocations/`E.defrag()` and flat vs. multi-block vs. native/flash string layouts.
- Never commit firmware patches or binaries into `ESP32_Gemini_Test`; firmware changes belong in `../Espruino` branches.

## Two-Tier JavaScript Convention

1. **Issue reproducers (`investigations/<area>/<topic>/repros/*.js`)**:
   - Must be **plain, minimal, standalone Espruino JS** with zero framework/prelude dependency so they can be pasted directly into the Espruino Web IDE or a GitHub issue.
   - Keep them concise and easy to read and run manually.
2. **Automated test suites (`tests/`)**:
   - Use the shared JS prelude (`tests/lib/`) and declarative target/harness maps (`bench/targets/`) to avoid duplicating boilerplate.
   - Must still be exportable as single standalone REPL scripts when needed.
   - Always clean up timers, watches, listeners, pins, and network state on completion or timeout.

## Hardware Evidence & Provenance Rules

- Always verify and record board identity before trusting a hardware run:
  - `process.env.BOARD`, `process.version`, `process.env.GIT_COMMIT`
  - ESP-IDF version and build flags (e.g., `RELEASE=1`) when known
  - physical serial binding (`/dev/serial/by-path/` preferred) and V1 harness mode/selectors
- Reproduce defects on unmodified `upstream/master` hardware before proposing a fix.
- Always state exact PCB silkscreen jumper/selector labels and wait for explicit operator confirmation before any V1 harness mode change.
- Keep callback status, local API state, peer-observed state, and unexpected resets/panics recorded separately — never infer pass solely from a callback.
- If a test could not be executed on physical hardware, state that explicitly; never extrapolate hardware results.
- Never commit local Wi-Fi credentials or secrets (`bench/local_secrets.json` is gitignored); always inject credentials over serial with echo suppressed (`\x10` per-line prefix preferred, or `echo(false)`).

## Directory Conventions

- `docs/` — operational docs, V1 target usage sheets, testing architecture, and session handoffs.
- `investigations/` — root-level workspace with `INDEX.md` and one self-contained folder per investigation (`investigations/<area>/<topic>/`).
- `bench/` — machine-readable bench topology and V1 target/mode pin definitions.
- `tests/` — automated JS test libraries (`lib/`, `core/`, `peripherals/`, `radio/`) plus Python runner unit tests (`unit/`).
- `tools/` — unified Python package `espruino_test` (Python 3.12+, stdlib + `pyserial`).
- `results/` — dated run summaries and provenance records (`results/raw/` and `results/scratch/` are gitignored).
