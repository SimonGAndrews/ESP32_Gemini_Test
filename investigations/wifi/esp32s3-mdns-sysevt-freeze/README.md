# Investigation: `ESP32S3` `startMDNS()` Re-Init in `sys_evt` Freezes Second Wi-Fi Connect Cycle

- **ID**: `WIFI-002`
- **Opened**: `2026-12-12`
- **Status**: `Fix A verified on ESP32S3` (Fix B remains clean follow-up alongside `#2797`)
- **Targets affected**: `ESP32S3` confirmed; `ESP32C3` also defines `-DESPR_USE_USB_SERIAL_JTAG -DUSB` (`boards/ESP32C3.py:76`, likely affected when USB-JTAG is connected, not yet hardware-tested for this bug); Classic `ESP32` tested and did not freeze in `STA` or `APSTA`
- **Baseline firmware**: `upstream/master` `7ddcb2388` (`2v29.599`), `f73b627d7` (`2v29.601`), and `upstream/esp32_net_queue` `ead2cf2e2` (`2v29.600`) — all ESP-IDF `5.5.3`, `RELEASE=1`
- **Local Espruino branch**: `fix/esp32-usb-idle-sleep` (`3f8b9cc43`, branched from `master` `f73b627d7`)
- **Upstream links**: Independent of / complementary to [#2797](https://github.com/espruino/Espruino/issues/2797) and [#2779](https://github.com/espruino/Espruino/issues/2779) (Fix A fixes the underlying `ESP32S3`/`ESP32C3` USB-Serial-JTAG `jsiIdle()` busy-spin; `startMDNS()` in `wifi_event_handler()` remains tracked as Fix B)

## Symptom

On `ESP32S3` after a fresh boot (`E.reboot()`):
- **Cycle 1** (`Wifi.connect()` → wait 0 ms or 1000 ms → `Wifi.disconnect()`) completes normally, emitting `associated`, `connected`, `disconnect` callback, and `disconnected` (`reason=8`, `ASSOC_LEAVE`), with `wifi.getStatus().station === "ASSOC_LEAVE"`.
- **Cycle 2** (`Wifi.connect()` → wait 0 ms or 1000 ms → `Wifi.disconnect()`) connects, emits `associated`, `connected`, and the `connect()` callback, and then calls `Wifi.disconnect()`. After that:
  - `esp_wifi_disconnect()` drops the PHY link (`wifi.getStatus().bssid` resets to `"00:00:00:00:00:00"`),
  - `wifi.getStatus().station` stays `"connected"`,
  - neither `WIFI_EVENT_STA_DISCONNECTED` nor the `Wifi.disconnect()` callback ever fires,
  - subsequent `Wifi.scan()` calls never deliver `WIFI_EVENT_SCAN_DONE`.

While stuck, the Espruino REPL, JS timers, and `Wifi.getStatus()` keep responding normally (`espruinoTask` is alive) and the Wi-Fi driver drops the link and accepts `esp_wifi_scan_start()` without error — showing that ESP-IDF's `sys_evt` event-loop task froze right after Cycle 2's `IP_EVENT_STA_GOT_IP`.

## Minimal Web IDE Reproducer

- Script: [`repros/esp32s3_mdns_reconnect_freeze.js`](repros/esp32s3_mdns_reconnect_freeze.js)
- Expected behavior:
  - Both Cycle 1 and Cycle 2 connect, disconnect cleanly (`EVT disconnected 8 ASSOC_LEAVE`, `station !== "connected"`), and the subsequent `wifi.scan()` completes (`DONE=PASS`).
- Observed behavior on `ESP32S3` (`ead2cf2e2` & `7ddcb2388`) after `E.reboot()`:
  - With `CLEAR_HOST_ON_C1 = false` (`host="espressif"`): Cycle 1 succeeds, Cycle 2 hangs in `station: "connected"` with `bssid: "00:00:00:00:00:00"` and `wifi.scan()` never completes (`DONE=FAIL`).
  - With `CLEAR_HOST_ON_C1 = true` (`wifi.setHostname("")` called on Cycle 1 so Cycle 2 skips `startMDNS()` in `sys_evt`): Cycle 1 and Cycle 2 both disconnect cleanly (`ASSOC_LEAVE`) and `wifi.scan()` completes (`SCAN OK count=16`, `DONE=PASS`).

## Root Cause Analysis

In [`libs/network/esp32/jswrap_esp32_network.c`](../../../../Espruino/libs/network/esp32/jswrap_esp32_network.c):

- `startMDNS()` / `stopMDNS()` (lines 102–132) manage a static `mdns_started` flag and perform a full teardown + re-initialization (`if (mdns_started) stopMDNS();` → `mdns_free()` → `mdns_init()` → `mdns_hostname_set()` → `mdns_service_add(...)`).
- `wifi_event_handler()` runs on ESP-IDF's `sys_evt` task (`CONFIG_ESP_SYSTEM_EVENT_TASK_STACK_SIZE=2304`, holding `loop->mutex` in `esp_event_loop_run()`). On `IP_EVENT_STA_GOT_IP` (lines 496–503), after emitting `connected` / queueing the connect callback, it calls:
  ```c
  if (hostname && hostname[0] != 0) {
    startMDNS(hostname);
  }
  ```
- Once `lwip_netif` starts, `esp_netif_get_hostname()` (`esp_netif_lwip.c`) defaults to `CONFIG_LWIP_LOCAL_HOSTNAME` (`"espressif"`).

### Why Cycle 1 Works and Cycle 2 Freezes

1. **Cycle 1 (`mdns_started == false`)**: `IP_EVENT_STA_GOT_IP` calls `startMDNS("espressif")`, which skips `stopMDNS()`, calls `mdns_init()` / `mdns_hostname_set()` / `mdns_service_add()`, and sets `mdns_started = true`.
2. **Cycle 1 Disconnect**: `WIFI_EVENT_STA_DISCONNECTED` never calls `stopMDNS()`, leaving `mdns_started = true`.
3. **Cycle 2 (`mdns_started == true`)**: `IP_EVENT_STA_GOT_IP` again enters `startMDNS("espressif")` from inside `sys_evt`, now executing `stopMDNS()` → `mdns_free()` (`mdns_service.c:439-468`), followed by `mdns_init()`, `mdns_hostname_set()`, and `mdns_service_add()`:
   - `mdns_free()` calls `mdns_priv_netif_unregister_predefined_handlers()` (`mdns_netif.c:338-349`), unregistering event handlers on the **same `sys_evt` event loop currently executing**, spins in `service_task_stop()` (`mdns_service.c:368-387`) waiting for the priority-1 `mdns` task (`CONFIG_MDNS_TASK_PRIORITY=1`) to exit, and tears down queues/PCBs.
   - Re-init then re-registers `sys_evt` handlers and `mdns_hostname_set()` (`mdns_responder.c:641-669`) blocks indefinitely on `xSemaphoreTake(s_server->action_sema, portMAX_DELAY)` waiting on the newly started `mdns` task.
   - Running all of this synchronously inside `sys_evt` (while `esp_event_loop_run()` holds `loop->mutex` on a 2304-byte stack) deadlocks `sys_evt` on `ESP32S3`.
4. **Why soft `reset()` without reboot hit Cycle 1**: `mdns_started` is a C static variable that survives `reset()`, so the very first `IP_EVENT_STA_GOT_IP` after `reset()` already enters `startMDNS()` with `mdns_started == true`.

### Physical Hardware Isolation Matrix (`2026-12-12`)

| Target / Build | Condition | Cycle 1 | Cycle 2 | Post-Cycle `wifi.scan()` | Notes |
|---|---|---|---|---|---|
| `ESP32S3` (`68:b6:b3:27:2c:40`, `ead2cf2e2` & `7ddcb2388`) | Default `host="espressif"` (0 ms and 1000 ms disconnect delay) | Clean disconnect (`ASSOC_LEAVE`) | Stuck `station:"connected"`, `bssid:"00:00:00:00:00:00"`, no disconnect evt/cb | Never completes | Also stalls on Cycle 1 after soft `reset()` when `mdns_started` remained `true` |
| `ESP32S3` (`68:b6:b3:27:2c:40`, `ead2cf2e2`) | `wifi.setHostname("")` on Cycle 1 before disconnect | Clean disconnect (`ASSOC_LEAVE`) | Clean disconnect (`ASSOC_LEAVE`) | Completes (`SCAN OK count=16`) | Cycle 2 sees `host=""` and skips `startMDNS()` in `sys_evt` |
| `ESP32S3` (`68:b6:b3:27:2c:40`, `ead2cf2e2`) | `wifi.setHostname("test1")` x2 + `wifi.setHostname("test2")` in REPL (`espruinoTask`) | — | — | — | All 3 calls return immediately; proves `startMDNS()` only freezes S3 inside `sys_evt` |
| Classic `ESP32` (`08:b6:1f:70:17:b0`, `master` `f73b627d7` / `2v29.601`) | Default `host="espressif"`, both `STA` mode (`repl/wifi/04`) and `APSTA` mode | Clean disconnect (`ASSOC_LEAVE`) | Clean disconnect (`ASSOC_LEAVE`) | Completes (`SCAN OK count=12`) | Rules out `APSTA` mode alone (S3 had NVS-persisted `APSTA`, masked as `"NULL"` at boot) |

### Captured Breadcrumb Trace (`debug/s3-mdns-sysevt-trace` on `f73b627d7`)

Running a volatile-breadcrumb build (`ESP32S3` `68:b6:b3:27:2c:40`, `2v29.601`, `RELEASE=1`) exposed the exact blocking point and FreeRTOS task states on a 4-cycle 0 ms disconnect run:

- **`C1_PRE_DISC` (inside Cycle 1 `connect` cb)**: `_dbgStep=30` (`mdns_hostname_set()`), `_dbgCalls=1`, `_dbgHwm=1236`, `_dbgMdnsState=1` (`eReady`), `_dbgSysEvtState=2` (`eBlocked`). Advanced to `_dbgStep=50` before Cycle 1 finished.
- **`C4_PRE_DISC` (inside Cycle 4 `connect` cb, 0 ms)**: `_dbgStep=11` (`mdns_free()`), `_dbgCalls=4`, `_dbgHwm=964`, `_dbgMdnsState=1` (`eReady`), `_dbgSysEvtState=2` (`eBlocked`).
- **`C4_POST_2.5s` (2.5 s after `wifi.disconnect()`)**: **still stuck at `_dbgStep=11` (`mdns_free()`)**, `station: "connected"`, `bssid: "00:00:00:00:00:00"`, `_dbgEvtCount=21`, **`_dbgMdnsState=1` (`eReady`)**, **`_dbgSysEvtState=2` (`eBlocked`)**.
- **Between `C4_POST_2.5s` and `C4_FROZEN_0` (next JS line after `print()` serial TX output)**: `mdns` was finally scheduled (`_dbgMdnsState` moved to `eBlocked`), `_dbgStep` jumped `11 -> 50`, `_dbgEvtCount` advanced `21 -> 23`, `EVT disconnected 8 ASSOC_LEAVE` fired, and `wifi.scan()` completed with `17` APs.

### Exact Two-Part Root Cause

The breadcrumb combination `_dbgStep=11` (`mdns_free()`) + `_dbgMdnsState=1` (`eReady`) + `_dbgSysEvtState=2` (`eBlocked`) — plus a healthy `sys_evt` stack high-water mark (`_dbgHwm=964` bytes remaining, ruling out stack overflow) — identifies two interacting defects:

1. **Primary systemic bug — `espruinoTask` 100% Core-0 busy-spin while USB-Serial-JTAG is connected** ([`src/jsinteractive.c:2705-2712`](../../../../Espruino/src/jsinteractive.c#L2705-L2712), [`targets/esp32/jshardware.c:276-287,667-673`](../../../../Espruino/targets/esp32/jshardware.c#L276-L287), [`targets/esp32/main.c:118-124,168`](../../../../Espruino/targets/esp32/main.c#L118-L124), [`boards/ESP32S3.py:76`](../../../../Espruino/boards/ESP32S3.py#L76), [`boards/ESP32C3.py:76`](../../../../Espruino/boards/ESP32C3.py#L76)):
   - `ESP32S3` and `ESP32C3` compile with `-DESPR_USE_USB_SERIAL_JTAG -DUSB`, so `jshIsUSBSERIALConnected()` returns `true` whenever a USB host is connected.
   - `jsiIdle()` skips `jshSleep(minTimeUntilNext)` whenever `#if defined(USB) && !defined(EMSCRIPTEN)` and `jshIsUSBSERIALConnected()` is `true` (a bare-metal USB-polling guard from STM32/nRF targets).
   - On ESP32 FreeRTOS, `jshSleep()` is just `ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(ms))` (woken immediately by `jshHadEvent()`). Skipping it makes `espruinoTask` (**pinned to Core 0, Priority 5**) spin continuously in `jsiLoop()` at 100% Core-0 CPU whenever idle, **completely starving all Core-0 tasks below Priority 5** — including **`mdns` (Core 0, Priority 1)** (`CONFIG_MDNS_TASK_PRIORITY=1`, `CONFIG_MDNS_TASK_AFFINITY_CPU0=y`), `Tmr Svc` (Priority 1), and `IDLE0` (Priority 0, which reclaims `vTaskDelete()`'d task TCBs/stacks).
   - This explains every symptom: why Classic `ESP32` (UART0, no `-DUSB`, so `jshSleep()` runs) never stalled; why `wifi.setHostname()` from `espruinoTask` succeeded (`espruinoTask` itself runs `vTaskDelay(10ms)` inside `service_task_stop()`, yielding Core 0); why `wifi.setHostname("")` bypassed the Cycle-2 stall; and why `C4` unblocked right after `print("C4_POST_2.5s: ...")` briefly yielded `espruinoTask`.

2. **Amplifying priority-inversion bug — `startMDNS()` called synchronously inside `sys_evt` (Priority 20)**:
   - Even when `espruinoTask` is briefly idle, `sys_evt` (Core 0, Priority 20) calls `mdns_free()` → `service_task_stop()` (`while (s_service_task_handle) vTaskDelay(10ms)`) and `mdns_hostname_set()` (`xSemaphoreTake(s_server->action_sema, portMAX_DELAY)`), blocking Priority-20 `sys_evt` on Priority-1 `mdns` — a Priority-20 → Priority-1 inversion preempted by Priority-5 `espruinoTask` whenever USB-Serial-JTAG is connected (and still vulnerable during heavy JS execution even after fixing `jsiIdle()`).

### Secondary Code Observations

- `espressif/mdns` already registers its own `handle_system_event_for_preset()` handler on `WIFI_EVENT` and `IP_EVENT` (`mdns_netif.c:227-317`) to disable/re-enable PCBs across disconnects and reconnects, so tearing down and recreating mDNS on every `IP_EVENT_STA_GOT_IP` is unnecessary.
- In `startMDNS()` (`jswrap_esp32_network.c:112-132`), if `mdns_hostname_set()` or `mdns_service_add()` fails after `mdns_init()`, `startMDNS()` returns early without calling `mdns_free()`, leaving mDNS partially initialized with `mdns_started = false`.

## Proposed Minimal Fix

Two clean, separable fixes:

1. **Fix A (core FreeRTOS idle yield on ESP32 USB-Serial-JTAG)**: Allow `jshSleep()` to run on `ESP32` even when USB-Serial-JTAG is connected (e.g., `#if defined(USB) && !defined(EMSCRIPTEN) && !defined(ESP32)` in `src/jsinteractive.c:2706`), verifying byte-for-byte identical non-ESP32 `jsinteractive.o` machine code and unchanged USB console responsiveness.
2. **Fix B (`startMDNS()` lifecycle & `sys_evt` isolation)**: Move `startMDNS()` out of `wifi_event_handler()` (`sys_evt`) into `espruinoTask` (e.g., inside `jsnet_exec_pending()` on `NETP_STA_GOT_IP`, aligning with `#2797`), avoid calling `mdns_free()` + `mdns_init()` on reconnect when already started with the same hostname (only call `mdns_hostname_set()` when hostname changes, or `stopMDNS()` when cleared to `""`), and clean up via `mdns_free()` if init/hostname/service setup fails.

## Qualification & Evidence

- **Fix A commit**: `fix/esp32-usb-idle-sleep` @ `3f8b9cc43` (`src/jsinteractive.c`: `#if defined(USB) && !defined(EMSCRIPTEN) && !defined(ESP32)`)
- **Object & binary size impact**:
  - `BOARD=ESP32S3 RELEASE=1`: clean `espruino.bin` = `0x174a80` bytes (`1,526,400` B; `0x7f580` B / `25%` free; `espruino.elf` `text=1320313`, `data=228752`, `bss=2891221`).
  - `ESP32S3` `jsinteractive.c.obj`: `text` `25330 -> 25316` (`-14` B), `data` `7` (`0` B delta), `bss` `60` (`0` B delta).
  - Non-ESP32 `BOARD=LINUX RELEASE=1` `obj/src/jsinteractive.o`: `size` (`40836 / 8 / 154 / 40998`) and `objdump -d` **byte-for-byte identical** (`0` diff vs `master` `f73b627d7`).
- **6-cycle `WIFI-002` reproducer (`CLEAR_HOST_ON_C1 = false`, `host="espressif"`) on `ESP32S3` (`68:b6:b3:27:2c:40`, `2v29.602`, `3f8b9cc43`)**:
  - Cycles 1–3 (`0` ms pre-disconnect delay) + Cycles 4–6 (`1000` ms pre-disconnect delay): **6/6** disconnected cleanly (`EVT disconnected 8 ASSOC_LEAVE`, `ASSOC_LEAVE APSTA`), followed by `wifi.scan()` -> `SCAN OK count=20`, `DONE=PASS`.
- **Full `tests/core` + `tests/radio/wifi` suite on `ESP32S3` (`3f8b9cc43`)**:
  - Report: [`results/raw/2026-12-12-s3-fix-usb-idle-sleep.md`](../../../results/raw/2026-12-12-s3-fix-usb-idle-sleep.md) (`freeHeap=97296`, `jsvars=3943/4095`).
  - `tests/core`: **4/4 PASS** (`core_memory_and_strings`, `core_storage_lifecycle`, `core_system_sanity`, `core_timers_and_intervals`), confirming USB-Serial-JTAG console, timers, and storage run normally with `jshSleep()`.
  - `wifi_sta_reconnect_stress`: **4/4 reconnect cycles completed cleanly** (`cycles_completed=4`, `all_macs_valid`, `all_connect_cbs_once`, `disconnect_args_zero` all PASS; `11.61s` vs prior `cycle_2_disconnect timeout`), failing only on `master`'s unrelated double disconnect callback (`all_disconnect_cbs_once got=8 expected=4`).
  - `wifi_ping_loopback_sanity` (`4/4`) and `wifi_sta_wrong_password` (`10/10`) PASS.
- Related A/B evaluation (`7ddcb2388` vs `ead2cf2e2`):
  - [`results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md`](../../../results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md)
  - [`investigations/wifi/esp32-net-queue/README.md`](../esp32-net-queue/README.md) (`WIFI-001`)
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` blocked locally by missing `tree-sitter` / `tree-sitter-c`
  - [x] Clean-build `BOARD=ESP32S3 RELEASE=1` binary (`1,526,400` B), `jsinteractive.c.obj` (`-14` B text, `0` B data/bss), and `freeHeap` (`97296`) recorded
  - [x] Non-ESP32 object-code identity (`size` + `objdump -d` on `BOARD=LINUX RELEASE=1` `obj/src/jsinteractive.o`) verified (`0` diff)
  - [x] Linux `bin/espruino --test-all` verified (`404/409` passing; same 4 baseline failures: `test_new_nested2_FAIL.js`, `test_262_FAIL.js`, `test_number_tostring_exponent.js`, `test_number_constructor_FAIL.js`)
- Post-fix verification across targets:
  - [ ] `ESP32` (not re-built — Classic `ESP32` does not define `USB` / `ESPR_USE_USB_SERIAL_JTAG`)
  - [ ] `ESP32C3` (not yet connected/tested)
  - [x] `ESP32S3` (`68:b6:b3:27:2c:40` clean build + flashed `3f8b9cc43` + 6-cycle `WIFI-002` reproducer + `tests/core` + `tests/radio/wifi`)
