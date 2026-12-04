// @requires: gpio
// @timeout: 6
// @reset: soft
// Block 1 GPIO pulse test: digitalPulse single and multi-pulse timing via setWatch.

function runGpioPulse() {
  T.start("gpio_pulse", 5000);

  var outPin = T.pin("GPIO_LOOP_A_OUT");
  var inPin = T.pin("GPIO_LOOP_A_IN");
  if (!outPin || !inPin) {
    T.fail("pin_resolve", "missing GPIO_LOOP_A pins in BENCH_TARGET");
    T.finish();
    return;
  }

  var watchId = null;
  function clearCurrentWatch() {
    if (watchId !== null) {
      try { clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
  }

  T.onCleanup(function () {
    clearCurrentWatch();
    digitalWrite(outPin, 0);
    pinMode(outPin, "input");
    pinMode(inPin, "input");
  });

  pinMode(outPin, "output");
  pinMode(inPin, "input");
  digitalWrite(outPin, 0);

  var edges = [];
  watchId = setWatch(function (e) {
    edges.push({ s: e.state ? 1 : 0, t: e.time });
  }, inPin, { repeat: true, edge: "both", debounce: 0 });

  // Phase 1: single 20ms high pulse
  T.after(30, function () {
    digitalPulse(outPin, 1, 20);
    T.after(80, function () {
      T.metric("single_pulse_edges", edges.length);
      T.expectEq("single_pulse_edge_count", edges.length, 2);
      if (edges.length >= 2) {
        T.expectEq("single_pulse_polarity", edges[0].s + "," + edges[1].s, "1,0");
        var widthMs = Math.round((edges[1].t - edges[0].t) * 1000);
        T.metric("single_pulse_ms", widthMs);
        T.expectTrue("single_pulse_width_in_range", widthMs >= 14 && widthMs <= 32, "ms=" + widthMs);
      }
      T.expectEq("single_pulse_idle_low", digitalRead(inPin), 0);

      // Phase 2: two-pulse sequence [15, 10, 15] -> 4 edges (1, 0, 1, 0)
      edges = [];
      digitalPulse(outPin, 1, [15, 10, 15]);
      T.after(120, function () {
        clearCurrentWatch();
        T.metric("multi_pulse_edges", edges.length);
        T.expectEq("multi_pulse_edge_count", edges.length, 4);
        if (edges.length >= 4) {
          var seq = edges.map(function (e) { return e.s; }).join(",");
          T.expectEq("multi_pulse_sequence", seq, "1,0,1,0");
          var p1 = Math.round((edges[1].t - edges[0].t) * 1000);
          var gap = Math.round((edges[2].t - edges[1].t) * 1000);
          var p2 = Math.round((edges[3].t - edges[2].t) * 1000);
          T.metric("multi_pulse_ms", p1 + "," + gap + "," + p2);
          T.expectTrue("multi_pulse_timings_in_range",
            p1 >= 10 && p1 <= 25 && gap >= 6 && gap <= 20 && p2 >= 10 && p2 <= 25,
            "ms=" + p1 + "," + gap + "," + p2);
        }
        T.expectEq("multi_pulse_idle_low", digitalRead(inPin), 0);
        if (typeof ESP32 !== "undefined" && ESP32.getState) {
          T.metric("native_free_heap", ESP32.getState().freeHeap);
        }
        T.finish();
      });
    });
  });
}

runGpioPulse();
