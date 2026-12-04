// @requires: bare
// @timeout: 6
// @reset: soft
// Core timer lifecycle test: setTimeout, clearTimeout, setInterval, clearInterval.

function runTimersTest() {
  T.start("core_timers_and_intervals", 5000);

  var cancelledFired = false;
  var cancelId = setTimeout(function () {
    cancelledFired = true;
  }, 60);
  clearTimeout(cancelId);

  var ticks = 0;
  var ivId = null;
  T.onCleanup(function () {
    if (ivId !== null) clearInterval(ivId);
  });

  var startT = getTime();
  ivId = setInterval(function () {
    ticks++;
    if (ticks >= 4) {
      clearInterval(ivId);
      ivId = null;
      var elapsedMs = Math.round((getTime() - startT) * 1000);
      T.metric("interval_4ticks_ms", elapsedMs);
      T.expectEq("timeout_cancelled", cancelledFired, false);
      T.expectTrue("interval_4ticks_in_range", elapsedMs >= 150 && elapsedMs <= 350, "ms=" + elapsedMs);

      var countAtStop = ticks;
      T.after(120, function () {
        T.expectEq("interval_stopped_cleanly", ticks, countAtStop);
        if (typeof ESP32 !== "undefined" && ESP32.getState) {
          T.metric("native_free_heap", ESP32.getState().freeHeap);
        }
        T.finish();
      });
    }
  }, 50);
}

runTimersTest();
