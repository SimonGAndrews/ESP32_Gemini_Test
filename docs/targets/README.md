# Target Usage Documentation (V1 Harnesses & Bench Boards)

Concise **operational usage sheets** for the physical boards and V1 test harnesses used in this repository.

Each target document covers only what is needed to run tests safely and repeatably:
- Espruino board definition (`ESP32`, `ESP32C3`, `ESP32S3`) and console/flashing notes
- Logical V1 harness node -> raw `Dxx` GPIO pin mappings and attached ICs
- Exact silkscreen jumper/selector checklists per mode
- Electrical and strapping-pin caveats

Hardware schematics, PCB design, and V2 harness development remain outside this repository.

## Bench Targets

| Target | Usage Sheet | Machine-Readable Profile | Harness Type |
|---|---|---|---|
| Classic ESP32 V1 | [esp32-v1.md](esp32-v1.md) | [`bench/targets/esp32_v1.json`](../../bench/targets/esp32_v1.json) | V1 wirewrap harness (Blocks 1–8) |
| ESP32-C3 V1 | [esp32-c3-v1.md](esp32-c3-v1.md) | [`bench/targets/esp32_c3_v1.json`](../../bench/targets/esp32_c3_v1.json) | V1 selector wirewrap harness (Blocks 1–5, 7–8) |
| ESP32-S3 | [esp32-s3.md](esp32-s3.md) | [`bench/targets/esp32_s3.json`](../../bench/targets/esp32_s3.json) | Bare bench board (native USB-Serial-JTAG) |
