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
4. **Implement minimal fix**: Create a clean feature/fix branch from `upstream/master` in `../Espruino`.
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
8. **Submit upstream**: Draft concise issue/PR text (referencing the minimal Web IDE reproducer, flash-size delta, and hardware evidence), push the branch to `SimonGAndrews/Espruino`, and open a PR against `espruino/Espruino`.

## Provenance Checklist for Hardware Runs

Every authoritative hardware run should capture:
- Board ID (`process.env.BOARD`), Espruino version (`process.version`), and firmware Git commit (`process.env.GIT_COMMIT`)
- ESP-IDF version, build flags (e.g. `RELEASE=1`), and clean-build binary/flash size delta when comparing a fix
- Serial device path (`/dev/serial/by-path/` preferred) and V1 harness mode / selector state
- Observed passes, failures, skips, key metrics (e.g. free heap delta), and any unexpected resets or crash/panic output
