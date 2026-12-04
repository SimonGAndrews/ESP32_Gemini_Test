# Serial Runner Design (`espruino_test`)

This document specifies the serial REPL runner design for `tools/espruino_test` and summarizes how it improves on the earlier standalone scripts in `ESP32_SGATest/tools/repl/`.

---

## 1. Core Transport: `ReplSession` (`tools/espruino_test/transport.py`)

`ReplSession` is a single, reusable context-managed serial session that owns all host-to-board REPL interaction for one target.

### Controlled Port Open (Single Session per Run)
- Opens the serial port once per run with explicit `dtr=False, rts=False` so opening a port does not unintentionally toggle ESP32 DevKitC auto-reset circuits unless a hardware reset is explicitly requested.

### Event-Driven Sync (`sync()`)
- Sends `\x03\x03\n` to interrupt any active JS loop or partial line and waits directly for the Espruino `>` prompt instead of stacking fixed `time.sleep()` pauses.

### Single-Round-Trip, Echo-Free Probe (`probe()`)
- Uses Espruino's `\x10` per-line echo-suppress prefix (per upstream `../Espruino/AGENTS.md`) to query `process.env.BOARD`, `process.version`, `process.env.GIT_COMMIT`, `process.memory()`, `ESP32.getState().freeHeap` (when present), and requested capabilities (`wifi`, `ble`) in a single JSON-encoded `print()` statement (~100 ms total, without modifying global `echo()` state).

### Clean-State Reset Modes (`--reset soft|reboot|none`)
- `soft` (default): sends `\x10reset();\n` and waits for the reset prompt `>`.
- `reboot` (for radio/driver tests needing fresh native heap and Wi-Fi/BLE state): triggers a true chip reboot (`E.reboot()` or DTR/RTS pulse) and waits for boot completion and the REPL prompt, including automatic wait for `/dev/serial/by-path/` re-enumeration on native USB-Serial-JTAG targets (`ESP32C3`, `ESP32S3`).
- `none`: attaches to live board state without resetting.

### Echo Suppression & Upload Strategies (`--upload paced|storage`)
- **Single-line commands** (probes, `reset()`, secret injection): prefixed with `\x10` so echo is never left stuck off if execution aborts.
- **Multi-line JS scripts**: wraps upload with `\x10echo(0);\n` and guarantees `\x10echo(1);\n` restoration in a `finally:` block (avoids altering literal bytes inside multi-line string literals that per-line `\x10` would affect).
- **`paced` (default)**: line-paced upload with periodic RX draining so UART0 / USB-Serial RX buffers never overflow.
  - For modular `tests/`, strips `//` comments and blank lines on the host before upload to minimize serial transfer time and JSVar parser overhead.
  - For `--raw` issue reproducers (`investigations/*/repros/*.js`), uploads the script completely verbatim.
- **`storage` (opt-in)**: transfers the script into a temporary `Storage` file (`__test.js`) in prompt-checked chunks, verifies byte length and CRC-32 on the target, evaluates via `eval(require("Storage").read("__test.js"))`, and erases the temporary file in `finally:` cleanup. Reserved for memory-tight workloads (such as BLE + HTTPS coexistence) to avoid routine flash wear.

### Streaming Line Reader & Fast-Fail Panic Detection
- Reads and yields lines incrementally (supporting live terminal streaming during long tests).
- Matches `DONE=` strictly at line start (never an accidental substring inside echoed code or unrelated logs).
- Continuously scans incoming lines for ESP-IDF crash and unexpected reboot markers (`Guru Meditation Error`, `abort() was called`, `Backtrace:`, `rst:0x...`, `ESP-ROM:`). On detection, captures a brief trailing window (~0.5–1.0 s) to collect the backtrace/boot reason and aborts immediately instead of waiting for a 60–120 s timeout.

### Mockable Stream Interface
- `ReplSession` operates against a minimal serial-like stream interface so sync, probing, upload pacing, `Storage` CRC transfer, panic fast-fail, and timeouts are unit-tested in `tests/unit/` without physical hardware.

---

## 2. Board Discovery & Provenance (`tools/espruino_test/board.py`)

- Prefers stable `/dev/serial/by-path/` bindings (while still allowing `/dev/ttyUSB*` or `/dev/ttyACM*` for ad-hoc commands) and rejects duplicate paths resolving to the same underlying TTY in multi-board setups.
- `espruino-test probe` discovers and probes one or all connected boards, reporting a compact provenance table (`path`, `BOARD`, `version`, `GIT_COMMIT`, free JSVars, free native heap, and Wi-Fi/BLE availability).
- Optional CLI provenance gates (`--expect-board`, `--expect-commit`, `--expect-version`) enforce strict verification without proliferating per-commit bench config files.

---

## 3. Execution Modes (`run`, `suite`, `peer`)

- **Raw repro mode (`espruino-test run --raw`, default for `investigations/*/repros/*.js`)**: uploads minimal Web IDE reproducers verbatim while still recording board provenance, elapsed time, live serial output, and panic/reboot detection.
- **Modular test mode (`espruino-test run`, default for `tests/`)**: resolves only the active target's needed pins (`BENCH_TARGET`), prepends `tests/lib/prelude.js`, runs the test, parses `PASS`/`FAIL`/`SKIP`/`METRIC`/`DONE=`, and returns exit code `0` (pass), `1` (test failure/panic/timeout), or `2` (config/connection error).
- **Suite & multi-board peer runners**: built directly on top of `ReplSession` and `board.py` to support V1 harness mode confirmation, capability filtering, concurrent two-board Wi-Fi/BLE orchestration, and guaranteed teardown on all boards.

---

## 4. Summary of Changes vs. Previous Method

| Area | Previous (`ESP32_SGATest/tools/repl/`) | Proposed (`tools/espruino_test/`) |
|---|---|---|
| Serial open/close | Opened port twice per test (`collect_metadata` + `run_direct`) without explicit DTR/RTS control | Single `ReplSession` per run with explicit `dtr=False, rts=False` |
| Metadata & capability probe | 3–5 separate round-trips with `0.45s` sleeps each, echo on | 1 `\x10`-prefixed JSON query (~100 ms), echo state untouched |
| Echo suppression | Toggled global `echo(false)` / `echo(true)` everywhere | `\x10` per-line for commands/probes/secrets; `\x10echo(0)` + guaranteed `finally:` restore for multiline scripts |
| Upload footprint | Sent full scripts with comments and multi-board `CFGS` blocks verbatim | Strips comments/blank lines + injects only active target pins for `tests/`; verbatim for `--raw` repros |
| Output & crash handling | Buffered full text, substring `"DONE="` check, waited out full timeout on crash | Line-by-line live streaming, line-anchored `DONE=`, fast-fail panic/reboot capture |
| Native USB resets (C3/S3) | Assumed port stayed continuously open | Explicitly handles `/dev/serial/by-path/` disconnect & re-enumeration on chip reboot |
| Config & provenance | Many per-commit `*_bench_config.json` files | Static bench/target topology + dynamic probing + optional `--expect-*` CLI gates |
| Transport maintenance | Direct serial + `espruino-cli` wrapper + 14 standalone `run_*.py` scripts | One composable Python package (`pyserial` only) with host `unittest` coverage |
