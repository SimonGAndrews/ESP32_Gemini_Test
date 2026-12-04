// @requires: gpio
// @timeout: 5
// @reset: soft
// Block 1 GPIO shiftOut test: verifies shiftOut data, LSB-first bit order, and
// both clock polarities (clkPol:0 default rising trailing edge, clkPol:1 falling
// trailing edge) via setWatch data sampling.

function runGpioShiftOut() {
  T.start("gpio_shiftout", 4000);

  var dataOut = T.pin("GPIO_LOOP_A_OUT");
  var dataIn = T.pin("GPIO_LOOP_A_IN");
  var clkOut = T.pin("GPIO_LOOP_B_OUT");
  var clkIn = T.pin("GPIO_LOOP_B_IN");

  if (!dataOut || !dataIn || !clkOut || !clkIn) {
    T.fail("pin_resolve", "missing GPIO_LOOP_A/B pins in BENCH_TARGET");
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
    digitalWrite(dataOut, 0);
    digitalWrite(clkOut, 0);
    pinMode(dataOut, "input");
    pinMode(dataIn, "input");
    pinMode(clkOut, "input");
    pinMode(clkIn, "input");
  });

  pinMode(dataOut, "output");
  pinMode(dataIn, "input");
  pinMode(clkOut, "output");
  pinMode(clkIn, "input");

  // 0xB3 = 0b10110011 -> LSB-first order: [1,1,0,0,1,1,0,1] (asymmetric!)
  var SHIFT_VALUE = 0xB3;
  var EXPECTED = "[1,1,0,0,1,1,0,1]";

  // Phase 1: default clkPol:0 (idle high, pulse low -> rising return edge)
  digitalWrite(dataOut, 0);
  digitalWrite(clkOut, 1);
  var bits0 = [];
  watchId = setWatch(function (e) {
    bits0.push(e.data ? 1 : 0);
  }, clkIn, { repeat: true, edge: "rising", debounce: 0, data: dataIn });

  T.after(20, function () {
    shiftOut(dataOut, { clk: clkOut, clkPol: 0, repeat: 8 }, [SHIFT_VALUE]);
    T.after(80, function () {
      clearCurrentWatch();
      T.metric("shiftout_pol0_edges", bits0.length);
      T.expectEq("shiftout_pol0_count", bits0.length, 8);
      T.expectEq("shiftout_pol0_bits", JSON.stringify(bits0), EXPECTED);
      T.expectEq("shiftout_pol0_data_final", digitalRead(dataIn), 1);

      // Phase 2: clkPol:1 (idle low, pulse high -> falling return edge)
      digitalWrite(dataOut, 0);
      digitalWrite(clkOut, 0);
      var bits1 = [];
      watchId = setWatch(function (e) {
        bits1.push(e.data ? 1 : 0);
      }, clkIn, { repeat: true, edge: "falling", debounce: 0, data: dataIn });

      T.after(20, function () {
        shiftOut(dataOut, { clk: clkOut, clkPol: 1, repeat: 8 }, [SHIFT_VALUE]);
        T.after(80, function () {
          clearCurrentWatch();
          T.metric("shiftout_pol1_edges", bits1.length);
          T.expectEq("shiftout_pol1_count", bits1.length, 8);
          T.expectEq("shiftout_pol1_bits", JSON.stringify(bits1), EXPECTED);
          T.expectEq("shiftout_pol1_data_final", digitalRead(dataIn), 1);
          if (typeof ESP32 !== "undefined" && ESP32.getState) {
            T.metric("native_free_heap", ESP32.getState().freeHeap);
          }
          T.finish();
        });
      });
    });
  });
}

runGpioShiftOut();
