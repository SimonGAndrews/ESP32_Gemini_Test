# Investigation: ESP32 `esp32_net_queue` (`EV_NETWORK_PENDING`) Hardware Evaluation

- **ID**: `WIFI-001`
- **Opened**: `2026-12-10`
- **Status**: `Feedback posted on #2797 (awaiting upstream update)`
- **Targets affected**: `ESP32S3` verified (`ESP32`, `ESP32C3` share the same `libs/network/` code)
- **Baseline firmware**: `upstream/master` `7ddcb2388` (Espruino `2v29.599`, ESP-IDF `5.5.3`, `RELEASE=1`)
- **Candidate branch**: `upstream/esp32_net_queue` `ead2cf2e2` (Espruino `2v29.600`, ESP-IDF `5.5.3`, `RELEASE=1`)
- **Upstream links**: Issue [#2797](https://github.com/espruino/Espruino/issues/2797) — [Comment 24](https://github.com/espruino/Espruino/issues/2797#issuecomment-7585774370) (`2026-12-10`, S3 `ead2cf2e2` findings posted) & [Comment 25](https://github.com/espruino/Espruino/issues/2797#issuecomment-7626199410) (`2026-12-11`, `@gfwilliams`: *"Thanks for this! I'll have a look into sorting these next week"*); follows broader Wi-Fi issues in [#2779](https://github.com/espruino/Espruino/issues/2779)

## Symptom

On `upstream/esp32_net_queue` (`ead2cf2e2`), moving `WIFI_EVENT_STA_CONNECTED`, `WIFI_EVENT_STA_DISCONNECTED`, and `IP_EVENT_STA_GOT_IP` onto the new `EV_NETWORK_PENDING` / `jsnet_exec_pending()` path keeps STA connect/disconnect event processing inside `espruinoTask`, and fixes the `Wifi.disconnect(cb)` double-callback when connected, **but introduces multiple functional and memory-safety regressions on `ESP32S3` hardware** while leaving the remaining off-task paths (`Wifi.ping`, `Wifi.scan`, `AP_*`, `getHostByName`) and `ioBuffer` concurrency protection unaddressed.

## Minimal Web IDE Reproducer

- Script: [`repros/esp32_net_queue_sta_check.js`](repros/esp32_net_queue_sta_check.js)
- Expected behavior:
  - `associated` and `disconnected` event `mac` fields are valid 17-character MAC strings (`"xx:xx:xx:xx:xx:xx"`).
  - `Wifi.connect()` and `Wifi.disconnect()` callbacks run with normal global `this` (not `execInfo.hiddenRoot`).
  - `Wifi.disconnect(cb)` invokes `cb` once with 0 arguments, both when connected and when already disconnected.
  - `connected` / `disconnected` module events fire before or consistently with completion callbacks.
- Observed behavior on `ead2cf2e2` (`ESP32S3`):
  - `associated.mac` corrupted: `len=18 val=ac:84:c6:18:a\x06:4\xcc?`
  - `disconnected.mac` corrupted/truncated: `len=15 val=ac:84:c6:18:a3\x08`
  - `Wifi.disconnect(cb)` when connected ran once, but received `argc=1` with a recycled internal `events` object as `arg0`:
    `arg0=object:{"args":[ ... ],"this":{"timers":[...],"watches":[],"net":"...","modules":{}}}`
  - Both `connect` and `disconnect` callbacks received `execInfo.hiddenRoot` as `this` (`keys=timers,watches,net,modules`).
  - `Wifi.disconnect(cb)` when already disconnected never invoked `cb` (`idle_disconnect_cb_count got=0 expected=1`).
  - `wifi.on("connected")` and error-path `wifi.on("disconnected")` were queued after the `Wifi.connect()` completion callback, so listeners had not fired when the `connect()` callback executed (`count=0`).

## Root Cause Analysis (in `ead2cf2e2`)

1. **18-byte `MACSTR` overflow into `char mac[13]` (`libs/network/network.h`, `libs/network/esp32/jswrap_esp32_network.c`)**:
   - `NETPendingSTAConnected` defines `char mac[13];` followed by `uint8_t channel; uint8_t reason;`.
   - `wifi_event_handler()` runs `sprintf(evt.mac, MACSTR, MAC2STR(...))`, writing 18 bytes (`"xx:xx:xx:xx:xx:xx\0"`), overflowing `channel`, `reason`, and 3 bytes past `evt` on the `sys_evt` stack. Subsequent assignments to `evt.channel` / `evt.reason` then overwrite bytes inside `evt.mac` (`\x06`, `\x08`), leaving `evt.mac` corrupted or unterminated.
   - Fix: store raw `uint8_t mac[6]` in `NETPendingSTAConnected` and format `"%02x:%02x:%02x:%02x:%02x:%02x"` inside `jsnet_exec_pending()`.
2. **Use-after-unlock + extra argument on `JS_EVENT_NET_STA_DISCONNECT` (`libs/network/network.c`)**:
   - In `NETP_STA_DISCONNECTED`, `jsnet_exec_pending()` creates `JsVar *v = jsvNewFromString(...)`, queues `JS_EVENT_NET_STA_GOT_IP` with `&v`, calls `jsvUnLock(v)`, and then passes the already-unlocked `v` to `jsiQueueObjectCallbacks(execInfo.hiddenRoot, JS_EVENT_NET_STA_DISCONNECT, &v, 1)`.
   - When `GOT_IP` is absent (normal `Wifi.disconnect()`), `v` is freed before being queued for `DISCONNECT`, causing the freed `JsVar` slot to be reused for the `events` array entry itself (`arg0` in JS). Clean `Wifi.disconnect(cb)` also expects 0 arguments (`NULL, 0`).
3. **`execInfo.hiddenRoot` bound as `this` (`libs/network/network.c`)**:
   - `jsiQueueObjectCallbacks(execInfo.hiddenRoot, ...)` passes `execInfo.hiddenRoot` as `this` to `jsiQueueEvents()`. Looking up the child from `execInfo.hiddenRoot` and calling `jsiQueueEvents(NULL, cb, ...)` preserves `this` as global/null and avoids exposing internal `hiddenRoot` (`timers`, `watches`, `net`, `modules`).
4. **`Wifi.disconnect(cb)` hangs when already disconnected (`libs/network/esp32/jswrap_esp32_network.c`)**:
   - Removing the immediate `jsiQueueEvents()` avoids the `#2779` double callback when connected, but if `Wifi.disconnect(cb)` is called when `!g_isStaConnected` (or if `esp_wifi_disconnect()` returns an error), no `STA_DISCONNECTED` event fires and `cb` stays in `hiddenRoot` forever.
5. **Event vs. completion callback ordering (`libs/network/network.c`)**:
   - `NETP_STA_GOT_IP` and `NETP_STA_DISCONNECTED` queue `JS_EVENT_NET_STA_GOT_IP` before `sendWifiEvent("#onconnected" / "#ondisconnected", o)` (the reverse of `7ddcb2388`), so `Wifi.connect()`'s callback executes before `Wifi.on("connected")` / `Wifi.on("disconnected")` listeners.
6. **Compiler warnings & remaining scope**:
   - `libs/network/network.c` emits 3 `-Wimplicit-fallthrough=` warnings in `jsnet_exec_pending()` because `break;` sits inside `if (bufferLen == sizeof(...))`.
   - `channel` and `reason` changed from strings (`"6"`, `"8"`) on `7ddcb2388` to numbers (`6`, `8`) on `ead2cf2e2`.
   - `ioBuffer` in `src/jsdevices.c` still relies on empty `jshInterruptOff()`/`jshInterruptOn()` stubs on ESP32 (`targets/esp32/jshardware.c`), leaving concurrent pushes from `uartTask`, `sys_evt`, BLE, and `ping` unprotected on dual-core targets.
   - `Wifi.ping`, `Wifi.scan`, `AP_*`, and `getHostByName` remain on native tasks in `ead2cf2e2`.
   - Pre-existing issue confirmed on **both** `7ddcb2388` and `ead2cf2e2`: in a 2nd back-to-back `connect -> disconnect -> connect -> disconnect` cycle (`sta_disconnect_lifecycle` and `sta_reconnect_stress`), `WIFI_EVENT_STA_DISCONNECTED` never fired on cycle 2 (`cycle_2_disconnect timeout`), even though `7ddcb2388` diagnostics showed ESP-IDF dropped the STA association (`bssid: 00:00:00:00:00:00`) while `g_isStaConnected` remained `true`.

## Qualification & Evidence

- A/B comparison summary: [`results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md`](../../../results/2026-12-10-s3-esp32-net-queue-7ddcb2388-vs-ead2cf2e2.md)
- `#2797` comment draft: [`issue-comment-draft.md`](issue-comment-draft.md)
- Clean-build footprint (`BOARD=ESP32S3 RELEASE=1`, ESP-IDF `5.5.3`):
  - `ead2cf2e2`: `espruino.bin binary size 0x174e20 bytes` (`1,527,328` B; `0x7f1e0` B / `25%` free); `jsvars=3943/4095`, `freeHeap=97328` (vs `7ddcb2388` `freeHeap=97324`, `+4` B).
- A/B hardware results on `ESP32S3` (`/dev/serial/by-path/pci-0000:00:14.0-usb-0:2.3:1.0`, `tests/core` + `tests/radio/wifi`):
  - `7ddcb2388`: `6/9` suites passed (`4/4` core, `wifi_ping_loopback_sanity` 4/4 on the suite run after reproducing `abort()` and `OUT OF MEMORY` in earlier runs, `wifi_sta_wrong_password` 10/10); failed on `wifi_sta_connect_events_and_ip` (`disconnect_cb_count=2`), `wifi_sta_disconnect_lifecycle` (`cycle1_disconnect_cb_count=2`), `wifi_sta_reconnect_stress` (`cycle_2_disconnect timeout`).
  - `ead2cf2e2`: `5/9` suites passed (`4/4` core, `wifi_ping_loopback_sanity` 4/4); failed on `wifi_sta_connect_events_and_ip` (`12/18` checks), `wifi_sta_disconnect_lifecycle` (`5/11` checks), `wifi_sta_reconnect_stress` (`0/6` checks), and regressed `wifi_sta_wrong_password` (`4/6` checks).
- Post-fix verification across targets:
  - [ ] `ESP32` (not tested — upstream branch evaluation only)
  - [ ] `ESP32C3` (not tested — upstream branch evaluation only)
  - [x] `ESP32S3` (clean build + A/B hardware run on `ead2cf2e2` vs `7ddcb2388`)
