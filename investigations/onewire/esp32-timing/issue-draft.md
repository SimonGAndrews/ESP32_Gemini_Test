# Suggested GitHub Issue Draft

`ESP32 / ESP32-C3 (IDF5): OneWire.search() drops devices and DS18B20 scratchpad reads fail CRC under repeated operations`

---

## Issue & Root Cause

During V1 regression testing (`6e717dea0` vs. `bb82f7d10`), repeated `OneWire.search()` calls and addressed DS18B20 / DS2413 reads failed intermittently on **classic `ESP32`** (pre-existing on both commits) and regressed from `PASS` (`20/20`) on `6e717dea0` to `FAIL` (`2/2` runs) on **`ESP32C3`** after commit `dab1a4450`.

Three factors combine on ESP32 targets:
1. **`jshInterruptOff()` / `jshInterruptOn()` are no-op stubs in [`targets/esp32/jshardware.c`](https://github.com/espruino/Espruino/blob/master/targets/esp32/jshardware.c#L262-L268)**: OneWire bit slots (`3–65 µs`) and `OneWireReset()` presence sampling (`80 µs`) run unguarded, so FreeRTOS tick / UART / Wi-Fi / BLE interrupts preempt mid-slot (producing `0`-device searches and all-`0xff` reads). Moving FreeRTOS/ringbuf functions to flash on C3 in `dab1a4450` increased ISR latency enough to expose this on `ESP32C3` as well.
2. **Flash-resident GPIO & `pinInfo[]` access inside the `13 µs` DS18B20 read window (`t_RDV` max = `15 µs`)**: [`src/jswrap_onewire.c`](https://github.com/espruino/Espruino/blob/master/src/jswrap_onewire.c#L69-L86) waits `3 µs + 10 µs = 13 µs` before sampling while calling flash-resident `jshPinSetValue()` / `jshPinGetValue()` (`gpio_set_level()` / `gpio_get_level()`), pushing sampling past `15 µs` and flipping `0` bits to `1`.
3. **Redundant `jshPinSetState()`** reconfigures open-drain pull-up on every `OneWireReset()`, `OneWireRead()`, and `OneWireWrite()` call.

---

## Minimal Web IDE Reproducer

Paste into the Espruino Web IDE (`D13` on classic ESP32, `D0` on ESP32-C3 with DS18B20 sensors):

```js
var ow = new OneWire(D13);
function crc8(b) {
  var c = 0;
  for (var i = 0; i < b.length; i++) {
    var v = b[i];
    for (var j = 0; j < 8; j++) { var m = (c ^ v) & 1; c >>= 1; if (m) c ^= 0x8C; v >>= 1; }
  }
  return c;
}
var best = [], exact = 0;
for (var i = 0; i < 30; i++) {
  var r = ow.search().sort();
  if (r.length > best.length) best = r;
  if (best.length && r.join(",") === best.join(",")) exact++;
}
ow.reset(); ow.skip(); ow.write(0x44);
setTimeout(function() {
  var ds = best.filter(function(a) { return a.substr(0, 2) === "28"; });
  var ok = 0, fail = 0;
  ds.forEach(function(a) {
    for (var k = 0; k < 30; k++) {
      ow.select(a); ow.write(0xBE);
      var p = ow.read(9);
      if (p.length === 9 && crc8(p) === 0) ok++; else fail++;
    }
  });
  print("search exact:", exact + "/30", "crc ok:", ok, "fail:", fail);
}, 800);
```

**Observed on unmodified `bb82f7d10` (`2v29.580`, idle):**
- **Classic `ESP32` (`D13`, 3 devices)**: `search exact: 25/30`, `crc ok: 55 fail: 5` (all-`ff` drops + `0->1` single-bit flips).
- **`ESP32C3` (`D0`, 2× DS18B20)**: `search exact: 25/30`, `crc ok: 57 fail: 3` (all-`ff` drops + `0->1` single-bit flip).

---

## Possible Simple Fix

Keep everything in a single `#ifdef ESP32` path in `src/jswrap_onewire.c` with **zero changes to `targets/esp32/jshardware.c` and zero new IRAM usage**:

1. Protect `OneWireReset()` presence sampling and each bit slot in `OneWireRead()` / `OneWireWrite()` with a local `portMUX_TYPE` critical section (`portENTER_CRITICAL`/`portEXIT_CRITICAL`).
2. Resolve GPIO register addresses once per call via Espruino's portable `jshGetPinAddress()` HAL (`OW_PIN_INIT`/`OW_LOW`/`OW_HIGH`/`OW_READ`) and use silicon ROM `ets_delay_us()`, avoiding DROM `pinInfo[]` lookups and flash HAL calls inside the critical section.
3. Add `onewire_ensure_od()` so `jshPinSetState()` is skipped when the pin is already configured open-drain pull-up.
4. Use an `8 µs` pre-sample wait (`55 µs` recovery) so the bus is sampled at `3 + 8 = 11 µs` (`4 µs` margin before `15 µs` `t_RDV` max).

*(Non-ESP32 targets remain completely unchanged, and A/B testing confirmed putting `OneWire*` into IRAM cost `-492 B` heap on `ESP32C3` without improving hardware results.)*

```diff
--- a/src/jswrap_onewire.c
+++ b/src/jswrap_onewire.c
@@ -17,6 +17,31 @@
 #include "jsdevices.h"
 #include "jsinteractive.h"
 
+#ifdef ESP32
+#include "freertos/FreeRTOS.h"
+#include "rom/ets_sys.h"
+static portMUX_TYPE onewireMux = portMUX_INITIALIZER_UNLOCKED;
+#define ONEWIRE_LOCK()           portENTER_CRITICAL(&onewireMux)
+#define ONEWIRE_UNLOCK()         portEXIT_CRITICAL(&onewireMux)
+#define ONEWIRE_READ_SAMPLE_US   8
+#define ONEWIRE_READ_RECOVERY_US 55
+#define OW_PIN_INIT(pin)         JshGetPinAddressResult pa; bool fast = jshGetPinAddress((pin), &pa)
+#define OW_LOW(pin)              do { if (fast) *pa.clr_addr = pa.mask; else jshPinSetValue((pin), 0); } while (0)
+#define OW_HIGH(pin)             do { if (fast) *pa.set_addr = pa.mask; else jshPinSetValue((pin), 1); } while (0)
+#define OW_READ(pin)             (fast ? ((*pa.in_addr & pa.mask) != 0) : jshPinGetValue((pin)))
+#define OW_DELAY_US(us)          ets_delay_us(us)
+#else
+#define ONEWIRE_LOCK()           jshInterruptOff()
+#define ONEWIRE_UNLOCK()         jshInterruptOn()
+#define ONEWIRE_READ_SAMPLE_US   10
+#define ONEWIRE_READ_RECOVERY_US 53
+#define OW_PIN_INIT(pin)         ((void)0)
+#define OW_LOW(pin)              jshPinSetValue((pin), 0)
+#define OW_HIGH(pin)             jshPinSetValue((pin), 1)
+#define OW_READ(pin)             jshPinGetValue((pin))
+#define OW_DELAY_US(us)          jshDelayMicroseconds(us)
+#endif
```

*(Full patch in `src/jswrap_onewire.c` on branch `fix/esp32-onewire-timing`, commit `0f0d1026f`.)*

### Verified Before / After (`RELEASE=1`, ESP-IDF `5.5.3`)

| Target | Test | Baseline (`bb82f7d10`) | With Fix (`0f0d1026f`) |
|---|---|---:|---:|
| `ESP32` (`D13`, 3 dev) | `ds18b20_soak` + `mixed_ds2413` | `FAIL` (`17/20` search, `19/20` CRC; `5/6` mixed) | **`3/3 PASS`** (`20/20` search, `20/20` CRC, `6/6` mixed) |
| `ESP32` (`D13`, 3 dev) | Concurrent BLE (`20 ms`) + `Wifi.scan()` (8–9 APs) | — | Run 1: `29/30` search, `60/60` CRC; Run 2: `30/30` search, `59/60` CRC *(1 single-bit flip `0xe1->0xe3`)* |
| `ESP32C3` (`D0`, 2 dev) | `ds18b20_soak` | `FAIL` (`19/20`+`17/20` and `18/20`+`18/20`) | **`3/3 PASS`** (`20/20` search, `20/20` CRC) |
| `ESP32C3` (`D0`, 2 dev) | Concurrent BLE (`20 ms`) + `Wifi.scan()` (12–13 APs) | — | **`30/30` search, `60/60` CRC** (2/2 consecutive runs) |
| Build size & Linux tests | Clean `espruino.bin` / `--test-all` | `403/408` Linux tests | `ESP32 +336 B`, `ESP32C3 +256 B` (`0 B` IRAM/heap lost); **`403/408` Linux parity** |

If this approach looks good, happy to open a focused PR.
