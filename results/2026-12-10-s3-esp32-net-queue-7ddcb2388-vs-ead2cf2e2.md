# Espruino Suite Comparison (Baseline vs. Candidate)

| Metric | Baseline | Candidate |
|---|---|---|
| Board | `ESP32S3` | `ESP32S3` |
| Version | `2v29.599` | `2v29.600` |
| Git commit | `7ddcb2388` | `ead2cf2e2` |
| Initial freeHeap | `97324` | `97328` |
| Heap delta | — | `+4` bytes |

- **Regressions**: 1
- **Fixes**: 0

## Per-Test Delta

| Test | Baseline | Candidate | Delta |
|---|---|---|---|
| `core_memory_and_strings` | `PASS` | `PASS` | `unchanged` |
| `core_storage_lifecycle` | `PASS` | `PASS` | `unchanged` |
| `core_system_sanity` | `PASS` | `PASS` | `unchanged` |
| `core_timers_and_intervals` | `PASS` | `PASS` | `unchanged` |
| `wifi_ping_loopback_sanity` | `PASS` | `PASS` | `unchanged` |
| `wifi_sta_connect_events_and_ip` | `FAIL` | `FAIL` | `unchanged` |
| `wifi_sta_disconnect_lifecycle` | `FAIL` | `FAIL` | `unchanged` |
| `wifi_sta_reconnect_stress` | `FAIL` | `FAIL` | `unchanged` |
| `wifi_sta_wrong_password` | `PASS` | `FAIL` | `REGRESSION` |
