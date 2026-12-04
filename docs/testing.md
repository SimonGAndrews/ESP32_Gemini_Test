# Testing Architecture & Protocol

## Two-Tier JavaScript Model

### 1. Minimal Issue Reproducers (`investigations/<area>/<topic>/repros/`)
- Plain, self-contained Espruino JavaScript with zero framework boilerplate.
- Directly copy-pasteable into the Espruino Web IDE and concise enough for upstream GitHub issues (`@gfwilliams`).
- Executable both manually and via the automated runner in plain-script mode (to capture serial transcripts and board provenance).

### 2. Automated Test Libraries (`tests/`)
- Organized by capability:
  - `tests/core/` — runs on any bare board with no external wiring (timers, memory, `Storage`, `reset`, JS runtime).
  - `tests/peripherals/` — exercises V1 harness hardware blocks (`gpio`, `analog`, `i2c`, `spi`, `onewire`, `uart`).
  - `tests/radio/` — single-board and two-board peer tests (`wifi`, `ble`, `coexistence`).
- Shared boilerplate (assertions, timer tracking, safe cleanup, structured output) lives in `tests/lib/`, and target pin maps live in `bench/targets/`.
- The runner composes prelude + target pin map + test script at upload time, and provides an `export` subcommand to emit a single pasteable standalone `.js` file when needed.

## V1 Harness Concepts: Blocks, Modes, and Tests

This repo consumes the V1 test harness boards without owning their hardware development:

- **Block**: logical hardware capability provided by a harness (e.g. `gpio`, `analog`, `i2c`, `spi`, `onewire`, `uart`, or `bare` / `wifi` / `ble`).
- **Mode**: an operator-confirmed V1 harness jumper/selector configuration that safely enables one or more blocks on a specific target (e.g. `ESP32_BASELINE_HARDWARE`, `C3_BUS_SPI_I2C`).
- **Test**: a focused Espruino API check that declares which block(s) or capabilities it requires.

## Structured Serial Output Protocol

Automated JS tests emit line-oriented markers consumed by `espruino_test.protocol`:

```text
TEST=<test_name>
TARGET=<target_name>
INFO <key>=<value>
PASS <check_name> [details...]
FAIL <check_name> [details...]
SKIP <reason> [details...]
METRIC <key>=<value>
DONE=<test_name|PASS|FAIL>
```

### REPL Safety & Microcontroller Constraints
- **Keep MCU footprint minimal**: Host Python handles config resolution, orchestration, filtering, and reporting. On-device JS stays concise ES5, streams results line-by-line via `print()`, and avoids buffering large objects in JSVars. Strip comments/blank lines when uploading modular scripts, and inject only the active target's needed pins.
- **Start from clean state**: Sync REPL with Ctrl-C (`\x03`) and run `reset()` before ordinary tests (or perform a true chip reboot before radio/driver tests) so prior JSVar or native driver state cannot leak across runs.
- **Suppress echo cleanly**: Prefer Espruino's per-line `\x10` prefix for REPL statements, metadata probes, and credential injection (disables echo for that line without leaving global `echo(false)` stuck if a run aborts). Use `echo(false)` only where multiline blocks require it, always restoring `echo(true)` on finish.
- **Respect serial RX & RAM limits**: Use paced serial writes by default to avoid overrunning UART/USB RX buffers. Reserve chunked `Storage` upload (verified by length + CRC-32, erased during cleanup) for memory-sensitive tests (e.g. BLE + HTTPS coexistence) to avoid unnecessary flash wear in routine tests.
- **Respect single-threaded JS & FreeRTOS concurrency**: Never busy-wait in JS; keep `print()` short inside high-rate callbacks (`setWatch`, UART `on("data")`, BLE scans); account for single-core (`ESP32C3`) vs. dual-core (`ESP32`, `ESP32S3`) scheduling and native USB-Serial-JTAG re-enumeration on chip reset.
- **Protect console & detect crashes**: Force the wired serial console (`E.setConsole(Serial1, {force:true})`) during BLE tests and restore on cleanup. Monitor serial output continuously for ESP-IDF panics (`Guru Meditation Error`, `abort()`, `rst:0x...`) so silent reboots fail fast and are never masked.
