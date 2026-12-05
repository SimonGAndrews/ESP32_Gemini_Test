# Investigation: ESP32 / ESP32-C3 OneWire Search Drops & Addressed Read CRC Instability

- **ID**: `ONEWIRE-001`
- **Opened**: `2026-12-04`
- **Status**: `Fix verified locally` *(branch `fix/esp32-onewire-timing` in `../Espruino`, commit `0f0d1026f`)*
- **Targets affected**: Classic `ESP32` and `ESP32C3` (IDF5)
- **Baseline firmware**: `upstream/master` `6e717dea0` (`2v29.574`) & `bb82f7d10` (`2v29.580`), ESP-IDF `5.5.3`, `RELEASE=1`
- **Local Espruino branch**: `fix/esp32-onewire-timing` (`0f0d1026f`, branched from `bb82f7d10`) in `../Espruino`
- **Upstream links**: Issue draft ready at [`issue-draft.md`](issue-draft.md) *(prior PR6 held before submission)*

## Symptom

On unmodified `ESP32` (`6e717dea0` and `bb82f7d10`) and `ESP32C3` (`bb82f7d10`, after `dab1a4450`), single-pass OneWire reads often appear to pass, yet repeated `OneWire.search()` calls and addressed DS18B20 / DS2413 reads exhibit intermittent failures:

- **Discovery drops**: `OneWire.search()` intermittently drops to `0` or `1` device on a populated bus (`3` devices on `ESP32_V1` `D13`; `2` DS18B20s on `ESP32_C3_V1` `D0`).
- **Addressed read corruption**: DS18B20 9-byte scratchpad reads either return all-`0xff` (`ffffffffffffffffff`), drop to `0xff` mid-read (`5f010040ffffffffff`), or show single-bit `0 -> 1` flips (`0x01 -> 0x41`, `0x00 -> 0x20`, `0xca -> 0xda`); DS2413 status bytes corrupt (e.g. `"f3"` vs `"0f"`).

## Minimal Web IDE Reproducer

- Script: [`repros/esp32_onewire_search_and_crc.js`](repros/esp32_onewire_search_and_crc.js)
- Expected behavior: 20/20 identical `ow.search()` ROM sets and 0 scratchpad CRC-8 failures across repeated DS18B20 reads.
- **Baseline evidence (`6e717dea0`, `2v29.574`)**:
  - `ESP32_V1` (`D13`, 2× DS18B20 + DS2413): `ds18b20_soak` **13/20** exact searches (`min_count=0`), **19/20** CRCs valid; `mixed_ds18b20_ds2413` **5/6** stable searches, DS2413 `release_again="f3"` vs `"0f"`.
  - `ESP32_C3_V1` (`D0`, 2× DS18B20): **20/20** exact searches, **20/20** CRCs valid.
- **Baseline evidence (`bb82f7d10`, `2v29.580`, post-`dab1a4450`)**:
  - `ESP32_V1`: `ds18b20_soak` **17/20** exact searches (`min_count=0`), **19/20** CRCs valid; `mixed_ds18b20_ds2413` **5/6** stable searches. 30-scan/60-read diagnostic: **25/30** searches, **55/60** CRCs (3× all-`ff`, 1× `...40ffffffffff`, 1× `0->1` flip).
  - `ESP32_C3_V1`: `ds18b20_soak` regressed to **`FAIL` on 2/2 consecutive runs** (`19/20` search + `17/20` CRC; `18/20` search + `18/20` CRC, `min_count=0`). 30-scan/60-read diagnostic: **25/30** searches, **57/60** CRCs (2× all-`ff`, 1× `0xca -> 0xda` `0->1` flip).

## Root Cause Analysis

Three interlocking issues cause the failures on ESP32 targets:

