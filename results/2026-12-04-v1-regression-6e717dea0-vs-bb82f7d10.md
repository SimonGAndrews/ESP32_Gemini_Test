# V1 Hardware Regression Comparison: `6e717dea0` vs `bb82f7d10`

**Date**: `2026-12-04`  
**Baseline**: `upstream/master` at `6e717dea0` (`2v29.574`) — pre-Dec-3 optimization baseline  
**Candidate**: `upstream/master` at `bb82f7d10` (`2v29.580`) — includes `2061235f4` (expression parser flattening), `dab1a4450` (ESP32 IRAM hot functions / `-Os` / 80 MHz flash+PSRAM / C3 FreeRTOS-in-flash), and `bb82f7d10`  
**Build Environment**: Clean `RELEASE=1` builds on ESP-IDF `5.5.3`  
**Hardware Targets**:
- [`esp32_v1`](../docs/targets/esp32-v1.md) (`ESP32`, non-PSRAM WROOM-32, `/dev/serial/by-path/pci-0000:00:14.0-usb-0:2.2:1.0-port0`)
- [`esp32_c3_v1`](../docs/targets/esp32-c3-v1.md) (`ESP32C3`, `/dev/serial/by-path/pci-0000:00:14.0-usb-0:2.3:1.0-port0`)

---

## 1. Build & Resource Delta

| Target | Metric | `6e717dea0` (`2v29.574`) | `bb82f7d10` (`2v29.580`) | Delta |
|---|---|---:|---:|---:|
| `ESP32` | `espruino.bin` size | `1,567,504 B` (`0x17eb10`, 23% free) | `1,537,888 B` (`0x177760`, 25% free) | **`-29,616 B`** |
| `ESP32` | Initial `freeHeap` | `67,124 B` | `67,236–67,244 B` | **`+112` to `+120 B`** |
| `ESP32` | Initial `jsvars` | `2681/2824` | `2690/2833` | **`+9` JSVars** |
| `ESP32C3` | `espruino.bin` size | `1,696,368 B` (`0x19e270`, 17% free) | `1,677,312 B` (`0x199800`, 18% free) | **`-19,056 B`** |
| `ESP32C3` | Initial `freeHeap` | `74,480–74,616 B` | `69,864–69,876 B` | **`-4,616` to `-4,740 B`** |
| `ESP32C3` | Initial `jsvars` | `3943/4095` | `3943/4095` | `0` |

> [!NOTE]
> Classic ESP32 keeps separate IRAM and DRAM pools, so placing hot JS functions in IRAM cost `0 B` DRAM (`+112` to `+120 B` net heap and `+9` JSVars, with `-29.6 KB` flash from `-Os`). ESP32-C3 shares a single unified SRAM pool, so moving IRAM hot functions into RAM reduced `freeHeap` by `-4,616` to `-4,740 B` while still leaving ~`70 KB` free and saving `-19.1 KB` flash.

---

## 2. Classic `ESP32_V1` Full Matrix (`baseline` + `uart_crosslink`)

**Applicable tests**: 22 (`single_loop_lifecycle` is expected `SKIP` on `ESP32_V1`).  
**Outcome on `bb82f7d10`**: **19 PASS, 2 pre-existing FAIL (`ONEWIRE-001`), 1 NEW REGRESSION (`analog_read_levels`)**.

