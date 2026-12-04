// @requires: analog
// @timeout: 6
// @reset: soft
// Block 2 analog level test: digital drive on PWM_OUT through RC ANALOG_FB into ADC_IN.

function runAnalogReadLevels() {
  T.start("analog_read_levels", 5000);

  var pwmPin = T.pin("PWM_OUT");
  var adcPin = T.pin("ADC_IN");
  if (!pwmPin || !adcPin) {
    T.fail("pin_resolve", "missing PWM_OUT or ADC_IN in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    digitalWrite(pwmPin, 0);
    pinMode(pwmPin, "input");
    pinMode(adcPin, "input");
  });

  function sampleAvg(n) {
    var sum = 0;
    for (var i = 0; i < n; i++) sum += analogRead(adcPin);
    return sum / n;
  }

  pinMode(pwmPin, "output");
  pinMode(adcPin, "analog");
  digitalWrite(pwmPin, 0);

  T.after(120, function () {
    var low = sampleAvg(6);
    T.metric("analog_read_low", low.toFixed(4));
    T.expectTrue("analog_low_floor", low <= 0.15, "val=" + low.toFixed(4));

    digitalWrite(pwmPin, 1);
    T.after(120, function () {
      var high = sampleAvg(6);
      var span = high - low;
      T.metric("analog_read_high", high.toFixed(4));
      T.metric("analog_read_span", span.toFixed(4));
      T.expectTrue("analog_high_ceiling", high >= 0.70, "val=" + high.toFixed(4));
      T.expectTrue("analog_span_useful", span >= 0.55, "span=" + span.toFixed(4));
      T.expectTrue("analog_order_high_gt_low", high > low, "low=" + low.toFixed(4) + " high=" + high.toFixed(4));
      if (typeof ESP32 !== "undefined" && ESP32.getState) {
        T.metric("native_free_heap", ESP32.getState().freeHeap);
      }
      T.finish();
    });
  });
}

runAnalogReadLevels();