1. **No interrupt/preemption guard (`jshInterruptOff()` / `jshInterruptOn()` are empty stubs in [`targets/esp32/jshardware.c`](../../../Espruino/targets/esp32/jshardware.c#L262-L268))**:
   - Calling global `portENTER_CRITICAL` inside `jshInterruptOff()` is unsafe/undesirable because `jsvar.c` calls `jshInterruptOff()` on every lock/unlock and `jsdevices.c` calls it from ISRs.
   - Because `src/jswrap_onewire.c` relied on `jshInterruptOff()` (and left it commented out in `OneWireReset()`), FreeRTOS tick, UART, Wi-Fi, and BLE ISRs could preempt 3–13 µs bit windows — causing `0xff` reads, `0`-device searches, and the `ESP32C3` regression when `dab1a4450` moved FreeRTOS/ringbuf functions to flash (`CONFIG_FREERTOS_PLACE_FUNCTIONS_INTO_FLASH=y`).
2. **Flash-resident GPIO calls & DROM `pinInfo[]` lookups inside the `13 µs` DS18B20 read window (`t_RDV` max = `15 µs`)**:
   - `OneWireRead()` waited `3 µs + 10 µs = 13 µs` before sampling, leaving only `2 µs` margin before DS18B20 releases a `0` bit at `15 µs`.
   - `OneWireReset()`, `OneWireRead()`, `OneWireWrite()`, `jshPinSetValue()`, `gpio_set_level()`, `gpio_get_level()`, `jshDelayMicroseconds()`, and `pinInfo[]` reads all suffered SPI flash/DROM latency, pushing samples past `15 µs` (`0 -> 1` bit flips) — which also explains why prior PR6's `portENTER_CRITICAL` alone fixed `search()` yet still failed 13/19 scratchpad CRCs.
3. **Redundant `jshPinSetState(pin, JSHPINSTATE_GPIO_OUT_OPENDRAIN_PULLUP)`**:
   - Called before every reset, bit read, and bit write (`gpio_set_direction()` re-enables push-pull output before open-drain).

## Minimal Fix Implemented (`fix/esp32-onewire-timing`, `0f0d1026f`)

1. **`src/jswrap_onewire.c` (`#ifdef ESP32` only; single-file fix, 0 B added IRAM, zero change to non-ESP32 targets)**:
   - Left `OneWireReset`, `ONEWIREREAD_FN`, `ONEWIREWRITE_FN`, and `targets/esp32/jshardware.c` in flash (`0` new `IRAM_ATTR` / `HOT_FUNCTION` functions).
   - Added a local `portMUX_TYPE` lock (`ONEWIRE_LOCK()`/`ONEWIRE_UNLOCK()`) around the `OneWireReset()` presence sample (outside the 500 µs low pulse) and each bit slot in `ONEWIREREAD_FN`/`ONEWIREWRITE_FN`.
   - Resolved GPIO register addresses once per call via Espruino's portable `jshGetPinAddress()` HAL (`OW_PIN_INIT`/`OW_LOW`/`OW_HIGH`/`OW_READ`) and used silicon ROM `ets_delay_us()` (`OW_DELAY_US`) inside the `#ifdef ESP32` path to eliminate DROM `pinInfo[]` lookups and flash HAL calls inside the critical section.
   - Added `onewire_ensure_od()` to skip redundant `jshPinSetState()` reconfiguration when already open-drain pull-up.
   - Adjusted ESP32 `ONEWIREREAD_FN` pre-sample wait from `10 µs` to `8 µs` (`55 µs` recovery, keeping `66 µs` total slot and `4 µs` margin before `15 µs` `t_RDV` max).

## Qualification & Evidence

- Issue draft: [`issue-draft.md`](issue-draft.md)
- Clean-build footprint (`RELEASE=1`, ESP-IDF `5.5.3` vs. `bb82f7d10`):
  - `ESP32`: `1,537,888 B` (`0x177760`) -> `1,538,224 B` (`0x1778b0`) = **`+336 B`** flash (25% free); initial `freeHeap = 67,208 B`, **`0 B` IRAM added**.
  - `ESP32C3`: `1,677,312 B` (`0x199800`) -> `1,677,568 B` (`0x199900`) = **`+256 B`** flash (18% free); initial `freeHeap = 69,892 B` (**`0 B` IRAM/heap lost**, vs `-492 B` in the earlier `16f9069eb` IRAM prototype; `jsvars` unchanged at `3943/4095`).
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` clean on modified files *(blocked locally: `tree-sitter` Python package not installed)*
  - [x] Clean-build flash/RAM size delta recorded (`ESP32` `+336 B`, `ESP32C3` `+256 B`, `0 B` IRAM cost)
  - [x] Linux `bin/espruino --test-all` parity checked (`0f0d1026f` vs. `bb82f7d10`): both **`403 of 408 tests passed`** with identical 4 failing tests (`test_new_nested2_FAIL.js`, `test_262_FAIL.js`, `test_number_tostring_exponent.js`, `test_number_constructor_FAIL.js`)
- Post-fix hardware verification (`0f0d1026f`, `2v29.581`):
  - [x] `ESP32_V1` (`D13`, 3-device bus):
    - `tests/peripherals/onewire`: **3/3 PASS** (`21P/0F/0S`, `26.60s`; `results/raw/2026-12-05-esp32-v1-fix-onewire-0iram.json`) — both `ds18b20_soak` and `mixed_ds18b20_ds2413` fixed (`0` failures on idle soak; earlier `d41ea472b` IRAM run also passed `10/10` `gpio`/`pwm`/`i2c`/`spi`).
    - Concurrent 20 ms BLE advertising + active `Wifi.scan()` (8–9 APs): Run 1 **29/30** searches, **60/60** CRCs; Run 2 **30/30** searches, **59/60** CRCs (`1×` single-bit `0->1` flip `0xe1->0xe3` at byte 5).
  - [x] `ESP32_C3_V1` (`D0`, 2× DS18B20):
    - `tests/peripherals/onewire`: **3/3 PASS** (`11P/0F/1S`, `27.58s`; `results/raw/2026-12-05-esp32c3-v1-fix-onewire-0iram.json`) — `ds18b20_soak` fixed (`0` failures).
    - Concurrent 20 ms BLE advertising + active `Wifi.scan()` (12–13 APs): Run 1 **30/30** searches + **60/60** CRCs; Run 2 **30/30** searches + **60/60** CRCs.
    - *(Earlier `16f9069eb` IRAM prototype also passed `tests/core` **4/4 PASS** in `18.07s`; A/B testing showed putting `OneWire*` and HAL GPIO helpers into IRAM cost `-492 B` heap on `ESP32C3` without improving hardware results over this `0-IRAM` build.)*
  - [ ] `ESP32S3` (clean build + hardware not yet run on `0f0d1026f`)
