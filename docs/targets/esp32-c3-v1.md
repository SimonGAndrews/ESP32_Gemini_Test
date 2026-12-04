# ESP32-C3 V1 Harness Usage Sheet (`esp32_c3_v1`)

Operational reference for running `espruino_test` on the ESP32-C3-DevKitC-02 V1 wirewrap test harness.

- **Espruino board ID**: `ESP32C3` (`boards/ESP32C3.py`, ESP-IDF 5)
- **Console paths (`ESPR_USE_USB_SERIAL_JTAG` nuance)**:
  - Upstream `boards/ESP32C3.py` currently enables `DEFINES+=-DESPR_USE_USB_SERIAL_JTAG -DUSB` by default, which binds Espruino's interactive REPL to the **harness native USB-Serial-JTAG** connector (`D18`/`D19`, `/dev/ttyACM*`) while ESP-IDF boot logs still appear on UART0 (`D20`/`D21`, CP2102N `/dev/ttyUSB*`).
  - If an image is built **without** `-DESPR_USE_USB_SERIAL_JTAG`, the REPL runs over the **board Micro-USB** (CP2102N -> UART0 `D20`/`D21`, `/dev/ttyUSB*`).
  - Symptom of mismatch: UART0 prints the IDF boot log and Espruino banner/`>` on TX, but ignores REPL input on RX because the REPL is listening on USB-Serial-JTAG (or vice versa).
- **Machine-readable profile**: [`bench/targets/esp32_c3_v1.json`](../../bench/targets/esp32_c3_v1.json)

## Attached Components & Selector Allocation

Because the ESP32-C3 has fewer spare GPIOs, most peripheral blocks share pins through dual-row selector headers (`Row A` = C3 GPIO, `Row B` = function net). **Fit at most one vertical shunt per selector.**

| Block | Capability | Harness Nodes -> C3 Pins | Onboard Components / Notes |
|---:|---|---|---|
| 1 | `gpio` | `GPIO_LOOP_A`: `D1 -> D2`, `GPIO_LOOP_B`: `D3 -> D4` | 470R series protection (`R5`, `R7`) via `SEL_D1`–`SEL_D4` |
| 2 | `analog` | `PWM_OUT=D8` -> `ANALOG_FB` -> `ADC_IN=D0` | 10k (`R3`) + 0.1uF RC filter; `SEL_D08` safety jumper default open |
| 3 | `i2c` | `I2C1`: `SDA=D1`, `SCL=D4`, `I2C_FB=D2`, `I2C_INT=D10` | Socketed **MCP23008** at `0x20`, `GP0` -> 470R -> `D2`, `GP1` -> 470R -> `GP2` |
| 4 | `spi` | `SPI1`: `MISO=D3`, `MOSI=D5`, `SCK=D6`, `CS_ADC=D7`, `CS_FLASH=D10` | Socketed **MCP3008** (`CH0` wired to `ANALOG_FB`); `D5/D6/D7` fixed-wired |
| 5 | `onewire` | `ONEWIRE_DQ=D0` | Two powered **DS18B20** sensors + 4.7k pull-up; `SEL_D0` isolates from `ANALOG_FB` |
| 7 | `uart_loop` | `Serial2`: `TX=D3`, `RX=D4` (loop B) | Safe non-destructive loopback over native USB console (`J10` open) |
| 8 | `grove_i2c` | Shares `I2C1` (`D1`/`D4`) | External Grove I2C connector (supplies bus pull-ups in this revision) |

*(Block 6 DS2413 is not fitted on the C3 V1 harness.)*

## Safety & Boot Caveats

- **Power shunts**: Keep **`JP1`** (harness USB VBUS) and **`JP12`** (external 5V) **open** unless intentionally powering via those inputs — **never fit `JP1` and `JP12` together**.
- **Strapping pins**: `D8` (PWM_OUT / RGB LED) and `D2` are strapping pins; leave **`SEL_D08` open** for default boot and close only when running analog/PWM or SPI-ADC tests.
- **`J10` (`SEL_UART0_UART1`) warning**: On DevKitC-02, the onboard CP2102N drives `D20` (`U0RXD`) through `R21`. **Do NOT fit `J10` column 1** unless `R21`/CP2102N TX is physically isolated. Use `uart_loop` (`SEL_D3=a2-b2`, `SEL_D4=a2-b2`, `J10=open`) for safe UART testing.

## Silkscreen Quick Reference (Physical Board Labels)

