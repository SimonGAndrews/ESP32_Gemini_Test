# Target Usage Documentation (V1 Harnesses & Bench Boards)

This directory holds concise **operational usage sheets** for the physical boards and V1 test harnesses used in this repository.

Each target document covers only what is needed to run tests safely and repeatably:
- Espruino board definition (`ESP32`, `ESP32C3`, `ESP32S3`, etc.) and console/flashing notes
- Logical V1 harness node -> raw `Dxx` GPIO pin mappings
- Valid V1 harness modes and selector/jumper checklists
- Target-specific caveats (strapping pins, shared pins, known hardware quirks)

Hardware schematics, PCB design, and V2 harness development remain outside this repository.

## Planned Target Sheets

- `esp32-v1.md` — Classic ESP32 (`ESP32-DevKitC` / Olimex ESP32-DevKit-LiPo) on V1 wirewrap harness
- `esp32-c3-v1.md` — ESP32-C3-DevKitC-02 on V1 wirewrap harness
- `esp32-s3.md` — ESP32-S3 bench target (bare / radio peer / future harness mapping)
