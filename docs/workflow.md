# Espruino Development & Testing Workflow

## Repository Split

| Repository | Location | Responsibility |
|---|---|---|
| Local Espruino checkout | `~/EspruinoIDF5/Espruino` (`../Espruino`) | Firmware source changes, ESP-IDF 5 builds, flashing, branches pushed to `SimonGAndrews/Espruino` |
| Upstream Espruino | `https://github.com/espruino/Espruino` | Target `master` branch for focused PRs and GitHub issues |
| `ESP32_Gemini_Test` (this repo) | `~/EspruinoIDF5/ESP32_Gemini_Test` | Investigations, minimal Web IDE repros, automated test libraries, runner tools, and run results |

## Investigation-to-PR Lifecycle

Follow upstream [`../Espruino/AGENTS.md`](../../Espruino/AGENTS.md) and [`../Espruino/CONTRIBUTING.md`](../../Espruino/CONTRIBUTING.md) whenever modifying firmware.

1. **Sync baseline**: Confirm `../Espruino` `master` matches `upstream/master` and record its commit SHA.
2. **Reproduce on physical hardware**: Flash unmodified `upstream/master` onto the target board and create a **minimal, plain Web IDE reproducer** under `investigations/<area>/<topic>/repros/`.
3. **Isolate root cause**: Analyze `../Espruino` source, document findings in `investigations/<area>/<topic>/README.md`, and keep scope to one confirmed defect per issue/PR.
4. **Implement minimal fix**: Create a clean feature/fix branch from `upstream/master` in `../Espruino`, keeping changes uncommitted in the working tree until built, tested, and verified.
   - Identify core (`src/`, shared `libs/`) vs. target (`targets/esp32/`, `libs/*/esp32/`, `boards/ESP32*.py`) scope before modifying any shared core file, and discuss target-only alternatives and pros/cons with the user first.
   - Avoid static variables, code duplication, and unnecessary abstraction (flash and RAM are scarce across Espruino targets).
   - Never hold raw pointers to unlocked `JsVar`s across anything that can allocate, run JS, GC, or call `E.defrag()`; account for flat, multi-block, and native/flash (`Storage.read`) string layouts when touching core/string/lexer code.
5. **Check code patterns & measure size**:
   - Run `python3 scripts/check_code_patterns.py` on modified files in `../Espruino`.
   - Always `make clean` when switching boards (`gen/platform_config.h` is not regenerated otherwise).
   - Measure and record **before/after flash size** (app binary / section sizes from clean builds on the affected board(s)).
   - If modifying shared core JS code, build `BOARD=LINUX RELEASE=1` and run `bin/espruino --test-all` before and after, comparing the exact list of failing tests.
6. **Qualify on hardware**:
   - Re-run the minimal reproducer and confirm the fix.
   - Run relevant regression tests in `tests/` (including overlap, reset, and heap-stability checks where applicable).
   - When touching shared `targets/esp32/` code, clean-build and validate across available ESP32-family targets (`ESP32`, `ESP32C3`, `ESP32S3`, etc.).
7. **Record evidence**: Save structured provenance, size deltas, and run summaries under `results/`.
8. **Commit & submit upstream**: Only commit changes in `../Espruino` after verification/testing is complete and with explicit user approval. Then draft concise issue/PR text (referencing the minimal Web IDE reproducer, flash-size delta, and hardware evidence), push the branch to `SimonGAndrews/Espruino`, and open a PR against `espruino/Espruino` when instructed.

## Provenance Checklist for Hardware Runs

Every authoritative hardware run should capture:
- Board ID (`process.env.BOARD`), Espruino version (`process.version`), and firmware Git commit (`process.env.GIT_COMMIT`)
- ESP-IDF version, build flags (e.g. `RELEASE=1`), and clean-build binary/flash/heap size delta when comparing a fix
- Serial device path (`/dev/serial/by-path/` preferred) and V1 harness mode / selector state
- Observed passes, failures, skips, key metrics (e.g. free heap delta), and any unexpected resets or crash/panic output

---

## ESP-IDF 5 Build, Flash & Host Commands (`../Espruino`)

Always source `esp-idf-5/esp-idf/export.sh`, build from a named local branch in `../Espruino` (never from a detached `HEAD`), keep firmware changes uncommitted until verified/tested and approved by the user, and run `make clean` whenever switching `BOARD=` targets (`gen/platform_config.h` is not rebuilt otherwise). Do **not** use `git worktree` in `../Espruino`, and leave unrelated WIP branches untouched.

