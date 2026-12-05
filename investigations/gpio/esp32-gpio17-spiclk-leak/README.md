# Investigation: Non-PSRAM Classic ESP32 `GPIO17` (`D17`) 80 MHz `SPICLK_out` Leakage After `dab1a4450`

- **ID**: `GPIO-001`
- **Opened**: `2026-12-04`
- **Status**: `Issue open` *(fix verified locally on WROOM + WROVER)*
- **Targets affected**: Classic `ESP32` (non-PSRAM modules such as ESP32-WROOM-32; `ESP32C3` and `ESP32S3` unaffected)
- **Baseline firmware**: `upstream/master` `bb82f7d10` (Espruino `2v29.580`, ESP-IDF `5.5.3`, `RELEASE=1`; regression vs. `6e717dea0` / `2v29.574`)
- **Local Espruino branch**: `fix/esp32-non-psram-gpio16-17` (branched from `bb82f7d10`) in `../Espruino`
- **Upstream links**: Issue [#2810](https://github.com/espruino/Espruino/issues/2810) (draft at [`issue-draft.md`](issue-draft.md))

## Symptom

On unmodified classic non-PSRAM `ESP32` (`bb82f7d10`), **both `GPIO16` (`D16`) and `GPIO17` (`D17`)** are left actively driven by SPI0/1 immediately after cold boot (`D16` = `SPICS1_OUT_IDX`, `D17` = `80 MHz SPICLK_OUT_IDX`), and remain active across Espruino `reset()` until JavaScript explicitly touches those pins.

On the [`esp32_v1`](../../../docs/targets/esp32-v1.md) harness (where `D17` is `SPI_CS_FLASH`), that unconfigured 80 MHz max-drive clock signal couples into the adjacent `ANALOG_FB` / `D34` ADC node and causes:
- `analog_read_levels` regression from **`PASS`** on `6e717dea0` (`low=0.0000`, `high=0.9998`, `span=0.9998`) to **`FAIL`** on `bb82f7d10` (`low=0.1784`, re-runs `0.1545–0.1565`, `0.1222` after hard reboot; `high=0.8604..0.9223`).
- `analog_pwm_feedback` span narrowing from `0.5042` (`6e717dea0`) to `0.4284` (`bb82f7d10`).
- Once JS touches `D17` via `pinMode(D17, "input")` or `digitalRead(D17)` (or `spi_mcp3008_basic` configures `D17` as SPI CS), `GPIO_FUNC17_OUT_SEL` changes from `0x0` to `0x400`, `GPIO_ENABLE[17]` drops to `0`, and `analogRead(D34)` immediately snaps back to `0.0000` / `0.9998` — staying cleared across soft `reset()` until the next hardware reboot re-runs PSRAM init.

## Minimal Web IDE Reproducer

- Script: [`repros/esp32_gpio17_spiclk_leak.js`](repros/esp32_gpio17_spiclk_leak.js)
- Expected behavior: On a non-PSRAM ESP32 after boot/`reset()`, `GPIO17` is not actively driving an 80 MHz peripheral clock (`GPIO_ENABLE[17] == 0` or not outputting `SPICLK_out` onto external board pins).
- Observed behavior on unmodified `bb82f7d10` (classic `ESP32` V1, non-PSRAM WROOM-32):
  - On cold boot before touching `D16`/`D17`:
    - `GPIO16`: `GPIO_FUNC16_OUT_SEL_CFG_REG` (`0x3FF44570`) = `0x6` (`SPICS1_OUT_IDX`), `GPIO_ENABLE[16]` = `1`
    - `GPIO17`: `IO_MUX_GPIO17_REG` (`0x3FF4907C`) = `0x2b00`, `GPIO_FUNC17_OUT_SEL_CFG_REG` (`0x3FF44574`) = `0x0` (`SPICLK_OUT_IDX` @ 80 MHz), `GPIO_ENABLE[17]` = `1` (`LEAK DETECTED: GPIO17 is driving SPICLK_out (80MHz)`).
  - After `pinMode(D17, "input")`: `{"iomux":"0x2b00","func17":"0x400","sig":0,"en17":0}`.
  - After subsequent `reset()` in the same session: stays `{"func17":"0x400","en17":0}`; cold boot / hardware reset restores `func17="0x0"`, `en17=1`.

## Root Cause Analysis

1. **Universal PSRAM config in Espruino**: [`../Espruino/targets/esp32/IDF5/sdkconfig.defaults.esp32`](../../../Espruino/targets/esp32/IDF5/sdkconfig.defaults.esp32) enables `CONFIG_SPIRAM=y`, `CONFIG_SPIRAM_BOOT_INIT=y`, and `CONFIG_SPIRAM_IGNORE_NOTFOUND=y` so a single firmware binary boots on both PSRAM (WROVER) and non-PSRAM (WROOM) boards. Commit `dab1a4450` also added `CONFIG_ESPTOOLPY_FLASHFREQ_80M=y` and `CONFIG_SPIRAM_SPEED_80M=y`.
2. **ESP-IDF 5.5.3 routes and enables `GPIO16`/`GPIO17` *before* checking if PSRAM exists** (`esp-idf/components/esp_psram/esp32/esp_psram_impl_quad.c` + `system_layer/esp_psram.c`):
   - Before calling `psram_read_id()` at line 982, `esp_psram_impl_enable()` routes `SPICS1_OUT_IDX` (signal 6) to `GPIO16` (line 793) and routes the PSRAM clock onto `GPIO17`: in `PSRAM_CACHE_F80M_S80M` (`dab1a4450`/`bb82f7d10`), direct `SPICLK_OUT_IDX` at 80 MHz (line 952) with `FUN_DRV = 3` (max drive, line 772), whereas `PSRAM_CACHE_F40M_S40M` (`6e717dea0`) used delayed `SIG_IN_FUNC225_IDX` at 40 MHz (line 968) with `FUN_DRV = 2` (line 783).
   - Line 978 calls `psram_gpio_config()`, enabling the outputs and reserving both pins via `esp_gpio_reserve()` (lines 834–841).
   - When no PSRAM chip responds (`!PSRAM_IS_VALID(s_psram_id)` at line 989), `esp_psram_impl_enable()` immediately returns `ESP_ERR_NOT_SUPPORTED` (line 991) **without disconnecting `GPIO16` or `GPIO17`**.
   - In `esp_psram.c` (`s_psram_chip_init()`, lines 206–213), `CONFIG_SPIRAM_IGNORE_NOTFOUND=y` logs `"PSRAM enabled but initialization failed. Bailing out."` and continues booting without releasing those pins.
3. **Espruino skips `GPIO16–17` unconditionally**: In [`../Espruino/targets/esp32/jshardware.c`](../../../Espruino/targets/esp32/jshardware.c) (`jshPinDefaultPullup()`, lines 158–174), `GPIO16–17` are skipped (`// 16-17 are used for PSRAM (future use)`), so neither `jshInit()` nor `jshReset()` clears `GPIO16`/`GPIO17` when PSRAM failed to initialize.

## Proposed Minimal Fix

Release `GPIO16–17` in `jshPinDefaultPullup()` in [`../Espruino/targets/esp32/jshardware.c`](../../../Espruino/targets/esp32/jshardware.c) only when no external SPIRAM is available (`heap_caps_get_total_size(MALLOC_CAP_SPIRAM) == 0` from `<esp_heap_caps.h>`, which is already in IDF5 `PRIV_REQUIRES` and used by `targets/esp32/jswrap_esp32.c`):

```c
#if defined(CONFIG_IDF_TARGET_ESP32) && (!defined(CONFIG_SPIRAM) || defined(CONFIG_SPIRAM_USE_MALLOC) || defined(CONFIG_SPIRAM_USE_CAPS_ALLOC))
  if (!heap_caps_get_total_size(MALLOC_CAP_SPIRAM)) {
    jshPinSetStateRange(16,17,JSHPINSTATE_GPIO_IN_PULLUP);
  }
#endif
```

- Preserves Gordon's single-binary PSRAM + non-PSRAM strategy without any `CMakeLists`/Makefile dependency changes.
- On WROVER PSRAM boards (`heap_caps_get_total_size(MALLOC_CAP_SPIRAM) > 0`), `GPIO16–17` are left completely untouched.
- On non-PSRAM WROOM boards, `GPIO16` (`RX2`) and `GPIO17` (`TX2`) are cleanly returned to `GPIO_IN_PULLUP` on boot and `reset()`.

## Qualification & Evidence

- Issue draft: [`issue-draft.md`](issue-draft.md)
- Baseline vs. candidate regression report: [`results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md`](../../../results/2026-12-04-v1-regression-6e717dea0-vs-bb82f7d10.md)
- Reproducer verified live on `ESP32` (`2v29.580`, `bb82f7d10`, `/dev/serial/by-path/pci-0000:00:14.0-usb-0:2.2:1.0-port0`).
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` clean on modified files *(blocked locally: `tree-sitter` Python package not installed)*
  - [x] Clean-build flash/RAM size delta recorded (`BOARD=ESP32 RELEASE=1`, ESP-IDF 5.5.3): `1,537,888 B` (`0x177760`) -> `1,537,968 B` (`0x1777b0`) = **`+80 bytes`** (25% free)
  - [ ] Linux `bin/espruino --test-all` diff checked *(N/A: ESP32 HAL only, no shared core files modified)*
- Post-fix verification across targets (same single `ESP32` binary):
  - [x] `ESP32` non-PSRAM (`esp32_v1` WROOM): cold boot `func16=0x406 en16=0`, `func17=0x400 en17=0` (no leak); `analog_read_levels` fixed (`PASS`, `low=0.0000`, `high=0.9998`, `span=0.9998`); all 17 baseline tests `PASS` (`0` regressions; `results/raw/2026-12-04-esp32-v1-fix-gpio16-17-full-baseline.json`)
  - [x] `ESP32` PSRAM (`ESP32-WROVER`, 4 MB PSRAM, `MAC 94:b9:7e:41:5e:f4`): `psramSize=4,192,060`, `jsvars=16046/16383`, `GPIO16`/`GPIO17` preserved (`f16=0x6 en16=1`, `f17=0x0 en17=1`) across boot and `reset()`, 128 KB PSRAM `Uint8Array` R/W verified at `0x3F8028AC`, `4/4` core tests `PASS` (`results/raw/2026-12-04-esp32-wrover-fix-gpio16-17-core.json`)
  - [x] `ESP32C3` & `ESP32S3`: N/A (`GPIO-001` only affects classic `ESP32`; code guarded by `CONFIG_IDF_TARGET_ESP32`)

## References

- **ESP-IDF 5.5.3 Documentation & Kconfig** (`../Espruino/esp-idf-5/esp-idf/`):
  - [`components/esp_psram/esp32/Kconfig.spiram`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/esp32/Kconfig.spiram#L279-L301): classic ESP32-D0WD default PSRAM pins (`CONFIG_D0WD_PSRAM_CLK_IO = 17`, `CONFIG_D0WD_PSRAM_CS_IO = 16`).
  - [`docs/en/api-guides/external-ram.rst`](../../../Espruino/esp-idf-5/esp-idf/docs/en/api-guides/external-ram.rst#L223-L231) & [`components/esp_psram/Kconfig.spiram.common`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/Kconfig.spiram.common#L48-L58): `CONFIG_SPIRAM_IGNORE_NOTFOUND` single-binary fallback behavior *(prose docs do not warn that `GPIO16`/`GPIO17` remain configured on init failure)*.
  - [`components/esp_psram/include/esp_psram.h`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/include/esp_psram.h#L36): official runtime detection API `bool esp_psram_is_initialized(void);`.
- **ESP-IDF 5.5.3 Implementation** (`../Espruino/esp-idf-5/esp-idf/`):
  - [`components/soc/esp32/include/soc/gpio_sig_map.h`](../../../Espruino/esp-idf-5/esp-idf/components/soc/esp32/include/soc/gpio_sig_map.h#L18-L30): `SPICLK_OUT_IDX = 0`, `SPICS1_OUT_IDX = 6` (matching live registers `0x3FF44574 = 0x0`, `0x3FF44570 = 0x6`).
  - [`components/esp_psram/esp32/esp_psram_impl_quad.c`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/esp32/esp_psram_impl_quad.c#L763-L794): `PSRAM_CACHE_F80M_S80M` sets `GPIO17` to `FUN_DRV = 3` (max 40 mA, L772) vs. `FUN_DRV = 2` in `F40M_S40M` (L783), and connects `SPICS1_OUT_IDX` to `GPIO16` (L793).
  - [`components/esp_psram/esp32/esp_psram_impl_quad.c`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/esp32/esp_psram_impl_quad.c#L950-L993): connects `SPICLK_OUT_IDX` to `GPIO17` (L952), calls `psram_gpio_config()` / `esp_gpio_reserve()` (L978, L834–L841) *before* probing `psram_read_id()` (L982), and returns `ESP_ERR_NOT_SUPPORTED` (L991) without disconnecting `GPIO16`/`GPIO17`.
  - [`components/esp_psram/system_layer/esp_psram.c`](../../../Espruino/esp-idf-5/esp-idf/components/esp_psram/system_layer/esp_psram.c#L200-L214): `s_psram_chip_init()` bails out on failure under `CONFIG_SPIRAM_IGNORE_NOTFOUND` without releasing `GPIO16`/`GPIO17`.
- **Espruino Source** (`../Espruino/`):
  - [`targets/esp32/IDF5/sdkconfig.defaults.esp32`](../../../Espruino/targets/esp32/IDF5/sdkconfig.defaults.esp32#L17-L40): `CONFIG_SPIRAM=y`, `CONFIG_SPIRAM_IGNORE_NOTFOUND=y`, plus `CONFIG_ESPTOOLPY_FLASHFREQ_80M=y` and `CONFIG_SPIRAM_SPEED_80M=y` added in `dab1a4450`.
  - [`targets/esp32/jshardware.c`](../../../Espruino/targets/esp32/jshardware.c#L158-L174): `jshPinDefaultPullup()` unconditionally skips `GPIO16–17`.