| Header Label | `a1–b1` | `a2–b2` | `a3–b3` |
|---|---|---|---|
| `D0` (`SEL_D0`) | `ONEWIRE_DQ` | `ADC_IN` | — |
| `D1` (`SEL_D1`) | `I2C_SDA` | `LOOP_A_OUT` | — |
| `D2` (`SEL_D2`) | `I2C_FB` | `LOOP_A_IN` | — |
| `D3` (`SEL_D3`) | `SPI_MISO` | `LOOP_B_OUT` | `UART_TX` (`D3U1TX`) |
| `D4` (`SEL_D4`) | `I2C_SCL` | `LOOP_B_IN` | `UART_RX` (`D4U1RX`) |
| `D10` (`SEL_D10`) | `I2C_INT` | `SPI_FLASH_CS` | — |
| `D8` (`SEL_D08`) | closed = `PWM_OUT -> ANALOG_FB` (open for default boot) | — | — |
| `SEL_UART0_UART1` (`J10`) | Leave **open** (`D20U0RX` / `D21U0TX` / `D3U1TX` / `D4U1RX`) | — | — |

## Silkscreen Jumper Checklists by Mode

### 1. `gpio` (`C3_BASELINE_GPIO` — default safe jumper state)
Enables **Block 1** (`gpio`) and also supports **`uart_loop`** (`Serial2` on `D3->D4` when using native USB console):

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D1` | **`a2–b2`** | `D1` -> loop A out |
| `SEL_D2` | **`a2–b2`** | `D2` -> loop A in |
| `SEL_D3` | **`a2–b2`** | `D3` -> loop B out |
| `SEL_D4` | **`a2–b2`** | `D4` -> loop B in |
| `SEL_D0` | **open** | Isolated |
| `SEL_D10` | **open** | Isolated |
| `SEL_D08` | **open** | Safe boot default |
| `J10` | **open** | No UART0/UART1 shunts |
| `JP1`, `JP12` | **open** | Unless deliberately powering via harness/ext 5V |

### 2. `analog` (`C3_ANALOG_PWM`)
Enables **Block 2** (`analog` / PWM feedback):

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D0` | **`a2–b2`** | `D0` (`ADC_IN`) -> `ANALOG_FB` |
| `SEL_D08` | **closed** *(after safe boot)* | `D8` (`PWM_OUT`) -> 10k -> `ANALOG_FB` |
| `J10` | **open** | Keep UART0 untouched |
| `SEL_D1`–`SEL_D4`, `SEL_D10` | default (`a2–b2` or open) | No conflict with `D0`/`D8` |

### 3. `bus_spi_i2c` (`C3_BUS_SPI_I2C` — combined I2C + SPI + optional Analog)
Enables **Blocks 3 & 4** (`i2c`, `spi`) — and **Block 2** (`analog`) simultaneously when `SEL_D0=a2–b2` and `SEL_D08=closed`:

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D1` | **`a1–b1`** | `D1` -> `I2C_A_SDA` |
| `SEL_D2` | **`a1–b1`** | `D2` -> `I2C_A_FB` (MCP23008 GP0 feedback) |
| `SEL_D3` | **`a1–b1`** | `D3` -> `SPI_MISO` |
| `SEL_D4` | **`a1–b1`** | `D4` -> `I2C_A_SCL` |
| `SEL_D10` | **`a1–b1`** | `D10` -> `I2C_INT` |
| `SEL_D0` | **`a2–b2`** | `D0` (`ADC_IN`) -> `ANALOG_FB` (for ADC + MCP3008 CH0 comparison) |
| `SEL_D08` | **closed** *(after safe boot)* | `D8` (`PWM_OUT`) -> `ANALOG_FB` (drives MCP3008 CH0) |
| `J10` | **open** | No UART shunts |

### 4. `spi_flash` (`C3_SPI_FLASH_EXTENDED`)
Same as `bus_spi_i2c`, moving **only `SEL_D10`**:

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D10` | **`a2–b2`** | `D10` -> `SPI_CS_FLASH` (replaces `I2C_INT`) |

### 5. `onewire` (`C3_ONEWIRE`)
Enables **Block 5** (`onewire` DS18B20 on `D0`, isolated from `ANALOG_FB`):

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D0` | **`a1–b1`** | `D0` -> `ONEWIRE_DQ` (isolates `ANALOG_FB`) |
| `SEL_D08` | **open** | PWM path not needed |
| `J10` | **open** | No UART shunts |

*(Compatible with `SEL_D1`/`SEL_D2`/`SEL_D4`/`SEL_D10` left in `a1–b1` I2C positions if desired.)*
