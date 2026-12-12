# Current Position & Session Handoff

- **Last updated**: `2026-12-12`
- **Active Investigation Register**: [`../../investigations/INDEX.md`](../../investigations/INDEX.md)
- **Latest Full V1 Regression**: [`../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`](../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md)
- **Latest `ESP32S3` Wi-Fi Evaluation**: [`../../results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md`](../../results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md)

## Environment & Toolchain

- **Sibling firmware repo**: `../Espruino` (`~/EspruinoIDF5/Espruino`) — push target `origin` (`SimonGAndrews/Espruino`), upstream `upstream` (`espruino/Espruino`).
- **ESP-IDF version**: `5.5.3` (`source ../Espruino/esp-idf-5/esp-idf/export.sh`). Espruino has fully migrated to ESP-IDF 5; do **not** add ESP-IDF 4 compatibility guards or notes.
- **Host test runner**: `PYTHONPATH=tools python3 -m espruino_test ...` (Python 3.12+ + `pyserial`; supports `--secrets` `\x10` injection from `bench/local_secrets.json` and USB-Serial-JTAG `reopen()` recovery; unit suite `PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v`, `23/23` passing).
- **Local static-check caveat**: `../Espruino/scripts/check_code_patterns.py` requires `tree-sitter` and `tree-sitter-c` Python packages (`pip install tree-sitter tree-sitter-c`); record explicitly when blocked locally.

## `../Espruino` Branch Inventory

*(Always inspect `git -C ../Espruino status` and `git branch -vv` before switching branches — do **not** touch unrelated WIP branches or worktrees.)*

| Branch | Commit | Status | Purpose |
|---|---|---|---|
| `master` | `f73b627d7` | Synced with `origin`/`upstream` | Current upstream baseline (`jshFlashRead` mmap Storage update) |
| `validation/v1-baseline-6e717dea0` | `6e717dea0` | Reference | Pre-optimization `upstream/master` baseline (`2v29.574`) |
| `validation/v1-master-bb82f7d10` | `bb82f7d10` | Reference | Post-optimization V1 regression baseline (`2v29.580`, inc. `2061235f4`, `dab1a4450`, `bb82f7d10`) |
| `fix/esp32-non-psram-gpio16-17` | `0010c9012` | Local (unpushed) | **`GPIO-001`** 1-file fix (`targets/esp32/jshardware.c`, `+80 B` flash); verified on WROOM (`ESP32_V1`) + 4 MB PSRAM WROVER |
| `fix/esp32-onewire-timing` | `2cbe5e579` | Local (unpushed) | **`ONEWIRE-001`** 1-file, 0-IRAM, zero-non-ESP32-impact fix (`src/jswrap_onewire.c`, `+336 B` ESP32 / `+256 B` ESP32C3 / `0 B` IRAM); verified on `ESP32_V1`, `ESP32_C3_V1`, and Linux `--test-all` (`403/408`) |
| `esp32_net_queue` | `ead2cf2e2` | Local tracking (`upstream/esp32_net_queue`) | **`WIFI-001`** Gordon's `EV_NETWORK_PENDING` branch (`2v29.600`) |
| `debug/s3-mdns-sysevt-trace` | `f73b627d7` | Local debug branch | **`WIFI-002`** Clean `f73b627d7` (debug trace breadcrumbs discarded) |
| `fix/esp32-usb-idle-sleep` | `3f8b9cc43` | Local (unpushed, checked out) | **`WIFI-002`** Fix A: 1-line `src/jsinteractive.c` (`#if ... && !defined(ESP32)`), `-14` B text on S3, identical Linux `.o`, currently flashed on `ESP32S3` (`68:b6:b3:27:2c:40`) |
| `test/esp32s3-timelock-control`, `test/s3-net-queue-control`, etc. | — | Unrelated WIP | User's separate ESP32-S3 workstreams — **leave untouched** |

*(Note: `master` is currently synced to `f73b627d7`; run `git fetch upstream` and branch from up-to-date `upstream/master` for new defects.)*

## Bench Hardware Inventory

Always run `PYTHONPATH=tools python3 -m espruino_test.cli probe` live rather than assuming `/dev/serial/by-path/` bindings or current jumper states.

| Target Profile | Chip / Board | Identifier | Target Usage Sheet |
|---|---|---|---|
| `esp32_v1` | Classic `ESP32` WROOM (non-PSRAM) on V1 harness | MAC `08:b6:1f:70:14:e8` | [`../targets/esp32-v1.md`](../targets/esp32-v1.md) |
| `esp32_c3_v1` | `ESP32C3` on V1 harness | MAC `dc:da:0c:d1:c1:90` | [`../targets/esp32-c3-v1.md`](../targets/esp32-c3-v1.md) |
| Bare WROVER (no dedicated target JSON) | Classic `ESP32` 4 MB PSRAM WROVER | MAC `94:b9:7e:41:5e:f4` | Verified for `GPIO-001` PSRAM coexistence |
| `Bare classic ESP32` | Classic `ESP32` (`ESP32-D0WD-V3` rev v3.1, non-PSRAM) | MAC `08:b6:1f:70:17:b0` (currently flashed with `master` `f73b627d7` / `2v29.601`, `freeHeap=67372`) | Standalone Wi-Fi REPL test board ([`repl/wifi/`](../../repl/wifi/README.md)) |
| `esp32_s3` | Bare `ESP32S3` (native USB-Serial-JTAG) | MAC `68:b6:b3:27:2c:40` (currently flashed with `fix/esp32-usb-idle-sleep` @ `3f8b9cc43` / `2v29.602`) | [`../targets/esp32-s3.md`](../targets/esp32-s3.md) |

