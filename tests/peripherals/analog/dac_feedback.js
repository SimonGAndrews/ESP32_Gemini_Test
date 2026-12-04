// @requires: analog, dac
// @timeout: 6
// @reset: soft
// Block 2 classic ESP32 DAC endpoint test in both directions across DAC_A <-> DAC_B.

function runAnalogDacFeedback() {
  T.start("analog_dac_feedback", 5000);

  var dacA = T.pin("DAC_A");
  var dacB = T.pin("DAC_B");
  if (!dacA || !dacB) {
    T.fail("pin_resolve", "missing DAC_A or DAC_B in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    digitalWrite(dacA, 0);
    digitalWrite(dacB, 0);
    pinMode(dacA, "input");
    pinMode(dacB, "input");
  });

  // Direction 1: DAC_A drives, DAC_B reads digital logic levels
  pinMode(dacB, "input");
  analogWrite(dacA, 0.0);
  T.after(100, function () {
    T.expectEq("dac_a_to_b_low", digitalRead(dacB), 0);
    analogWrite(dacA, 1.0);
    T.after(100, function () {
      T.expectEq("dac_a_to_b_high", digitalRead(dacB), 1);

      // Direction 2: DAC_B drives, DAC_A reads digital logic levels
      pinMode(dacA, "input");
      analogWrite(dacB, 0.0);
      T.after(100, function () {
        T.expectEq("dac_b_to_a_low", digitalRead(dacA), 0);
        analogWrite(dacB, 1.0);
        T.after(100, function () {
          T.expectEq("dac_b_to_a_high", digitalRead(dacA), 1);
          if (typeof ESP32 !== "undefined" && ESP32.getState) {
            T.metric("native_free_heap", ESP32.getState().freeHeap);
          }
          T.finish();
        });
      });
    });
  });
}

runAnalogDacFeedback();
