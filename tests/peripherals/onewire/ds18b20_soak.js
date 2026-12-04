// @requires: onewire
// @timeout: 25
// @reset: soft
// Block 5 OneWire reliability soak: 20x OneWire.search() stability passes plus
// 10x addressed DS18B20 conversion/scratchpad CRC-8 cycles.

function runOneWireSoak() {
  T.start("onewire_ds18b20_soak", 22000);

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

  function canonical(list) {
    return list.slice().sort().join(",");
  }

  var ow = new OneWire(dq);
  var SEARCH_PASSES = 20;
  var READ_CYCLES = 10;

  // Phase 1: 20x OneWire.search() stability
  var bestRoms = [];
  var scans = [];
  for (var s = 0; s < SEARCH_PASSES; s++) {
    var found = ow.search();
    scans.push(found);
    if (found.length > bestRoms.length) bestRoms = found.slice();
  }

  var expectedKey = canonical(bestRoms);
  var exactMatches = 0;
  var minSeen = bestRoms.length;
  for (var i = 0; i < scans.length; i++) {
    if (scans[i].length < minSeen) minSeen = scans[i].length;
    if (canonical(scans[i]) === expectedKey && bestRoms.length > 0) exactMatches++;
  }

  var dsRoms = [];
  for (var j = 0; j < bestRoms.length; j++) {
    if (bestRoms[j].substr(0, 2).toLowerCase() === "28") dsRoms.push(bestRoms[j]);
  }

  T.metric("soak_search_passes", SEARCH_PASSES);
  T.metric("soak_search_expected_count", bestRoms.length);
  T.metric("soak_search_min_count", minSeen);
  T.metric("soak_search_exact_matches", exactMatches);
  T.metric("soak_ds18b20_count", dsRoms.length);

  T.expectTrue("soak_ds18b20_min_count", dsRoms.length >= minCount,
    "found=" + dsRoms.length + " expected>=" + minCount);
  T.expectEq("soak_search_all_consistent", exactMatches, SEARCH_PASSES);

  if (dsRoms.length === 0) {
    T.finish();
    return;
  }

  // Phase 2: 10x addressed DS18B20 conversion + scratchpad CRC-8 cycles
  var cycle = 0;
  var crcOkTotal = 0;
  var crcFailTotal = 0;
  var cyclesAllValid = 0;

  function runReadCycle() {
    if (cycle >= READ_CYCLES) {
      T.metric("soak_read_cycles", READ_CYCLES);
      T.metric("soak_read_crc_ok", crcOkTotal);
      T.metric("soak_read_crc_fail", crcFailTotal);
      T.metric("soak_read_cycles_all_valid", cyclesAllValid);
      T.expectEq("soak_read_zero_crc_failures", crcFailTotal, 0);
      T.expectEq("soak_read_all_cycles_valid", cyclesAllValid, READ_CYCLES);
      if (typeof ESP32 !== "undefined" && ESP32.getState) {
        T.metric("native_free_heap", ESP32.getState().freeHeap);
      }
      T.finish();
      return;
    }

    cycle++;
    for (var a = 0; a < dsRoms.length; a++) {
      ow.select(dsRoms[a]);
      ow.write(0x44);
    }

    T.after(800, function () {
      var cycleOk = true;
      for (var b = 0; b < dsRoms.length; b++) {
        ow.select(dsRoms[b]);
        ow.write(0xBE);
        var pad = ow.read(9);
        if (pad && pad.length === 9 && crc8(pad) === 0) {
          crcOkTotal++;
        } else {
          crcFailTotal++;
          cycleOk = false;
        }
      }
      if (cycleOk) cyclesAllValid++;
      runReadCycle();
    });
  }

  runReadCycle();
}

runOneWireSoak();
