// @requires: onewire
// @timeout: 12
// @reset: soft
// Block 5 mixed-family OneWire test (DS18B20 + DS2413 on shared bus):
// verifies 6x search stability, DS2413 PIO write/confirm/status, and DS18B20
// scratchpad CRC-8. Auto-skips DS2413 checks when no family-0x3A device is present.

function runOneWireMixed() {
  T.start("onewire_mixed_ds18b20_ds2413", 10000);

  var dq = T.pin("ONEWIRE_DQ");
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

  function hex2(v) {
    return ("0" + (v & 0xFF).toString(16)).slice(-2);
  }

  function canonical(list) {
    return list.slice().sort().join(",");
  }

  var ow = new OneWire(dq);
  var SEARCH_PASSES = 6;
  var scans = [];
  var best = [];
  for (var s = 0; s < SEARCH_PASSES; s++) {
    var found = ow.search();
    scans.push(found);
    if (found.length > best.length) best = found.slice();
  }

  var ds18 = [];
  var ds2413 = [];
  for (var i = 0; i < best.length; i++) {
    var fam = best[i].substr(0, 2).toLowerCase();
    if (fam === "28") ds18.push(best[i]);
    if (fam === "3a") ds2413.push(best[i]);
  }

  if (ds2413.length === 0) {
    T.skip("ds2413_not_fitted", "no_family_3a_device_on_bus");
    T.finish();
    return;
  }

  var expectedKey = canonical(best);
  var stableScans = 0;
  for (var k = 0; k < scans.length; k++) {
    if (canonical(scans[k]) === expectedKey) stableScans++;
  }

  T.metric("mixed_total_devices", best.length);
  T.metric("mixed_ds18b20_count", ds18.length);
  T.metric("mixed_ds2413_count", ds2413.length);
  T.metric("mixed_stable_scans", stableScans + "/" + SEARCH_PASSES);

  T.expectTrue("mixed_family_present", ds18.length >= 2 && ds2413.length >= 1,
    "ds18=" + ds18.length + " ds2413=" + ds2413.length);
  T.expectEq("mixed_search_stability", stableScans, SEARCH_PASSES);

  // Exercise DS2413 PIO Access Write (0x5A, val, ~val) -> confirm 0xAA + status
  var rom2413 = ds2413[0];
  var steps = [
    { name: "release", val: 0xFF, confirm: "aa", status: "0f" },
    { name: "both_low", val: 0xFC, confirm: "aa", status: "f0" },
    { name: "release_again", val: 0xFF, confirm: "aa", status: "0f" }
  ];

  for (var p = 0; p < steps.length; p++) {
    var st = steps[p];
    ow.reset();
    ow.select(rom2413);
    ow.write(0x5A);
    ow.write(st.val);
    ow.write((~st.val) & 0xFF);
    var confirm = hex2(ow.read());
    var status = hex2(ow.read());
    ow.reset();
    T.expectEq("ds2413_" + st.name + "_confirm", confirm, st.confirm);
    T.expectEq("ds2413_" + st.name + "_status", status, st.status);
  }

  // Trigger Convert T on all DS18B20s and verify scratchpad CRC-8
  for (var d = 0; d < ds18.length; d++) {
    ow.select(ds18[d]);
    ow.write(0x44);
  }

  T.after(800, function () {
    for (var m = 0; m < ds18.length; m++) {
      ow.select(ds18[m]);
      ow.write(0xBE);
      var pad = ow.read(9);
      var ok = pad && pad.length === 9 && crc8(pad) === 0;
      T.expectEq("mixed_ds18_scratchpad_crc_" + m, ok, true);
    }
    if (typeof ESP32 !== "undefined" && ESP32.getState) {
      T.metric("native_free_heap", ESP32.getState().freeHeap);
    }
    T.finish();
  });
}

runOneWireMixed();
