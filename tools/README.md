# Runner Tooling (`espruino_test`)

Unified Python package (Python 3.12+, stdlib + `pyserial`) for running Espruino tests and capturing hardware evidence.

## Planned Modules

- `protocol.py` — structured REPL line parser + ESP-IDF panic/reboot detector *(implemented)*
- `bundle.py` — composes `tests/lib/prelude.js` + target pin map + test script for upload or standalone export *(implemented)*
- `cli.py` — unified command-line interface (`export`, and upcoming `probe`, `run`, `suite`) *(initial skeleton)*
- `transport.py` — serial REPL transport (Ctrl-C sync, paced/Storage upload, reset) *(next)*
- `board.py` — USB `/dev/serial/by-path/` discovery and firmware identity/capability probing *(next)*
- `orchestrator.py` — single-board, suite, and two-board peer execution *(next)*
- `report.py` — JSON and Markdown provenance report writer *(next)*

## Running Locally

```bash
PYTHONPATH=tools python3 -m espruino_test --help
PYTHONPATH=tools python3 -m unittest discover -s tests/unit -v
```
