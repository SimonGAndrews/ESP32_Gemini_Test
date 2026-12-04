// @requires: gpio
// @timeout: 6
// @reset: soft
// Block 1 GPIO edge watch test: setWatch (rising, falling, both), clearWatch.

function runGpioWatchEdges() {
  T.start("gpio_watch_edges", 5000);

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

  var risingCount = 0;
  var fallingCount = 0;
  var bothStates = [];

  // Phase 1: rising edges only
  watchId = setWatch(function (e) {
    if (e.state) risingCount++;
  }, inPin, { repeat: true, edge: "rising", debounce: 0 });

  T.after(20, function () {
    digitalWrite(outPin, 1);
    T.after(20, function () {
      digitalWrite(outPin, 0);
      T.after(20, function () {
        digitalWrite(outPin, 1);
        T.after(20, function () {
          digitalWrite(outPin, 0);
          T.after(30, function () {
            clearCurrentWatch();
            T.metric("rising_count", risingCount);
            T.expectEq("rising_edges_count", risingCount, 2);

            // Phase 2: falling edges only
            digitalWrite(outPin, 1);
            T.after(20, function () {
              watchId = setWatch(function (e) {
                if (!e.state) fallingCount++;
              }, inPin, { repeat: true, edge: "falling", debounce: 0 });

              T.after(20, function () {
                digitalWrite(outPin, 0);
                T.after(20, function () {
                  digitalWrite(outPin, 1);
                  T.after(20, function () {
                    digitalWrite(outPin, 0);
                    T.after(30, function () {
                      clearCurrentWatch();
                      T.metric("falling_count", fallingCount);
                      T.expectEq("falling_edges_count", fallingCount, 2);

                      // Phase 3: both edges + verify clearWatch stops callbacks
                      watchId = setWatch(function (e) {
                        bothStates.push(e.state ? 1 : 0);
                      }, inPin, { repeat: true, edge: "both", debounce: 0 });

                      T.after(20, function () {
                        digitalWrite(outPin, 1);
                        T.after(20, function () {
                          digitalWrite(outPin, 0);
                          T.after(30, function () {
                            clearCurrentWatch();
                            T.expectEq("both_edges_sequence", JSON.stringify(bothStates), "[1,0]");

                            var countAtClear = bothStates.length;
                            digitalWrite(outPin, 1);
                            T.after(20, function () {
                              digitalWrite(outPin, 0);
                              T.after(30, function () {
                                T.expectEq("no_events_after_clearWatch", bothStates.length, countAtClear);
                                if (typeof ESP32 !== "undefined" && ESP32.getState) {
                                  T.metric("native_free_heap", ESP32.getState().freeHeap);
                                }
                                T.finish();
                              });
                            });
                          });
                        });
                      });
                    });
                  });
                });
              });
            });
          });
        });
      });
    });
  });
}

runGpioWatchEdges();
