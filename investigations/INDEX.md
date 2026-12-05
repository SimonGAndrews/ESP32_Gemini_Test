# Espruino Investigations Index

Central register of firmware investigations, code analyses, and upstream issues/PRs tracked in this repository.

Each investigation lives in its own self-contained folder: `investigations/<area>/<topic>/` containing:
- `README.md` — summary, provenance, root cause, qualification status, and upstream links (start from [TEMPLATE.md](TEMPLATE.md))
- `repros/` — minimal, standalone Espruino Web IDE reproducer scripts
- `issue-draft.md` / `pr-draft.md` — concise, copy-ready upstream GitHub text (when applicable)

## Active & Recorded Investigations

| ID | Area | Summary | Status | Espruino Branch / Upstream | Folder |
|---|---|---|---|---|---|
| `ONEWIRE-001` | `onewire` | `ESP32` & `ESP32C3` `OneWire.search()` drops and addressed DS18B20/DS2413 CRC/status corruption | `Fix verified locally` | `fix/esp32-onewire-timing` (`16f9069eb`) | [`onewire/esp32-timing/`](onewire/esp32-timing/README.md) |
| `GPIO-001` | `gpio` | Non-PSRAM classic `ESP32` `GPIO16`/`GPIO17` (`D16`/`D17`) left actively driven (`SPICS1` / `SPICLK_out`) after boot under single-binary PSRAM config | `Fix verified; Issue #2810 open` | `fix/esp32-non-psram-gpio16-17` / [#2810](https://github.com/espruino/Espruino/issues/2810) | [`gpio/esp32-gpio17-spiclk-leak/`](gpio/esp32-gpio17-spiclk-leak/README.md) |
