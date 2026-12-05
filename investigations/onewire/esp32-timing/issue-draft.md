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

1. In `targets/esp32/jshardware.c`: place `jshDelayMicroseconds()`, `jshPinSetValue()`, and `jshPinGetValue()` in IRAM (`CALLED_FROM_INTERRUPT`) using inline `gpio_ll_set_level` / `gpio_ll_get_level` and ROM `ets_delay_us`.
2. In `src/jswrap_onewire.c` (`#ifdef ESP32`): protect presence-sample and read/write bit slots with a local `portMUX_TYPE` lock + `HOT_FUNCTION` (`IRAM_ATTR`), resolve GPIO registers once via `jshGetPinAddress()`, avoid redundant `jshPinSetState()` calls, and sample at `3 + 8 = 11 µs` (`55 µs` recovery). *(Non-ESP32 targets are completely unchanged.)*

```diff
--- a/targets/esp32/jshardware.c
+++ b/targets/esp32/jshardware.c
@@ -290,7 +290,7 @@ bool jshSleep(JsSysTime timeUntilWake) {
 /**
  * Delay (blocking) for the supplied number of microseconds.
  */
-void jshDelayMicroseconds(int microsec) {
+void CALLED_FROM_INTERRUPT jshDelayMicroseconds(int microsec) {
   ets_delay_us((uint32_t)microsec);
 } // End of jshDelayMicroseconds
 
@@ -405,13 +405,15 @@ bool jshIsPinStateDefault(Pin pin, JshPinState state) {
 /**
  * Set the value of the corresponding pin.
  */
-void jshPinSetValue(
+void CALLED_FROM_INTERRUPT jshPinSetValue(
     Pin pin,   //!< The pin to have its value changed.
     bool value //!< The new value of the pin.
   ) {
+  if (pin >= JSH_PIN_COUNT || (pinInfo[pin].port&JSH_PORT_MASK) == JSH_PORT_NONE) return;
   if (pinInfo[pin].port & JSH_PIN_NEGATED) value=!value;
-  gpio_num_t gpioNum = pinToESP32Pin(pin);
-  gpio_set_level(gpioNum, (uint32_t)value);
+  gpio_num_t gpioNum = GPIO_NUM_0 + pinInfo[pin].pin;
+  if (GPIO_IS_VALID_OUTPUT_GPIO(gpioNum))
+    gpio_ll_set_level(&GPIO, gpioNum, (uint32_t)value);
 }
 
 
@@ -422,8 +424,9 @@ void jshPinSetValue(
 bool CALLED_FROM_INTERRUPT jshPinGetValue( // can be called at interrupt time
     Pin pin //!< The pin to have its value read.
   ) {
-  gpio_num_t gpioNum = pinToESP32Pin(pin);
-  bool value = gpio_get_level(gpioNum);
+  if (pin >= JSH_PIN_COUNT || (pinInfo[pin].port&JSH_PORT_MASK) == JSH_PORT_NONE) return false;
+  gpio_num_t gpioNum = GPIO_NUM_0 + pinInfo[pin].pin;
+  bool value = gpio_ll_get_level(&GPIO, gpioNum);
   if (pinInfo[pin].port & JSH_PIN_NEGATED) value=!value;
   return value;
 }
```

*(Full patch in `src/jswrap_onewire.c` + `targets/esp32/jshardware.c` on branch `fix/esp32-onewire-timing`, commit `16f9069eb`.)*

### Verified Before / After (`RELEASE=1`, ESP-IDF `5.5.3`)

| Target | Test | Baseline (`bb82f7d10`) | With Fix (`16f9069eb`) |
|---|---|---:|---:|
| `ESP32` (`D13`, 3 dev) | `ds18b20_soak` + `mixed_ds2413` | `FAIL` (`17/20` search, `19/20` CRC; `5/6` mixed) | **`3/3 PASS`** (`20/20` search, `20/20` CRC, `6/6` mixed) |
| `ESP32` (`D13`, 3 dev) | Concurrent BLE (`20 ms`) + `Wifi.scan()` (8–9 APs) | — | Run 1: `29/30` search, `60/60` CRC; Run 2: `30/30` search, `59/60` CRC *(0 bit-flip errors)* |
| `ESP32C3` (`D0`, 2 dev) | `ds18b20_soak` | `FAIL` (`19/20`+`17/20` and `18/20`+`18/20`) | **`3/3 PASS`** (`20/20` search, `20/20` CRC) |
| `ESP32C3` (`D0`, 2 dev) | Concurrent BLE (`20 ms`) + `Wifi.scan()` (12–13 APs) | — | **`30/30` search, `60/60` CRC** (2/2 consecutive runs) |
| Build size & Linux tests | Clean `espruino.bin` / `--test-all` | `403/408` Linux tests | `ESP32 +544 B`, `ESP32C3 +432 B` (`-492 B` heap); **`403/408` Linux parity** |

If this approach looks good, happy to open a focused PR.
