# Espruino Investigations Index

Central register of firmware investigations, code analyses, and upstream issues/PRs tracked in this repository.

Each investigation lives in its own self-contained folder: `investigations/<area>/<topic>/` containing:
- `README.md` — summary, provenance, root cause, qualification status, and upstream links (start from [TEMPLATE.md](TEMPLATE.md))
- `repros/` — minimal, standalone Espruino Web IDE reproducer scripts
- `issue-draft.md` / `pr-draft.md` — concise, copy-ready upstream GitHub text (when applicable)

## Active & Recorded Investigations

| ID | Area | Summary | Status | Espruino Branch / Upstream | Folder |
|---|---|---|---|---|---|
| `WIFI-002` | `wifi` | `ESP32S3` `jsiIdle()` skips `jshSleep()` when `jshIsUSBSERIALConnected()`, starving Core-0 Priority-1 `mdns` task while `sys_evt` blocks in `mdns_free()` | `Fix A verified on ESP32S3` | `fix/esp32-usb-idle-sleep` (`3f8b9cc43`) / related [#2797](https://github.com/espruino/Espruino/issues/2797) | [`wifi/esp32s3-mdns-sysevt-freeze/`](wifi/esp32s3-mdns-sysevt-freeze/README.md) |
| `WIFI-001` | `wifi` | `ESP32S3` `esp32_net_queue` (`EV_NETWORK_PENDING`) hardware evaluation (`mac[13]` overflow, `DISCONNECT` use-after-unlock, `hiddenRoot` `this`, event order, idle `disconnect`) | `Feedback posted; awaiting #2797 update` | `esp32_net_queue` (`ead2cf2e2`) / [#2797](https://github.com/espruino/Espruino/issues/2797) | [`wifi/esp32-net-queue/`](wifi/esp32-net-queue/README.md) |
| `ONEWIRE-001` | `onewire` | `ESP32` & `ESP32C3` `OneWire.search()` drops and addressed DS18B20/DS2413 CRC/status corruption | `Fix verified locally` | `fix/esp32-onewire-timing` (`2cbe5e579`) | [`onewire/esp32-timing/`](onewire/esp32-timing/README.md) |
| `GPIO-001` | `gpio` | Non-PSRAM classic `ESP32` `GPIO16`/`GPIO17` (`D16`/`D17`) left actively driven (`SPICS1` / `SPICLK_out`) after boot under single-binary PSRAM config | `Fix verified; Issue #2810 open` | `fix/esp32-non-psram-gpio16-17` / [#2810](https://github.com/espruino/Espruino/issues/2810) | [`gpio/esp32-gpio17-spiclk-leak/`](gpio/esp32-gpio17-spiclk-leak/README.md) |
