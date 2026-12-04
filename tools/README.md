# Runner Tooling (`espruino_test`)

Unified Python package (Python 3.12+, stdlib + `pyserial`) for running Espruino tests and capturing hardware evidence. See [../docs/serial-runner.md](../docs/serial-runner.md) for the transport design.

## Modules

- `protocol.py` — structured REPL line parser + ESP-IDF panic/reboot detector *(implemented)*
- `bundle.py` — composes `tests/lib/prelude.js` + target pin map + test script with optional compaction *(implemented)*
- `transport.py` — `ReplSession` serial REPL transport (`\x10` probes, paced & CRC-verified `Storage` uploads, soft/reboot reset, live streaming, panic fast-fail) *(implemented)*
- `board.py` — `/dev/serial/by-path/` discovery, duplicate-device checking, and provenance/capability verification *(implemented)*
- `cli.py` — unified command-line interface (`probe`, `run`, `export`) *(implemented)*
- `orchestrator.py` — suite runner and two-board peer execution *(planned next)*
- `report.py` — Markdown provenance summary & A/B comparison generator *(planned next)*

## Usage Examples

```bash
# Discover and probe all connected Espruino boards
PYTHONPATH=tools python3 -m espruino_test probe

# Run a modular test with live streaming and provenance check
PYTHONPATH=tools python3 -m espruino_test run tests/core/system_sanity.js \
  --port /dev/serial/by-path/<device> \
  --expect-board ESP32C3

# Run a plain Web IDE issue reproducer verbatim
PYTHONPATH=tools python3 -m espruino_test run investigations/<area>/<topic>/repros/repro.js \
  --port /dev/serial/by-path/<device> --raw --timeout 15

# Export a modular test as a single pasteable Web IDE script
PYTHONPATH=tools python3 -m espruino_test export tests/core/system_sanity.js

# Run host unit tests
PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v
```
