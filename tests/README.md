# Automated Test Libraries

Reusable Espruino JavaScript test suites and host runner unit tests.

## Layout

- `lib/` — shared Espruino JS test prelude (assertions, timer tracking, safe cleanup, structured output).
- `core/` — zero-wiring tests runnable on any Espruino ESP32-family board (memory, timers, `Storage`, `reset`).
- `peripherals/` — V1 harness hardware-block tests (`gpio`, `analog`, `i2c`, `spi`, `onewire`, `uart`).
- `radio/` — single-board and two-board peer tests (`wifi`, `ble`, `coexistence`).
- `unit/` — Python `unittest` suite validating `tools/espruino_test`.

> Note: Minimal, standalone Web IDE reproducers for specific GitHub issues belong in `investigations/<area>/<topic>/repros/`, not here. Once a defect is fixed, a durable regression check can be added to the appropriate suite under `tests/`.