## Active Investigations, Next Steps & Deferred Work

1. **`GPIO-001`** ([folder](../../investigations/gpio/esp32-gpio17-spiclk-leak/README.md)):
   - **State**: Upstream issue [#2810](https://github.com/espruino/Espruino/issues/2810) filed; fix verified on non-PSRAM WROOM and 4 MB PSRAM WROVER (`fix/esp32-non-psram-gpio16-17` @ `0010c9012`).
   - **Next**: Await `@gfwilliams` / maintainer feedback before pushing branch and opening PR.
2. **`ONEWIRE-001`** ([folder](../../investigations/onewire/esp32-timing/README.md)):
   - **State**: Fix verified on `ESP32_V1`, `ESP32_C3_V1` (idle + 20 ms BLE + `Wifi.scan()`), and Linux `--test-all` + identical non-ESP32 `jswrap_onewire.o` (`fix/esp32-onewire-timing` @ `2cbe5e579`); [issue-draft.md](../../investigations/onewire/esp32-timing/issue-draft.md) updated with `## Background` and committed (`086ca84`).
   - **Next**: File upstream issue (and/or push `fix/esp32-onewire-timing` to `origin` for PR) when ready; optional `ESP32S3` clean-build/hardware sanity check on `2cbe5e579`.
3. **`WIFI-001`** ([folder](../../investigations/wifi/esp32-net-queue/README.md)):
   - **State**: A/B evaluated `upstream/esp32_net_queue` (`ead2cf2e2`) vs `7ddcb2388` on `ESP32S3` (`tests/core` + new `tests/radio/wifi/`); confirmed `mac[13]` overflow, `DISCONNECT` use-after-unlock/`arg0`, `hiddenRoot` `this` binding, event/callback ordering inversion, idle `Wifi.disconnect(cb)` hang, plus pre-existing cycle-2 missing `STA_DISCONNECTED` on both commits. Feedback posted on [#2797](https://github.com/espruino/Espruino/issues/2797) (Comment 24, `2026-12-10`); `@gfwilliams` confirmed he will look into sorting items 1–4 next week (Comment 25, `2026-12-11`).
   - **Next**: Re-test once Gordon updates `upstream/esp32_net_queue`; standalone Web IDE / REPL Wi-Fi API reference suite (`repl/wifi/`, 8 scripts) is created and verified on classic `ESP32` `master` (`f73b627d7`); optionally expand `tests/radio/wifi/` (`scan`, `AP`, `getHostByName`, `ping` stress). Pre-existing `ESP32S3` Cycle-2 missing `STA_DISCONNECTED` has been isolated under `WIFI-002`.
4. **`WIFI-002`** ([folder](../../investigations/wifi/esp32s3-mdns-sysevt-freeze/README.md)):
   - **State**: Root cause captured and Fix A verified on `fix/esp32-usb-idle-sleep` (`3f8b9cc43`, branched off `f73b627d7`). In `src/jsinteractive.c:2706`, `#if defined(USB) && !defined(EMSCRIPTEN) && !defined(ESP32)` prevents `jsiIdle()` from skipping `jshSleep()` when `jshIsUSBSERIALConnected()` is `true` (`-DESPR_USE_USB_SERIAL_JTAG -DUSB` on `ESP32S3`/`ESP32C3`), eliminating 100% Core-0 busy-spin starvation of `mdns` (Priority 1), `Tmr Svc` (Priority 1), and `IDLE0` (Priority 0). Verified: `-14` B text (`jsinteractive.c.obj`), `0` diff on non-ESP32 `obj/src/jsinteractive.o`, Linux `--test-all` `404/409` (exact 4 baseline fails), `ESP32S3` (`68:b6:b3:27:2c:40`) 6/6 reconnect cycles (0 ms & 1000 ms) + `wifi.scan()` (`20` APs) `DONE=PASS`, `tests/core` `4/4 PASS`, and `wifi_sta_reconnect_stress` `cycles_completed=4` (`4/5`, failing only on `master`'s unrelated double disconnect cb).
   - **Next**: Decide whether to also test Fix A on `ESP32C3` (`esp32_c3_v1` harness, especially `ping`/BLE/`Storage`), draft/submit upstream issue + PR for `fix/esp32-usb-idle-sleep`, and decide whether to pursue Fix B (`startMDNS()` out of `sys_evt`) or fold into `#2797`.
5. **Deferred — Hold until instructed**:
   - JS execution-speed and parser stack-depth benchmarking for Gordon's interpreter optimizations (`dab1a4450` / `2061235f4` and newer `upstream/master` commits) — explicitly deferred until his active optimization commits settle.

> **Maintenance rule**: Update this file in place at the end of any completed investigation milestone, PR submission, or regression run so new threads always start with accurate state.
