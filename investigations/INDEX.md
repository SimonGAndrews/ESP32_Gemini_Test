# Espruino Investigations Index

Central register of firmware investigations, code analyses, and upstream issues/PRs tracked in this repository.

Each investigation lives in its own self-contained folder: `investigations/<area>/<topic>/` containing:
- `README.md` — summary, provenance, root cause, qualification status, and upstream links (start from [TEMPLATE.md](TEMPLATE.md))
- `repros/` — minimal, standalone Espruino Web IDE reproducer scripts
- `issue-draft.md` / `pr-draft.md` — concise, copy-ready upstream GitHub text (when applicable)

## Active & Recorded Investigations

| ID | Area | Summary | Status | Espruino Branch / Upstream | Folder |
|---|---|---|---|---|---|
| `ONEWIRE-001` | `onewire` | Classic `ESP32` & `ESP32C3` `OneWire.search()` drops and addressed DS18B20/DS2413 read CRC/status corruption under repeated operations | `Reproduced` (deferred) | `6e717dea0` & `bb82f7d10` | [`onewire/esp32-timing/`](onewire/esp32-timing/README.md) |
| `GPIO-001` | `gpio` | Non-PSRAM classic `ESP32` `GPIO17` (`D17`) outputs 80 MHz `SPICLK_out` after boot/`reset()` (corrupting nearby `ANALOG_FB`/`D34` ADC levels) | `Reproduced` (deferred) | `bb82f7d10` (`2v29.580`) vs `6e717dea0` | [`gpio/esp32-gpio17-spiclk-leak/`](gpio/esp32-gpio17-spiclk-leak/README.md) |