```bash
# 1. Clean-build release firmware for ESP32 / ESP32C3 / ESP32S3
cd ../Espruino
source esp-idf-5/esp-idf/export.sh
export ESP_IDF_PATH="$IDF_PATH"
make clean && BOARD=ESP32 RELEASE=1 make
# Record exact: "espruino.bin binary size 0x... bytes ... free"

# 2. Flash to a specific /dev/serial/by-path/ port
cd bin && idf.py -p /dev/serial/by-path/<port> flash

# 3. Linux build & full core JS parity test (when touching src/ core files)
cd ../Espruino
make clean && BOARD=LINUX RELEASE=1 make
./bin/espruino --test-all
# Compare exact pass/fail count and failing test names vs. baseline commit
# (e.g. bb82f7d10 = 403/408 with the same 4 baseline fails)

# 4. Prove byte-for-byte identical non-ESP32 object code (when editing shared src/)
# Build obj/src/<file>.o on BOARD=LINUX RELEASE=1 alongside the baseline commit's
# source compiled with the exact `make -n obj/src/<file>.o` command, then compare:
size obj/src/<file>.o /tmp/<file>_base.o
diff -u <(objdump -d /tmp/<file>_base.o | tail -n +4) <(objdump -d obj/src/<file>.o | tail -n +4)

# 5. Pattern check (requires tree-sitter + tree-sitter-c Python packages)
python3 scripts/check_code_patterns.py src/<modified>.c
```

## Hardware Test Commands (`espruino_test` CLI)

Run from the root of `ESP32_Gemini_Test` with `PYTHONPATH=tools`:

```bash
# Discover connected boards and verify identity (always run first)
PYTHONPATH=tools python3 -m espruino_test.cli probe

# Inspect V1 silkscreen jumper/selector checklist for a target & mode
PYTHONPATH=tools python3 -m espruino_test.cli modes esp32_v1
PYTHONPATH=tools python3 -m espruino_test.cli modes esp32_c3_v1

# Run a single modular test or standalone Web IDE reproducer (`--raw`)
PYTHONPATH=tools python3 -m espruino_test.cli run tests/peripherals/onewire/ds18b20_soak.js \
  --port /dev/serial/by-path/<port> --target esp32_v1 --mode baseline
PYTHONPATH=tools python3 -m espruino_test.cli run investigations/<area>/<topic>/repros/<repro>.js \
  --raw --port /dev/serial/by-path/<port>

# Run a suite and save provenance JSON + Markdown reports under results/raw/
PYTHONPATH=tools python3 -m espruino_test.cli suite tests/peripherals/onewire \
  --port /dev/serial/by-path/<port> --target esp32_v1 --mode baseline \
  --expect-board ESP32 --expect-commit <sha> \
  --title "ESP32 V1 OneWire Verification" \
  --json-out results/raw/run.json --md-out results/raw/run.md

# Compare baseline vs. candidate suite JSON reports
PYTHONPATH=tools python3 -m espruino_test.cli compare results/raw/base.json results/raw/fix.json

# Export a modular test as one pasteable standalone Web IDE script
PYTHONPATH=tools python3 -m espruino_test.cli export tests/peripherals/onewire/ds18b20_soak.js \
  --target esp32_v1 --mode baseline --compact
```

## Engineering & Upstream PR Standards (`@gfwilliams`)

- **IRAM & heap discipline**: Never put peripheral code into IRAM (`IRAM_ATTR` / `HOT_FUNCTION`) without first A/B testing a **0-IRAM (flash-only)** alternative. On Classic `ESP32`, IRAM is a tight fixed pool needed by core interpreter hot paths; on `ESP32C3`, IRAM comes directly out of user heap (`freeHeap`).
- **Zero-impact non-ESP32 isolation**: If an ESP32 fix touches a shared `src/` file, isolate it cleanly behind `#ifdef ESP32` / `#else` (or equivalent pure guard) so non-ESP32 targets have zero deleted lines and byte-for-byte identical `.o` machine code — eliminating cross-architecture regression risk.
- **Single-binary variant coverage**: Because Espruino ships one binary per `BOARD=` definition (`ESP32`, `ESP32C3`, `ESP32S3`), verify pin/PSRAM/boot fixes with the **exact same compiled binary** across relevant hardware variants (e.g. non-PSRAM WROOM and 4 MB PSRAM WROVER for `BOARD=ESP32`).
- **V1 harness safety**: Before requesting any harness reconfiguration, state the **exact PCB silkscreen jumper labels** and wait for explicit operator confirmation.
- **Upstream issue/PR readiness**: Draft issues and PRs under `investigations/<area>/<topic>/issue-draft.md` (with plain-language root cause, exact ESP-IDF/Espruino citations, standalone Web IDE reproducer, minimal diff, clean flash/RAM deltas, and before/after hardware evidence). Always wait for explicit user approval before pushing firmware branches or opening GitHub issues/PRs.
