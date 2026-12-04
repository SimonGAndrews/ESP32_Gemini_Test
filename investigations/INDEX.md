# Espruino Investigations Index

Central register of firmware investigations, code analyses, and upstream issues/PRs tracked in this repository.

Each investigation lives in its own self-contained folder: `investigations/<area>/<topic>/` containing:
- `README.md` — summary, provenance, root cause, qualification status, and upstream links (start from [TEMPLATE.md](TEMPLATE.md))
- `repros/` — minimal, standalone Espruino Web IDE reproducer scripts
- `issue-draft.md` / `pr-draft.md` — concise, copy-ready upstream GitHub text (when applicable)

## Active & Recorded Investigations

| ID | Area | Summary | Status | Espruino Branch / Upstream | Folder |
|---|---|---|---|---|---|
| `ONEWIRE-001` | `onewire` | Classic ESP32 `OneWire.search()` drops and addressed DS18B20/DS2413 read CRC/status corruption under repeated operations | `Reproduced` (deferred) | Baseline `6e717dea0` (`2v29.574`) | [`onewire/esp32-timing/`](onewire/esp32-timing/README.md) |
