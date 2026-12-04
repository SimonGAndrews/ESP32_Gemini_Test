// @requires: bare
// @timeout: 8
// @reset: soft
// Core memory & string layout test: flat vs. multi-block strings, TypedArrays,
// JSON round-trip, and E.defrag()/GC JSVar recovery across repeated allocations.

function runMemoryStringsTest() {
  T.start("core_memory_and_strings", 6000);

  function exerciseOnce(verify) {
    var multi = "";
    for (var i = 0; i < 32; i++) {
      multi += "ab" + (i % 10);
    }
    var flat = E.toFlatString ? E.toFlatString(multi) : multi;
    var bytes = E.toUint8Array(multi);
    var roundtrip = E.toString(bytes);
    var obj = { a: 1, b: [true, false, null], s: multi.substr(0, 18) };
    var parsed = JSON.parse(JSON.stringify(obj));

    if (verify) {
      T.expectEq("multiblock_length", multi.length, 96);
      T.expectEq("flat_equals_multiblock", flat === multi, true);
      T.expectEq("uint8array_length", bytes.length, 96);
      T.expectEq("uint8array_roundtrip", roundtrip, multi);
      T.expectEq("json_roundtrip_int", parsed.a, 1);
      T.expectEq("json_roundtrip_str", parsed.s, multi.substr(0, 18));
    }
  }

  // Warm up lazy built-ins (Uint8Array, JSON) and check correctness once.
  exerciseOnce(true);
  if (typeof E !== "undefined" && E.defrag) E.defrag();
  var baseFree = process.memory(true).free;
  T.metric("jsvars_free_before", baseFree);

  // Repeat allocation/release cycles and verify JSVars do not leak.
  for (var c = 0; c < 10; c++) {
    exerciseOnce(false);
  }
  if (typeof E !== "undefined" && E.defrag) E.defrag();
  var afterFree = process.memory(true).free;
  T.metric("jsvars_free_after", afterFree);
  T.metric("jsvars_delta", afterFree - baseFree);
  T.expectTrue("jsvars_no_leak_10_cycles", afterFree >= baseFree - 4, "delta=" + (afterFree - baseFree));

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runMemoryStringsTest();
