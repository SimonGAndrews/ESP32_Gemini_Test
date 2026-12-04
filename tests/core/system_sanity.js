// Zero-wiring core sanity test: verifies basic runtime, memory, and timers.
// Requires: bare board (no V1 harness wiring needed).

function runCoreSanity() {
  T.start("core_system_sanity", 5000);

  var mem = process.memory();
  T.metric("jsvars_free", mem.free);
  T.metric("jsvars_total", mem.total);
  T.expectTrue("jsvars_available", mem.free > 0 && mem.total > 0, "free=" + mem.free);

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    var st = ESP32.getState();
    T.metric("native_free_heap", st.freeHeap);
    T.expectTrue("native_heap_positive", st.freeHeap > 0, "freeHeap=" + st.freeHeap);
  } else {
    T.skip("esp32_getstate", "not_esp32_target");
  }

  var t0 = getTime();
  T.after(100, function () {
    var elapsedMs = Math.round((getTime() - t0) * 1000);
    T.metric("timer_100ms_actual_ms", elapsedMs);
    T.expectTrue("timer_100ms_in_range", elapsedMs >= 80 && elapsedMs <= 160, "ms=" + elapsedMs);
    T.finish();
  });
}

runCoreSanity();
