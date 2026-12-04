# Investigation: ESP32 OneWire Search & Addressed Read Timing Instability

- **ID**: `ONEWIRE-001`
- **Opened**: `2026-12-04`
- **Status**: `Reproduced` *(root-cause deep dive and fix evaluation deferred)*
- **Targets affected**: `ESP32` (reproduced on `6e717dea0` and `bb82f7d10`); `ESP32C3` (passed 20/20 on `6e717dea0`, regressed to FAIL on 2/2 runs on `bb82f7d10`)
- **Baseline firmware**: `upstream/master` `6e717dea0` (`2v29.574`) & `bb82f7d10` (`2v29.580`), ESP-IDF `5.5.3`, `RELEASE=1`
- **Local Espruino branches**: `validation/v1-baseline-6e717dea0` and `validation/v1-master-bb82f7d10` in `../Espruino`
- **Upstream links**: None yet (prior draft PR6 was held before submission)

## Symptom

On unmodified classic `ESP32` (`6e717dea0`), single-pass OneWire operations often appear to pass, but repeated `OneWire.search()` calls and addressed DS18B20 / DS2413 reads exhibit intermittent bit/timing corruption:

- **Discovery drops**: `OneWire.search()` intermittently misses devices or returns `0` devices on a populated 3-device bus (2× DS18B20 + 1× DS2413 on `D13` with 2.0k/2.2k pull-up).
- **Addressed read corruption**: DS18B20 9-byte scratchpad reads fail Dallas/Maxim CRC-8, and DS2413 PIO write status bytes corrupt (e.g. `0xf3` instead of `0x0f`).

## Minimal Web IDE Reproducer

- Script: [`repros/esp32_onewire_search_and_crc.js`](repros/esp32_onewire_search_and_crc.js)
- Expected behavior: 20/20 identical `ow.search()` ROM sets and 0 scratchpad CRC-8 failures across repeated DS18B20 reads.
- Observed behavior on unmodified `6e717dea0` (`ESP32` V1 baseline, `D13`, 2× DS18B20 + 1× DS2413):
  - `tests/peripherals/onewire/ds18b20_soak.js`: **13/20** exact search matches (`min_count=0`), **19/20** scratchpad CRCs valid (`1` CRC failure, `9/10` cycles valid).
  - `tests/peripherals/onewire/mixed_ds18b20_ds2413.js`: **5/6** stable searches, DS2413 `release_again` status `got="f3"` expected `"0f"`.
  - Same `6e717dea0` commit on `ESP32C3` V1 (`D0`, 2× DS18B20): **20/20** exact searches and **20/20** scratchpad CRCs valid.
- Observed behavior on unmodified `bb82f7d10` (`2v29.580`, post-`dab1a4450` IRAM/`-Os` changes):
  - Classic `ESP32` V1 (`D13`, 2× DS18B20 + 1× DS2413): `ds18b20_soak` **17/20** exact searches (`min_count=0`), **19/20** read CRCs valid (`1` fail); `mixed_ds18b20_ds2413` **5/6** stable searches.
  - `ESP32C3` V1 (`D0`, 2× DS18B20): `ds18b20_soak` regressed from `PASS` (`6e717dea0`) to **`FAIL` on 2/2 consecutive runs**: run 1 **19/20** exact searches (`min_count=0`) and **17/20** read CRCs valid (`3` fail, `7/10` cycles valid); run 2 **18/20** exact searches (`min_count=0`) and **18/20** read CRCs valid (`2` fail, `8/10` cycles valid).

## Initial Source Observations (For Later Investigation)

- In [`../Espruino/src/jswrap_onewire.c`](../../../Espruino/src/jswrap_onewire.c), `OneWireRead()` and `OneWireWrite()` wrap microsecond bit slots with `jshInterruptOff()` / `jshInterruptOn()`, which are stubbed no-ops on ESP32 (and commented out in `OneWireReset()`).
- Each call to `OneWireReset()`, `OneWireRead()`, and `OneWireWrite()` also calls `jshPinSetState(pin, JSHPINSTATE_GPIO_OUT_OPENDRAIN_PULLUP)` before every reset/read/write call.
- Historical notes (`ESP32_SGATest/docs/investigations/IDF5_port_testing/2026-08-31-pr6-onewire-timing.md`) showed that adding a local `portENTER_CRITICAL` guard improved `OneWire.search()` on classic ESP32 from 50/100 to 100/100, yet addressed DS18B20 scratchpad reads still saw CRC failures on the 3-device bus — so the full root cause remains to be isolated.
- On `ESP32C3`, commit `dab1a4450` added `CONFIG_FREERTOS_PLACE_FUNCTIONS_INTO_FLASH=y`, `CONFIG_RINGBUF_PLACE_FUNCTIONS_INTO_FLASH=y`, and switched optimization from `-Og` to `-Os`; slower FreeRTOS tick/ISR execution out of flash cache likely preempts the unguarded 60 µs OneWire bit slots (`jshInterruptOff()` stub), explaining the `6e717dea0 -> bb82f7d10` soak regression on C3.

## Planned Next Steps (When Resumed)

1. ~~Compare failure rates on `upstream/master` (`bb82f7d10` — post IRAM hot-functions change) vs. `6e717dea0`.~~ *(Done — see `results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`.)*
2. Isolate whether `jshPinSetState()` per-byte reconfiguration, missing critical sections around reset/slots, or dual-core/cache/ISR latency causes the addressed scratchpad CRC errors.
3. Evaluate minimal, low-flash candidate fix across `ESP32` and `ESP32C3`.

## Qualification & Evidence

- Baseline failure evidence: `results/raw/2026-12-04-esp32-v1-6e717dea0-onewire-full.md` (classic `ESP32`), `results/raw/2026-12-04-esp32c3-v1-6e717dea0-onewire-full.md` (`ESP32C3`), and [`results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`](../../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md) (`bb82f7d10` comparison across both boards)
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` clean on modified files
  - [ ] Clean-build flash/RAM size delta recorded (before vs. after)
  - [ ] Linux `bin/espruino --test-all` diff checked *(if shared core code modified)*
- Post-fix verification across targets:
  - [ ] `ESP32` (clean build + hardware)
  - [ ] `ESP32C3` (clean build + hardware)
  - [ ] `ESP32S3` (clean build + hardware)
