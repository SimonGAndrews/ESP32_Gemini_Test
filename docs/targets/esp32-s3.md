# ESP32-S3 Bench Target Usage Sheet

Operational notes for running `espruino_test` against the bare ESP32-S3 bench board.

## Board & Console

- **Espruino board ID**: `ESP32S3` (`boards/ESP32S3.py`, ESP-IDF 5)
- **Console path**: Native USB-Serial-JTAG (`/dev/ttyACM*`, bind via `/dev/serial/by-path/`)
- **Default baud**: `115200`
- **Reboot behavior**: Calling `E.reboot()` briefly drops and re-enumerates the native USB-Serial-JTAG device; `espruino_test` (`--reset reboot`) waits automatically for the `/dev/serial/by-path/` symlink to reappear and re-synchronizes the REPL.

## Target Profile & Modes

- Machine-readable profile: [`bench/targets/esp32_s3.json`](../../bench/targets/esp32_s3.json)
- Active modes:
  - `bare` — no external harness wiring; runs `tests/core/` and bare/radio tests (capabilities detected automatically from board probe: `wifi`, `ble`).

## Example Commands

```bash
# Probe connected S3
PYTHONPATH=tools python3 -m espruino_test probe

# Run full bare-board core suite with JSON + Markdown provenance
PYTHONPATH=tools python3 -m espruino_test suite tests/core \
  --target-config bench/targets/esp32_s3.json \
  --mode bare \
  --json-out results/raw/s3_core.json \
  --md-out results/raw/s3_core.md
```
