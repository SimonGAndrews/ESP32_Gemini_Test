@gfwilliams Thanks for pushing `esp32_net_queue` (`ead2cf2e2`). I built `BOARD=ESP32S3 RELEASE=1` (`espruino.bin` `1,527,328` bytes, `freeHeap=97328`) and ran an A/B check against `7ddcb2388` on ESP32-S3 hardware.

The new `EV_NETWORK_PENDING` / `jsnet_exec_pending()` structure boots cleanly, keeps `STA_CONNECTED`/`STA_DISCONNECTED`/`GOT_IP` work in `espruinoTask`, and fixes the `Wifi.disconnect(cb)` double-callback when connected, **but a few bugs in `ead2cf2e2` showed up in testing** before expanding it to `ping`/`scan`/AP:

1. **Stack buffer overflow in `NETPendingSTAConnected.mac` (`libs/network/network.h`, `jswrap_esp32_network.c`)**
   - `char mac[13]` only fits 12 hex chars + `\0`, while `sprintf(evt.mac, MACSTR, MAC2STR(...))` writes 18 bytes (`"xx:xx:xx:xx:xx:xx\0"`), overflowing `channel`, `reason`, and past `evt`, which then get overwritten by `evt.channel = ...` / `evt.reason = ...`.
   - Observed on S3:
     - `associated` `mac`: `len=18 val=ac:84:c6:18:a\x06:4\xcc?`
     - `disconnected` `mac`: `len=15 val=ac:84:c6:18:a3\x08`
   - Storing raw `uint8_t mac[6]` in `NETPendingSTAConnected` and formatting it in `jsnet_exec_pending()` avoids the overflow and shrinks the queued struct.

2. **Use-after-unlock + unexpected argument on `JS_EVENT_NET_STA_DISCONNECT` (`libs/network/network.c`)**
   - In `NETP_STA_DISCONNECTED`, `jsvUnLock(v)` runs right after `JS_EVENT_NET_STA_GOT_IP`, and the already-unlocked `v` is then passed to `jsiQueueObjectCallbacks(execInfo.hiddenRoot, JS_EVENT_NET_STA_DISCONNECT, &v, 1)`.
   - On a normal `Wifi.disconnect(cb)` (no `GOT_IP`), the freed `JsVar` slot gets reused for the `events` array entry itself, so the disconnect callback receives `argc=1` with an internal `{args:[...], this:hiddenRoot}` object as `arg0`. Clean `Wifi.disconnect(cb)` should pass `NULL, 0`.

3. **`execInfo.hiddenRoot` exposed as `this` to JS callbacks (`libs/network/network.c`)**
   - `jsiQueueObjectCallbacks(execInfo.hiddenRoot, ...)` binds `this` inside `Wifi.connect` and `Wifi.disconnect` callbacks to `execInfo.hiddenRoot` (`keys=timers,watches,net,modules`). Looking up the child from `hiddenRoot` and calling `jsiQueueEvents(NULL, cb, ...)` keeps `this` global/null.

4. **Event vs. completion-callback ordering & idle `Wifi.disconnect(cb)`**
   - In `NETP_STA_GOT_IP` and `NETP_STA_DISCONNECTED`, `JS_EVENT_NET_STA_GOT_IP` is queued before `sendWifiEvent("#onconnected" / "#ondisconnected", o)`, so `Wifi.connect()`'s callback now runs before `"connected"` / `"disconnected"` listeners fire (`7ddcb2388` emitted `"connected"` / `"disconnected"` first).
   - Calling `Wifi.disconnect(cb)` when already disconnected now never invokes `cb` (and leaves it in `hiddenRoot`).
   - Minor: `jsnet_exec_pending()` triggers 3 `-Wimplicit-fallthrough=` warnings (with `break;` inside `if (bufferLen==...)`), and `channel`/`reason` changed from strings to numbers (`typeof` `"number"`).

5. **Concurrency note for the next step (`ping` / `scan`)**
   - On ESP32, `jshInterruptOff()`/`jshInterruptOn()` in `targets/esp32/jshardware.c` are empty stubs, so `ioBuffer` in `src/jsdevices.c` has no critical section protecting concurrent `jshPushEvent()` calls across `uartTask`, `sys_evt`, BLE, and `ping` on dual-core `ESP32`/`ESP32S3`. Protecting `ioBuffer` on ESP32 (e.g. a `portMUX_TYPE` spinlock) will likely be needed before high-rate `ping` or concurrent `sys_evt`/`uartTask` traffic relies on `EV_NETWORK_PENDING`.
