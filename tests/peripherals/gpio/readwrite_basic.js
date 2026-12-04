// @requires: gpio
// @timeout: 5
// @reset: soft
// Block 1 GPIO basic read/write test: pinMode, digitalWrite, digitalRead.

function runGpioReadWrite() {
  T.start("gpio_readwrite_basic", 4000);

  var aOut = T.pin("GPIO_LOOP_A_OUT");
  var aIn = T.pin("GPIO_LOOP_A_IN");
  var bOut = T.pin("GPIO_LOOP_B_OUT");
  var bIn = T.pin("GPIO_LOOP_B_IN");

  if (!aOut || !aIn || !bOut || !bIn) {
    T.fail("pin_resolve", "missing GPIO_LOOP_A/B pins in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    digitalWrite(aOut, 0);
    digitalWrite(bOut, 0);
    pinMode(aOut, "input");
    pinMode(aIn, "input");
    pinMode(bOut, "input");
    pinMode(bIn, "input");
  });

  function checkLoop(prefix, outPin, inPin) {
    pinMode(outPin, "output");
    pinMode(inPin, "input");
    digitalWrite(outPin, 0);
    T.expectEq(prefix + "_low", digitalRead(inPin), 0);
    digitalWrite(outPin, 1);
    T.expectEq(prefix + "_high", digitalRead(inPin), 1);
    digitalWrite(outPin, 0);
    T.expectEq(prefix + "_return_low", digitalRead(inPin), 0);
  }

  checkLoop("loop_a", aOut, aIn);
  checkLoop("loop_b", bOut, bIn);

  // Check multi-pin bitmask digitalRead([aIn, bIn]) -> MSB=aIn, LSB=bIn.
  digitalWrite(aOut, 1);
  digitalWrite(bOut, 0);
  T.expectEq("bitmask_10", digitalRead([aIn, bIn]), 2);
  digitalWrite(aOut, 0);
  digitalWrite(bOut, 1);
  T.expectEq("bitmask_01", digitalRead([aIn, bIn]), 1);
  digitalWrite(aOut, 1);
  digitalWrite(bOut, 1);
  T.expectEq("bitmask_11", digitalRead([aIn, bIn]), 3);

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runGpioReadWrite();
