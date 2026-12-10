# Current Position & Session Handoff

- **Last updated**: `2026-12-10`
- **Active Investigation Register**: [`../../investigations/INDEX.md`](../../investigations/INDEX.md)
- **Latest Full V1 Regression**: [`../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`](../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md)

## Environment & Toolchain

- **Sibling firmware repo**: `../Espruino` (`~/EspruinoIDF5/Espruino`) — push target `origin` (`SimonGAndrews/Espruino`), upstream `upstream` (`espruino/Espruino`).
- **ESP-IDF version**: `5.5.3` (`source ../Espruino/esp-idf-5/esp-idf/export.sh`). Espruino has fully migrated to ESP-IDF 5; do **not** add ESP-IDF 4 compatibility guards or notes.
- **Host test runner**: `PYTHONPATH=tools python3 -m espruino_test ...` (Python 3.12+ + `pyserial`; unit suite `PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v`, `22/22` passing).
- **Local static-check caveat**: `../Espruino/scripts/check_code_patterns.py` requires `tree-sitter` and `tree-sitter-c` Python packages (`pip install tree-sitter tree-sitter-c`); record explicitly when blocked locally.

## `../Espruino` Branch Inventory

*(Always inspect `git -C ../Espruino status` and `git branch -vv` before switching branches — do **not** touch unrelated WIP branches or worktrees.)*

| Branch | Commit | Status | Purpose |
|---|---|---|---|
| `validation/v1-baseline-6e717dea0` | `6e717dea0` | Reference | Pre-optimization `upstream/master` baseline (`2v29.574`) |
| `validation/v1-master-bb82f7d10` | `bb82f7d10` | Reference | Post-optimization V1 regression baseline (`2v29.580`, inc. `2061235f4`, `dab1a4450`, `bb82f7d10`) |
| `fix/esp32-non-psram-gpio16-17` | `0010c9012` | Local (unpushed) | **`GPIO-001`** 1-file fix (`targets/esp32/jshardware.c`, `+80 B` flash); verified on WROOM (`ESP32_V1`) + 4 MB PSRAM WROVER |
| `fix/esp32-onewire-timing` | `2cbe5e579` | Local (unpushed) | **`ONEWIRE-001`** 1-file, 0-IRAM, zero-non-ESP32-impact fix (`src/jswrap_onewire.c`, `+336 B` ESP32 / `+256 B` ESP32C3 / `0 B` IRAM); verified on `ESP32_V1`, `ESP32_C3_V1`, and Linux `--test-all` (`403/408`) |
| `test/esp32s3-timelock-control`, `test/s3-net-queue-control`, etc. | — | Unrelated WIP | User's separate ESP32-S3 workstreams — **leave untouched** |

*(Note: `upstream/master` has continued moving past `bb82f7d10`; run `git fetch upstream` and branch from up-to-date `upstream/master` for new defects.)*

## Bench Hardware Inventory

Always run `PYTHONPATH=tools python3 -m espruino_test.cli probe` live rather than assuming `/dev/serial/by-path/` bindings or current jumper states.

| Target Profile | Chip / Board | Identifier | Target Usage Sheet |
|---|---|---|---|
| `esp32_v1` | Classic `ESP32` WROOM (non-PSRAM) on V1 harness | MAC `08:b6:1f:70:14:e8` | [`../targets/esp32-v1.md`](../targets/esp32-v1.md) |
| `esp32_c3_v1` | `ESP32C3` on V1 harness | MAC `dc:da:0c:d1:c1:90` | [`../targets/esp32-c3-v1.md`](../targets/esp32-c3-v1.md) |
| Bare WROVER (no dedicated target JSON) | Classic `ESP32` 4 MB PSRAM WROVER | MAC `94:b9:7e:41:5e:f4` | Verified for `GPIO-001` PSRAM coexistence |
| `esp32_s3` | Bare `ESP32S3` (native USB-Serial-JTAG) | — | [`../targets/esp32-s3.md`](../targets/esp32-s3.md) |

## Active Investigations, Next Steps & Deferred Work

1. **`GPIO-001`** ([folder](../../investigations/gpio/esp32-gpio17-spiclk-leak/README.md)):
   - **State**: Upstream issue [#2810](https://github.com/espruino/Espruino/issues/2810) filed; fix verified on non-PSRAM WROOM and 4 MB PSRAM WROVER (`fix/esp32-non-psram-gpio16-17` @ `0010c9012`).
   - **Next**: Await `@gfwilliams` / maintainer feedback before pushing branch and opening PR.
2. **`ONEWIRE-001`** ([folder](../../investigations/onewire/esp32-timing/README.md)):
   - **State**: Fix verified on `ESP32_V1`, `ESP32_C3_V1` (idle + 20 ms BLE + `Wifi.scan()`), and Linux `--test-all` + identical non-ESP32 `jswrap_onewire.o` (`fix/esp32-onewire-timing` @ `2cbe5e579`); [issue-draft.md](../../investigations/onewire/esp32-timing/issue-draft.md) updated with `## Background` and committed (`086ca84`).
   - **Next**: File upstream issue (and/or push `fix/esp32-onewire-timing` to `origin` for PR) when ready; optional `ESP32S3` clean-build/hardware sanity check on `2cbe5e579`.
3. **Upcoming workstreams**:
   - Build out `tests/radio/` (Wi-Fi, BLE, coexistence tests).
   - Expand `ESP32S3` build and hardware test coverage.
4. **Deferred — Hold until instructed**:
   - JS execution-speed and parser stack-depth benchmarking for Gordon's interpreter optimizations (`dab1a4450` / `2061235f4` and newer `upstream/master` commits) — explicitly deferred until his active optimization commits settle.

> **Maintenance rule**: Update this file in place at the end of any completed investigation milestone, PR submission, or regression run so new threads always start with accurate state.
