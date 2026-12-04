# Runner Tooling (`espruino_test`)

Unified Python package (Python 3.12+, stdlib + `pyserial`) for running Espruino tests and capturing hardware evidence. See [../docs/serial-runner.md](../docs/serial-runner.md) for the transport design.

## Modules

- `protocol.py` — structured REPL line parser + ESP-IDF panic/reboot detector
- `bundle.py` — composes `tests/lib/prelude.js` + target pin map + test script with optional compaction
- `transport.py` — `ReplSession` serial REPL transport (`\x10` probes, paced & CRC-verified `Storage` uploads, soft/reboot reset, live streaming, panic fast-fail)
- `board.py` — `/dev/serial/by-path/` discovery, duplicate-device checking, and provenance/capability verification
- `orchestrator.py` — test discovery, `@requires`/`@timeout`/`@reset` header parsing, target/mode capability filtering, and isolated suite execution
- `report.py` — JSON + Markdown provenance report writer and baseline-vs-candidate A/B comparison
- `cli.py` — unified command-line interface (`probe`, `run`, `suite`, `compare`, `export`)

## Usage Examples

```bash
# Discover and probe all connected Espruino boards
PYTHONPATH=tools python3 -m espruino_test probe

# Run a full suite with target profile and save JSON + Markdown evidence
PYTHONPATH=tools python3 -m espruino_test suite tests/core \
  --target-config bench/targets/esp32_s3.json \
  --mode bare \
  --json-out results/raw/s3_core.json \
  --md-out results/raw/s3_core.md

# Compare baseline vs. candidate suite JSON reports
PYTHONPATH=tools python3 -m espruino_test compare \
  results/raw/baseline.json results/raw/candidate.json

# Run a single modular test or a plain Web IDE reproducer verbatim
PYTHONPATH=tools python3 -m espruino_test run tests/core/system_sanity.js
PYTHONPATH=tools python3 -m espruino_test run investigations/<area>/<topic>/repros/repro.js --raw

# Export a modular test as a single pasteable Web IDE script
PYTHONPATH=tools python3 -m espruino_test export tests/core/system_sanity.js

# Run host unit tests
PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v
```