| Suite / Block | Test | `6e717dea0` | `bb82f7d10` | Delta / Notes |
|---|---|---:|---:|---|
| Core | `core_system_sanity` | `PASS` | `PASS` | Unchanged |
| Core | `core_timers_and_intervals` | `PASS` | `PASS` | Unchanged |
| Core | `core_storage_lifecycle` | `PASS` | `PASS` | Unchanged |
| Core | `core_memory_and_strings` | `PASS` | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_readwrite_basic` | `PASS` | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_watch_edges` | `PASS` | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_pulse` | `PASS` | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_shiftout` | `PASS` | `PASS` | Unchanged |
| Block 2 Analog | `analog_dac_feedback` | `PASS` | `PASS` | Unchanged |
| Block 2 Analog | `analog_pwm_feedback` | `PASS` | `PASS` | Span narrowed `0.5042 -> 0.4284` (side effect of `GPIO17` clock leakage below) |
| Block 2 Analog | `analog_read_levels` | `PASS` | **`FAIL`** | **REGRESSION**: `low=0.0000`, `high=0.9998` -> `low=0.1784` (`0.1565`/`0.1545`/`0.1222` on re-runs), `high=0.8604..0.9223` |
| Block 3 & 8 I2C | `i2c_mcp23008_registers` | `PASS` | `PASS` | Unchanged |
| Block 3 & 8 I2C | `i2c_mcp23008_interrupt` | `PASS` | `PASS` | Unchanged |
| Block 3 & 8 I2C | `i2c_grove_mcp23008_secondary` | `PASS` | `PASS` | Unchanged |
| Block 4 SPI | `spi_mcp3008_basic` | `PASS` | `PASS` | Unchanged (configures `D17`, reads `0.0000`/`0.9998`) |
| Block 4 SPI | `spi_flash_basic` | `PASS` | `PASS` | Unchanged |
| Block 5 OneWire | `onewire_ds18b20_basic` | `PASS` | `PASS` | Unchanged (`3` devices) |
| Block 5 OneWire | `onewire_ds18b20_soak` | `FAIL` | `FAIL` | Pre-existing [`ONEWIRE-001`](../investigations/onewire/esp32-timing/README.md): search exact `13/20 -> 17/20`, `min_count=0`, read CRC `19/20` on both |
| Block 5 & 6 OneWire | `onewire_mixed_ds18b20_ds2413` | `FAIL` | `FAIL` | Pre-existing [`ONEWIRE-001`](../investigations/onewire/esp32-timing/README.md): search stability `5/6` on both |
| Block 7 UART | `uart_crosslink_basic` | `PASS` | `PASS` | Unchanged |
| Block 7 UART | `uart_listener_and_reconfig` | `PASS` | `PASS` | Unchanged |
| Block 7 UART | `uart_rx_burst_and_soak` | `PASS` | `PASS` | Unchanged |

### New Finding on Classic `ESP32`: `GPIO17` 80 MHz `SPICLK_out` Leakage

- **Trigger**: Commit `dab1a4450` added `CONFIG_ESPTOOLPY_FLASHFREQ_80M=y` and `CONFIG_SPIRAM_SPEED_80M=y` in `targets/esp32/IDF5/sdkconfig.defaults.esp32` alongside `CONFIG_SPIRAM=y`.
- **Verified Hardware Register State on `bb82f7d10`** (non-PSRAM ESP32-WROOM-32, after `soft_reset()`):
  - `IO_MUX_GPIO17_REG` (`0x3FF4907C`) = `0x2b00`
  - `GPIO_FUNC17_OUT_SEL_CFG_REG` (`0x3FF44574`) = `0x0` (`SPICLK_out` routed onto `GPIO17` at 80 MHz)
  - `GPIO_ENABLE_REG` bit 17 (`(peek32(0x3FF44020) >> 17) & 1`) = `1`
  - `jshPinDefaultPullup()` in `targets/esp32/jshardware.c` intentionally skips `GPIO16–17` (PSRAM clock/CS pins).
- **Hardware Impact**:
  - `D17` (`SPI_CS_FLASH` on V1) actively radiates an 80 MHz clock after boot/reset, corrupting `ANALOG_FB`/`D34` (`analogRead(D34)` floor `0.1222–0.2798` instead of `0.0000`, ceiling `0.7756–0.9223` instead of `0.9998`, narrowing `analog_pwm_feedback` span `0.5042 -> 0.4284`).
  - Calling `pinMode(D17, "input")` or `digitalRead(D17)` flips `GPIO_FUNC17_OUT_SEL` from `0x0` to `0x400` and clears `GPIO_ENABLE[17]` to `0`, immediately restoring `analogRead(D34)` to `0.0000` / `0.9998` (matching `spi_mcp3008_basic`, which configures `D17` as an output CS pin and measured `0.0000` / `0.9998`).

---

## 3. `ESP32_C3_V1` Full Matrix (`gpio`, `uart_loop`, `bus_spi_i2c`, `onewire`)

