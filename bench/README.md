# Bench & Target Configuration

Machine-readable bench topology and V1 harness target definitions consumed by `espruino_test`.

## Design Principle

Keep **static physical topology** (USB `/dev/serial/by-path/` bindings, board family, V1 harness pin maps, and selector modes) separate from **firmware identity** (`BOARD`, `VERSION`, `GIT_COMMIT`), which the runner probes and records automatically on every run (or asserts via CLI flags when strict locking is wanted).

## Contents

- `targets/` — declarative V1 harness and bare-board pin/mode definitions (e.g. `esp32_v1.json`, `esp32_c3_v1.json`, `esp32_s3.json`).
- `local_secrets.example.json` — template for local Wi-Fi credentials. Copy to `bench/local_secrets.json` (`chmod 600`); the real file is gitignored.
