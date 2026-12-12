# Standalone ESP32 Wi-Fi REPL Scripts (`repl/wifi/`)

Plain, zero-dependency Espruino JavaScript scripts aligned with [`Wifi` Reference](https://www.espruino.com/Reference#Wifi) and [`libs/network/jswrap_wifi.c`](../../Espruino/libs/network/jswrap_wifi.c).

- **Web IDE usage**: Copy/paste any script directly into the Espruino Web IDE (replace `"YOUR_SSID"` / `"YOUR_PASSWORD"` at the top where required). Run `reset()` (or reboot) between scripts that change network state.
- **CLI runner usage** (`--raw` mode is automatic outside `tests/`):
  ```bash
  PYTHONPATH=tools python3 -m espruino_test.cli run repl/wifi/01_status_and_config.js \
    --port /dev/serial/by-path/<port> --reset reboot --timeout 15
  ```
- **Secret safety**: `getDetails()` and `getAPDetails()` helpers mask `password` before printing so terminal logs can be shared safely in GitHub issues.

## Script Index

| Script | APIs Covered | Requires AP Credentials? |
|---|---|---|
| [`01_status_and_config.js`](01_status_and_config.js) | `getStatus`, `getIP`, `getDetails`, `getHostname`, `setHostname`, `setConfig` | No |
| [`02_scan.js`](02_scan.js) | `scan` (active + `{passive:true}`), AP record shape, overlap rejection | No |
| [`03_sta_connect_events.js`](03_sta_connect_events.js) | `connect`, `associated`/`connected`/`disconnected` events, `getIP`, `getStatus`, `disconnect` | Yes |
| [`04_sta_disconnect_and_errors.js`](04_sta_disconnect_and_errors.js) | Idle `disconnect(cb)`, wrong-password `connect`, `disconnect(cb)` count/arity, 2nd cycle | Yes |
| [`05_ap_mode.js`](05_ap_mode.js) | `startAP`, password validation, `getAPIP`, `getAPDetails`, `sta_joined`/`sta_left`, `stopAP` | No |
| [`06_dns_and_ping.js`](06_dns_and_ping.js) | `ping` (invalid IP, `"127.0.0.1"`, gateway), `getHostByName` (IP literal, DNS, invalid host) | Yes |
| [`07_static_ip_and_sntp.js`](07_static_ip_and_sntp.js) | `setAPIP`, `setIP`, `setSNTP` (ESP32 TZ string validation) | No |
| [`08_save_and_restore.js`](08_save_and_restore.js) | `save`, Storage `".wificfg"` persistence check, `restore`, `save("clear")` | Yes |

## Key ESP32 vs. `Reference#Wifi` Differences

- **Events**: `associated`, `connected`, `disconnected`, `sta_joined`, `sta_left` are implemented on ESP32; `auth_change`, `dhcp_timeout`, and `probe_recv` are **not** emitted on ESP32.
- **`scan(cb, opts)`**: ESP32 invokes `cb(ap_list)` (single argument, no `err` arg), uses `isHidden` instead of `hidden`, and returns `channel` as a string.
- **`getHostByName(host, cb)`**: ESP32 passes an IP string (or `null`), rather than an integer IP.
- **`ping(host, cb)`**: ESP32 accepts an IPv4 string (no DNS lookup) and calls `cb(resultObj)` 5 times (`totalCount`, `totalBytes`, `totalTime`, `respTime`, `seqNo`, `timeoutCount`, `bytes`, `error`) rather than `cb(time)`.
- **`setSNTP(server, tz)`**: ESP32 requires a POSIX TZ string (e.g. `"UTC0"`), throwing on numeric offsets.
- **`getStatus(cb)` / `getHostname(cb)`**: ESP32 ignores optional callbacks and returns synchronously; `setConfig({phy})` only applies to AP mode, and `powersave` uses `"none"`, `"min"`, or `"max"`.
