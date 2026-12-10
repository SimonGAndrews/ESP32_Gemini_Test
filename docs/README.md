# Documentation Map

Operational documentation for testing and contributing to Espruino on ESP32-family boards.

- [workflow.md](workflow.md) — Espruino source/branch/PR workflow (`../Espruino` -> `SimonGAndrews/Espruino` -> `espruino/Espruino`) and hardware evidence standards.
- [testing.md](testing.md) — Two-tier JS test model, structured REPL output protocol, V1 harness blocks vs. modes, and runner architecture.
- [serial-runner.md](serial-runner.md) — Proposed `espruino_test` serial transport, board probing, upload/reset modes, and upgrades over the previous runners.
- [targets/README.md](targets/README.md) — Operational V1 harness and bare-board target usage sheets (pin maps, selector checklists, flashing/console paths).
- [handoff/CURRENT_STATUS.md](handoff/CURRENT_STATUS.md) — **Start here**: live position, `../Espruino` branches, bench hardware, active next steps, and deferred items.
- [handoff/README.md](handoff/README.md) — Guidelines for maintaining session handoff notes.

Issue and code investigations live at the repository root in [`../investigations/INDEX.md`](../investigations/INDEX.md).