**Applicable tests**: 17 (`dac_feedback`, `grove_mcp23008_secondary`, `spi_flash_basic`, and 3× `uart_crosslink` tests are expected `SKIP` on `ESP32_C3_V1`).  
**Outcome on `bb82f7d10`**: **16 PASS, 1 NEW REGRESSION / [`ONEWIRE-001`](../investigations/onewire/esp32-timing/README.md) EXPOSURE (`onewire_ds18b20_soak`)**.

| Suite / Block | Test | `6e717dea0` (or prior baseline) | `bb82f7d10` | Delta / Notes |
|---|---|---:|---:|---|
| Core | `core_system_sanity` | `PASS` *(2v29.504 `953f89309`)* | `PASS` | Unchanged |
| Core | `core_timers_and_intervals` | `PASS` *(2v29.504 `953f89309`)* | `PASS` | Unchanged |
| Core | `core_storage_lifecycle` | `PASS` *(2v29.504 `953f89309`)* | `PASS` | Unchanged |
| Core | `core_memory_and_strings` | `PASS` *(2v29.504 `953f89309`)* | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_readwrite_basic` | `PASS` *(`953f89309`)* | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_watch_edges` | `PASS` *(`953f89309`)* | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_pulse` | `PASS` *(`953f89309`)* | `PASS` | Unchanged |
| Block 1 GPIO | `gpio_shiftout` | `PASS` *(`953f89309`)* | `PASS` | Unchanged |
| Block 2 Analog | `analog_read_levels` | `PASS` | `PASS` | Unchanged |
| Block 2 Analog | `analog_pwm_feedback` | `PASS` | `PASS` | Unchanged |
| Block 3 I2C | `i2c_mcp23008_registers` | `PASS` | `PASS` | Unchanged |
| Block 3 I2C | `i2c_mcp23008_interrupt` | `PASS` | `PASS` | Unchanged |
| Block 4 SPI | `spi_mcp3008_basic` | `PASS` | `PASS` | Unchanged |
| Block 5 OneWire | `onewire_ds18b20_basic` | `PASS` | `PASS` | Unchanged (`2` devices) |
| Block 5 OneWire | `onewire_ds18b20_soak` | `PASS` (`20/20` search, `20/20` CRC) | **`FAIL`** | **REGRESSION / [`ONEWIRE-001`](../investigations/onewire/esp32-timing/README.md) EXPOSURE**: 2/2 runs failed (`19/20` search + `17/20` CRC; re-run `18/20` search + `18/20` CRC; `min_count=0`) |
| Block 5 & 6 OneWire | `onewire_mixed_ds18b20_ds2413` | `PASS` (`1S`) | `PASS` (`1S`) | DS2413 check skipped on C3 |
| Block 7 UART | `uart_single_loop_lifecycle` | `PASS` | `PASS` | Unchanged |

### Likely Cause of `ESP32C3` OneWire Soak Regression

- `ONEWIRE-001` leaves `jshInterruptOff()` / `jshInterruptOn()` stubbed out in `targets/esp32/jshardware.c`.
- Commit `dab1a4450` added `CONFIG_FREERTOS_PLACE_FUNCTIONS_INTO_FLASH=y`, `CONFIG_RINGBUF_PLACE_FUNCTIONS_INTO_FLASH=y`, and switched ESP32-C3 optimization flags from `-Og` to `-Os`, meaning FreeRTOS tick/ISR handlers execute slower out of flash cache and can preempt unguarded 60 µs OneWire bit windows long enough to drop searches and corrupt reads.

---

## 4. Raw Provenance Artifacts (`results/raw/`, gitignored)

- `ESP32` (`6e717dea0`): `2026-12-04-esp32-v1-6e717dea0-{full-baseline,onewire-full,uart}.json`
- `ESP32` (`bb82f7d10`): `2026-12-04-esp32-v1-bb82f7d10-{core-uart,full-baseline}.json`
- `ESP32C3` (`6e717dea0`): `2026-12-04-esp32c3-v1-6e717dea0-{analog,i2c-spi,onewire-full,uart}.json`
- `ESP32C3` (`953f89309` core/gpio reference): `2026-12-04-esp32c3-{core-paced,core-storage}.json`, `2026-12-04-esp32c3-v1-gpio.json`
- `ESP32C3` (`bb82f7d10`): `2026-12-04-esp32c3-v1-bb82f7d10-{core-uart,gpio,analog-i2c-spi,onewire-full}.json`
