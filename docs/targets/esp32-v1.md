# Classic ESP32 V1 Harness Usage Sheet (`esp32_v1`)

Operational reference for running `espruino_test` on the classic ESP32 DevKitC V4 / Olimex ESP32-DevKit-LiPo V1 wirewrap test harness.

- **Espruino board ID**: `ESP32` (`boards/ESP32.py`, ESP-IDF 5)
- **Console path**: Board Micro-USB -> USB-UART bridge -> UART0 (`D1` TX / `D3` RX)
- **Machine-readable profile**: [`bench/targets/esp32_v1.json`](../../bench/targets/esp32_v1.json)

## Attached Components & Fixed Wiring

| Block | Capability | Harness Nodes -> ESP32 Pins | Onboard Components / Electrical Notes |
|---:|---|---|---|
| 1 | `gpio` | `GPIO_LOOP_A`: `D32 -> D33`, `GPIO_LOOP_B`: `D25 -> D26` | 470R series protection via `SEL_D33` / `SEL_D26` |
| 2 | `analog`, `dac` | `PWM_OUT`: `D27` -> `ANALOG_FB` -> `ADC_IN`: `D34`; DAC loop `D25 <-> D26` | 10k + 100nF RC filter on `ANALOG_FB`; `D34` is ADC1 (Wi-Fi safe); `D25`/`D26` are DAC1/DAC2 |
| 3 | `i2c` | `I2C1`: `SDA=D21`, `SCL=D22`, `I2C_FB=D39`, `I2C_INT=D35` | Socketed **MCP23008** at `0x20` (`A0/A1/A2=GND`), `GP0` -> 470R -> `D39`, `GP1` -> 470R -> `GP2`, `INT` -> `SEL_D35` |
| 4 | `spi` | `SPI1`: `SCK=D18`, `MISO=D19`, `MOSI=D23`, `CS_ADC=D16`, `CS_FLASH=D17` | Socketed **MCP3008** (`CH0` wired to `ANALOG_FB`); optional W25xxx flash on `D17` |
| 5 | `onewire` | `ONEWIRE_DQ=D13` | Two powered **DS18B20** sensors + 2.0k/2.2k pull-up to 3.3V (`J_ONEWIRE1` external bus header) |
| 6 | `onewire_ds2413` | `ONEWIRE_DQ=D13`, `PIOA_FB=D33`, `PIOB_FB=D26` | Optional removable **DS2413** in `J_DS2413` (parasite-powered, 4.7k pull-ups on PIOA/PIOB) |
| 7 | `uart_crosslink` | `Serial2`: `TX=D4`, `RX=D35`; `Serial3`: `TX=D14`, `RX=D36` | Crosslinked via 470R (`D4->D36` via `JP_UART_LOOP2`, `D14->D35` via `SEL_D35`) |
| 8 | `grove_i2c` | Shares `I2C1` (`D21`/`D22`) | 3.3V Grove connector `J_Grove_I2C1` (check combined pull-ups when attached) |

## Pin & Electrical Caveats

- `D0` (BOOT), `D1`/`D3` (UART0 console), `D6–D11` (module SPI flash) are reserved.
- `D2`, `D5`, `D12`, `D15` are strapping pins with no fixed harness loads.
- `D34–D39` are **input-only with no internal pull-up/pull-down resistors**.
- `D35` is shared between `I2C_INT` and `UART1_RX` via `SEL_D35` (mutually exclusive).

## Silkscreen Quick Reference (Physical Board Labels)

| Header Label | Position 1 | Position 2 |
|---|---|---|
| `SEL_D33` | `LOOP_A` (`1–2`, default) | `DS2413_PIOA` (`2–3`) |
| `SEL_D26` | `LOOP_B` (`1–2`, default) | `DS2413_PIOB` (`2–3`) |
| `SEL_D35` | `I2C_INT` (default) | `UART1` |
| `Enable_Uart_Loop2` (`JP_UART_LOOP2`) | **open** (default) | **closed** (UART crosslink) |
| `JP_External_5V1` | **open** (USB powered) | **closed** (external 5V only) |

## Silkscreen Jumper Checklists by Mode

Always leave **`JP_External_5V1` = open** unless deliberately supplying external 5V via `J_External_PWR1` (do not fight USB 5V).

### 1. `baseline` (`ESP32_BASELINE_HARDWARE` — default)
Enables **Blocks 1–5 simultaneously** (`gpio`, `analog`, `dac`, `i2c`, `spi`, `onewire`, plus optional `spi_flash` / `grove_i2c`):

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D33` | **pins 1–2** | `D32 -> D33` GPIO loop A |
| `SEL_D26` | **pins 1–2** | `D25 -> D26` GPIO loop B / DAC feedback |
| `SEL_D35` | **`I2C_INT`** | MCP23008 `INT -> D35` |
| `JP_UART_LOOP2` | **open** | Disconnects `D4 -> D36` UART crosslink |
| `JP_External_5V1` | **open** | Powered via board Micro-USB |

### 2. `uart_crosslink` (`ESP32_SERIAL_UART1_UART2_CROSSLINK`)
Enables **Block 7** (`Serial2` <-> `Serial3` full-duplex crosslink while `Serial1`/UART0 remains REPL):

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `SEL_D35` | **`UART`** | `D14` (`Serial3` TX) -> `D35` (`Serial2` RX) |
| `JP_UART_LOOP2` | **closed** | `D4` (`Serial2` TX) -> `D36` (`Serial3` RX) |
| `SEL_D33` | **pins 1–2** | Normal GPIO loop A |
| `SEL_D26` | **pins 1–2** | Normal GPIO loop B |
| `JP_External_5V1` | **open** | Powered via board Micro-USB |

*(Return `JP_UART_LOOP2` to **open** and `SEL_D35` to **`I2C_INT`** after UART tests.)*

### 3. `onewire_ds2413` (Block 6 extension)
Enables removable **DS2413** PIO feedback into `D33` / `D26`:

| Silkscreen Label | Required Shunt Position | Function |
|---|---|---|
| `J_DS2413` | **DS2413 breakout fitted** | Parasite-powered on `D13` OneWire bus |
| `SEL_D33` | **pins 2–3** | `DS2413_PIOA -> D33` |
| `SEL_D26` | **pins 2–3** | `DS2413_PIOB -> D26` |
| `SEL_D35` | **`I2C_INT`** | Default safe state |
| `JP_UART_LOOP2` | **open** | Default safe state |
| `JP_External_5V1` | **open** | Powered via board Micro-USB |
