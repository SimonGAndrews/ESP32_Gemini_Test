// @requires: onewire
// @timeout: 10
// @reset: soft
// Block 5 OneWire DS18B20 test: bus reset, multi-device ROM search, CRC-8
// validation, addressed temperature conversion, scratchpad CRC, and sensor agreement.

function runOneWireDs18b20() {
  T.start("onewire_ds18b20_basic", 9000);

  var dq = T.pin("ONEWIRE_DQ");
  var minCount = T.device("DS18B20_MIN_COUNT", 2);
  if (!dq) {
    T.fail("pin_resolve", "missing ONEWIRE_DQ in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    pinMode(dq, "input");
  });

  function crc8(bytes) {
    var crc = 0;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      for (var bit = 0; bit < 8; bit++) {
        var mix = (crc ^ b) & 1;
        crc >>= 1;
        if (mix) crc ^= 0x8C;
        b >>= 1;
      }
    }
    return crc;
  }

  function romHexToBytes(romStr) {
    var out = [];
    for (var i = 0; i < romStr.length; i += 2) {
      out.push(parseInt(romStr.substr(i, 2), 16));
    }
    return out;
  }

  var ow = new OneWire(dq);
  var present = ow.reset();
  T.expectEq("onewire_presence", present, true);

  var allRoms = ow.search();
  var dsRoms = [];
  for (var i = 0; i < allRoms.length; i++) {
    if (allRoms[i].substr(0, 2) === "28") dsRoms.push(allRoms[i]);
  }
  T.metric("onewire_devices_total", allRoms.length);
  T.metric("ds18b20_count", dsRoms.length);
  T.expectTrue("ds18b20_min_count", dsRoms.length >= minCount,
    "found=" + dsRoms.length + " expected>=" + minCount);

  if (dsRoms.length < 1) {
    T.finish();
    return;
  }

  // Validate ROM CRC-8 for each discovered DS18B20
  var romCrcOk = true;
  for (var r = 0; r < dsRoms.length; r++) {
    var rb = romHexToBytes(dsRoms[r]);
    if (rb.length !== 8 || crc8(rb) !== 0) romCrcOk = false;
  }
  T.expectEq("ds18b20_rom_crc_valid", romCrcOk, true);

  // Trigger Convert T (0x44) on each DS18B20 individually
  for (var s = 0; s < dsRoms.length; s++) {
    ow.select(dsRoms[s]);
    ow.write(0x44);
  }

  // Wait 800 ms for 12-bit conversion (max 750 ms per datasheet)
  T.after(800, function () {
    var temps = [];
    var padCrcOk = true;
    for (var k = 0; k < dsRoms.length; k++) {
      ow.select(dsRoms[k]);
      ow.write(0xBE); // Read Scratchpad
      var pad = ow.read(9);
      if (!pad || pad.length !== 9 || crc8(pad) !== 0) {
        padCrcOk = false;
      } else {
        var raw = (pad[1] << 8) | pad[0];
        if (raw & 0x8000) raw -= 0x10000;
        var tempC = raw / 16.0;
        temps.push(tempC);
        T.metric("ds18b20_temp_" + k + "_c", tempC.toFixed(2));
      }
    }

    T.expectEq("ds18b20_scratchpad_crc_valid", padCrcOk, true);
    T.expectEq("ds18b20_all_temps_read", temps.length, dsRoms.length);

    if (temps.length > 0) {
      var allPlausible = true;
      var minT = temps[0];
      var maxT = temps[0];
      for (var j = 0; j < temps.length; j++) {
        if (temps[j] < 5.0 || temps[j] > 50.0 || temps[j] === 85.0) allPlausible = false;
        if (temps[j] < minT) minT = temps[j];
        if (temps[j] > maxT) maxT = temps[j];
      }
      T.expectTrue("ds18b20_temps_plausible", allPlausible,
        "min=" + minT.toFixed(2) + "C max=" + maxT.toFixed(2) + "C");
      if (temps.length >= 2) {
        var spread = maxT - minT;
        T.metric("ds18b20_spread_c", spread.toFixed(2));
        T.expectTrue("ds18b20_sensors_agree", spread <= 10.0, "spread=" + spread.toFixed(2) + "C");
      }
    }

    if (typeof ESP32 !== "undefined" && ESP32.getState) {
      T.metric("native_free_heap", ESP32.getState().freeHeap);
    }
    T.finish();
  });
}

runOneWireDs18b20();
