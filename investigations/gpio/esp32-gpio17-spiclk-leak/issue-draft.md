# Suggested GitHub Issue Draft

`ESP32 (IDF5): Non-PSRAM boards leave GPIO16/GPIO17 actively driven (80 MHz SPICLK on D17) after boot`

---

## Issue & Root Cause

During regression testing of recent ESP32 optimisation changes (`bb82f7d10` / `dab1a4450` vs. `6e717dea0`), an unexpected ADC test result (on a non-PSRAM ESP32-WROOM test harness) led to discovering that `GPIO16` (`D16`) and `GPIO17` (`D17`) are left actively driven after boot when no PSRAM is present.

The Espruino `ESP32` builds now enable `CONFIG_SPIRAM=y` + `CONFIG_SPIRAM_IGNORE_NOTFOUND=y` so one firmware image works on both PSRAM (WROVER, where `GPIO16–17` are reserved for PSRAM) and non-PSRAM (WROOM, where `GPIO16–17` / `RX2`–`TX2` are normal user pins) boards.

Code review shows that, On non-PSRAM boards, ESP-IDF startup routes and enables **`GPIO16`** (`SPICS1`) and **`GPIO17`** (`SPICLK`) *before* probing PSRAM, then returns without disconnecting them when no PSRAM is found. Because the ESP32 target's `jshPinDefaultPullup()` currently skips `GPIO16–17` unconditionally, Espruino never releases them on boot or `reset()`.

So with this change,`D17` is now left continuously driving an 80 MHz clock until user JavaScript explicitly reconfigures it.

Note the change didn't invent the pin-state bug; doubling the clock from 40 MHz to 80 MHz and raising D17 to maximum drive strength simply made the existing unmanaged clock leak strong enough to trip our V1 ADC test.

(`ESP32C3` has no PSRAM and `ESP32S3` uses internal `GPIO30`, so only classic `ESP32` is affected.)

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

After boot, both pins are actively driven as SPI outputs (en=1, 0x6 = SPICS1, 0x0 = SPICLK). Calling pinMode(..., "input") switches them back to GPIO inputs (en=0), turning off both outputs and stopping the 80 MHz clock on D17.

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


**References:**
- **ESP-IDF v5.5.3 [`components/esp_psram/esp32/esp_psram_impl_quad.c`](https://github.com/espressif/esp-idf/blob/v5.5.3/components/esp_psram/esp32/esp_psram_impl_quad.c#L950-L993)**: connects `SPICS1_OUT_IDX` (`6`) to `GPIO16` (L793) and `SPICLK_OUT_IDX` (`0`, 80 MHz / `FUN_DRV=3`) to `GPIO17` (L772, L952), enables outputs in `psram_gpio_config()` (L978), probes `psram_read_id()` (L982), and returns `ESP_ERR_NOT_SUPPORTED` (L991) without tearing down `GPIO16`/`GPIO17`.
- **ESP-IDF v5.5.3 [`components/esp_psram/system_layer/esp_psram.c`](https://github.com/espressif/esp-idf/blob/v5.5.3/components/esp_psram/system_layer/esp_psram.c#L206-L213)** (L206–L213): `CONFIG_SPIRAM_IGNORE_NOTFOUND` bails out cleanly without releasing those pins.
- **Espruino [`targets/esp32/jshardware.c`](https://github.com/espruino/Espruino/blob/master/targets/esp32/jshardware.c)** (`jshPinDefaultPullup()`, L162–L168): skips `16–17` unconditionally even when no PSRAM is present (`targets/esp32/IDF5/sdkconfig.defaults.esp32` L17–L40).
