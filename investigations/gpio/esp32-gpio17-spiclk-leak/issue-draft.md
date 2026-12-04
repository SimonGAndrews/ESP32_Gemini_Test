# Suggested GitHub Issue Draft

**Suggested Title**: `ESP32 (IDF5): Non-PSRAM boards leave GPIO16/GPIO17 actively driven (80 MHz SPICLK on D17) after boot`

---

## Summary & Root Cause

During regression testing of recent ESP32 IDF5 changes (`bb82f7d10` / `dab1a4450` vs. `6e717dea0`), our non-PSRAM ESP32-WROOM board failed an ADC floor check because our test harness uses `D16`/`D17` alongside the `D34` SPI ADC peripheral, and an unexpected 80 MHz clock on `D17` caused electrical interference on `analogRead(D34)` until JavaScript touched `D17`.

Classic `ESP32` builds enable `CONFIG_SPIRAM=y` + `CONFIG_SPIRAM_IGNORE_NOTFOUND=y` so one firmware image works on both PSRAM (WROVER, where `GPIO16–17` are reserved for PSRAM) and non-PSRAM (WROOM, where `GPIO16–17` / `RX2`–`TX2` are normal user pins) boards. On non-PSRAM boards, ESP-IDF routes and enables **`GPIO16`** (`SPICS1`) and **`GPIO17`** (`SPICLK`) *before* probing PSRAM, then returns without disconnecting them when no PSRAM is found — and `jshPinDefaultPullup()` skips `GPIO16–17` unconditionally. Commit `dab1a4450` (`CONFIG_ESPTOOLPY_FLASHFREQ_80M=y`, `CONFIG_SPIRAM_SPEED_80M=y`, max drive `FUN_DRV=3`) makes `D17` continuously drive an 80 MHz clock after boot and `reset()` until user code reconfigures `D17`. (`ESP32C3` has no PSRAM and `ESP32S3` uses internal `GPIO30`, so only classic `ESP32` is affected.)

**References:**
- **ESP-IDF v5.5.3 `components/esp_psram/esp32/esp_psram_impl_quad.c`**: connects `SPICS1_OUT_IDX` (`6`) to `GPIO16` (L793) and `SPICLK_OUT_IDX` (`0`, 80 MHz / `FUN_DRV=3`) to `GPIO17` (L772, L952), enables outputs in `psram_gpio_config()` (L978), probes `psram_read_id()` (L982), and returns `ESP_ERR_NOT_SUPPORTED` (L991) without tearing down `GPIO16`/`GPIO17`.
- **ESP-IDF v5.5.3 `components/esp_psram/system_layer/esp_psram.c`** (L206–L213): `CONFIG_SPIRAM_IGNORE_NOTFOUND` bails out cleanly without releasing those pins.
- **Espruino [`targets/esp32/jshardware.c`](https://github.com/espruino/Espruino/blob/master/targets/esp32/jshardware.c)** (`jshPinDefaultPullup()`, L162–L168): skips `16–17` unconditionally even when no PSRAM is present (`targets/esp32/IDF5/sdkconfig.defaults.esp32` L17–L40).

---

## Minimal Web IDE Reproducer

Run right after a cold boot / hardware reset on a non-PSRAM `ESP32` (`2v29.580`, `bb82f7d10`):

```js
function show16_17(tag) {
  var f16 = peek32(0x3FF44570), f17 = peek32(0x3FF44574);
  var en = peek32(0x3FF44020);
  print(tag,
    "D16 func=0x" + f16.toString(16) + " en=" + ((en >>> 16) & 1),
    "D17 func=0x" + f17.toString(16) + " en=" + ((en >>> 17) & 1));
}

show16_17("after boot:");
pinMode(D16, "input");
pinMode(D17, "input");
show16_17("after pinMode:");
```

**Observed output (`ESP32` WROOM, `2v29.580` `bb82f7d10`):**
```text
after boot:    D16 func=0x6 en=1 D17 func=0x0 en=1
after pinMode: D16 func=0x406 en=0 D17 func=0x400 en=0
```

---

## Possible Simple Fix

Release `GPIO16–17` in `jshPinDefaultPullup()` only when no external SPIRAM is available (`heap_caps_get_total_size(MALLOC_CAP_SPIRAM)` is already used in `targets/esp32/jswrap_esp32.c`, needs no extra IDF dependency, and works across IDF4/IDF5):

```diff
--- a/targets/esp32/jshardware.c
+++ b/targets/esp32/jshardware.c
@@ -56,6 +56,7 @@
 #include "esp_attr.h"
 #include "esp_wifi.h"
 #include "esp_system.h"
+#include "esp_heap_caps.h"
 #include "esp_task_wdt.h"
 #include "esp_log.h"
 #include "esp_pm.h"
@@ -165,6 +166,11 @@ void jshPinDefaultPullup() {
   // 34-39 are input-only
   jshPinSetStateRange(0,0,JSHPINSTATE_GPIO_IN_PULLUP);
   jshPinSetStateRange(12,15,JSHPINSTATE_GPIO_IN_PULLUP);
+#if defined(CONFIG_IDF_TARGET_ESP32) && (!defined(CONFIG_SPIRAM) || defined(CONFIG_SPIRAM_USE_MALLOC) || defined(CONFIG_SPIRAM_USE_CAPS_ALLOC))
+  if (!heap_caps_get_total_size(MALLOC_CAP_SPIRAM)) {
+    jshPinSetStateRange(16,17,JSHPINSTATE_GPIO_IN_PULLUP);
+  }
+#endif
 #ifdef CONFIG_IDF_TARGET_ESP32S3
```

**Verified with the same `BOARD=ESP32 RELEASE=1` binary (`+80 bytes` flash: `1,537,888 B -> 1,537,968 B`):**
- **Non-PSRAM WROOM**: cold boot `D16 en=0`, `D17 en=0`; `analogRead(D34)` restored to `0.0000..0.9998`; all 17 baseline hardware tests pass.
- **4 MB PSRAM WROVER**: `psramSize=4,192,060` (`jsvars=16383`), `D16 en=1` / `D17 en=1` untouched across boot and `reset()`, 128 KB PSRAM `Uint8Array` R/W verified (`0x3F8028AC`), all 4 core tests pass.

If this looks good, happy to open a PR.
