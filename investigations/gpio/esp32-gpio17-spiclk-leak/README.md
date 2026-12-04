# Investigation: Non-PSRAM Classic ESP32 `GPIO17` (`D17`) 80 MHz `SPICLK_out` Leakage After `dab1a4450`

- **ID**: `GPIO-001`
- **Opened**: `2026-12-04`
- **Status**: `Reproduced` *(root-cause fix evaluation deferred)*
- **Targets affected**: Classic `ESP32` (non-PSRAM modules such as ESP32-WROOM-32; `ESP32C3` unaffected)
- **Baseline firmware**: `upstream/master` `bb82f7d10` (Espruino `2v29.580`, ESP-IDF `5.5.3`, `RELEASE=1`; regression vs. `6e717dea0` / `2v29.574`)
- **Local Espruino branch**: `validation/v1-master-bb82f7d10` in `../Espruino`
- **Upstream links**: None yet (introduced between `6e717dea0` and `bb82f7d10` via `dab1a4450`)

## Symptom

On unmodified classic non-PSRAM `ESP32` (`bb82f7d10`), `D17` (`GPIO17`) actively outputs an 80 MHz clock (`SPICLK_out`) immediately after boot and `reset()`.

On the [`esp32_v1`](../../../docs/targets/esp32-v1.md) harness (where `D17` is `SPI_CS_FLASH`), that unconfigured 80 MHz signal couples into the adjacent `ANALOG_FB` / `D34` ADC node and causes:
- `analog_read_levels` regression from **`PASS`** on `6e717dea0` (`low=0.0000`, `high=0.9998`, `span=0.9998`) to **`FAIL`** on `bb82f7d10` (`low=0.1784`, re-runs `0.1545–0.1565`, `0.1222` after hard reboot; `high=0.8604..0.9223`).
- `analog_pwm_feedback` span narrowing from `0.5042` (`6e717dea0`) to `0.4284` (`bb82f7d10`).
- Once `D17` is touched via `pinMode(D17, "input")` or `digitalRead(D17)`, `GPIO_FUNC17_OUT_SEL` changes from `0x0` to `0x400`, `GPIO_ENABLE[17]` drops to `0`, and `analogRead(D34)` immediately snaps back to `0.0000` / `0.9998` (matching `spi_mcp3008_basic`, which configures `D17` as SPI CS).

## Minimal Web IDE Reproducer

- Script: [`repros/esp32_gpio17_spiclk_leak.js`](repros/esp32_gpio17_spiclk_leak.js)
- Expected behavior: On a non-PSRAM ESP32 after boot/`reset()`, `GPIO17` is not actively driving an 80 MHz peripheral clock (`GPIO_ENABLE[17] == 0` or not outputting `SPICLK_out` onto external board pins).
- Observed behavior on unmodified `bb82f7d10` (classic `ESP32` V1, non-PSRAM WROOM-32):
  - Before touching `D17`: `{"iomux":"0x2b00","func17":"0x0","sig":0,"en17":1}` (`LEAK DETECTED: GPIO17 is driving SPICLK_out (80MHz)`).
  - After `pinMode(D17, "input")`: `{"iomux":"0x2b00","func17":"0x400","sig":0,"en17":0}`.

## Root Cause Analysis

- Commit `dab1a4450` in `../Espruino` added `CONFIG_ESPTOOLPY_FLASHFREQ_80M=y` and `CONFIG_SPIRAM_SPEED_80M=y` to [`../Espruino/targets/esp32/IDF5/sdkconfig.defaults.esp32`](../../../Espruino/targets/esp32/IDF5/sdkconfig.defaults.esp32) alongside `CONFIG_SPIRAM=y` + `CONFIG_SPIRAM_IGNORE_NOTFOUND=y`.
- On a non-PSRAM ESP32 module (e.g., ESP32-WROOM-32), ESP-IDF still leaves the `GPIO17` GPIO matrix output signal at `0` (`SPICLK_out`) and `GPIO_ENABLE[17] = 1` at 80 MHz after boot.
- In [`../Espruino/targets/esp32/jshardware.c`](../../../Espruino/targets/esp32/jshardware.c), `jshPinDefaultPullup()` explicitly skips `GPIO16–17` (`// 16-17 are used for PSRAM (future use)`), so neither `jshInit()` nor `jshReset()` clears or disables `GPIO17` when PSRAM is absent.

## Candidate Direction (For Later Investigation)

1. Confirm `GPIO17` register state (`0x3FF4907C`, `0x3FF44574`, `0x3FF44020`) on baseline `6e717dea0` for direct A/B comparison.
2. Check whether `jshPinDefaultPullup()` (when `!esp_psram_is_initialized()` or runtime PSRAM is absent) or ESP-IDF PSRAM sdkconfig settings should release `GPIO16–17` cleanly on non-PSRAM classic ESP32 boards without affecting WROVER PSRAM modules.

## Qualification & Evidence

- Baseline vs. candidate regression report: [`results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`](../../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md)
- Reproducer verified live on `ESP32` (`2v29.580`, `bb82f7d10`, `/dev/serial/by-path/pci-0000:00:14.0-usb-0:2.2:1.0-port0`).
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` clean on modified files
  - [ ] Clean-build flash/RAM size delta recorded (before vs. after)
  - [ ] Linux `bin/espruino --test-all` diff checked *(if shared core code modified)*
- Post-fix verification across targets:
  - [ ] `ESP32` (non-PSRAM + PSRAM check if available)
  - [ ] `ESP32C3` (clean build + hardware)
  - [ ] `ESP32S3` (clean build + hardware)
