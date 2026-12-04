// @requires: analog
// @timeout: 8
// @reset: soft
// Block 2 PWM feedback test: analogWrite duty sweep through RC ANALOG_FB into ADC_IN.

function runAnalogPwmFeedback() {
  T.start("analog_pwm_feedback", 6500);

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

  var v25 = 0;
  var v50 = 0;
  var v75 = 0;

  analogWrite(pwmPin, 0.25, { freq: 2000 });
  T.after(160, function () {
    v25 = sampleAvg(8);
    T.metric("pwm_25", v25.toFixed(4));

    analogWrite(pwmPin, 0.50, { freq: 2000 });
    T.after(160, function () {
      v50 = sampleAvg(8);
      T.metric("pwm_50", v50.toFixed(4));

      analogWrite(pwmPin, 0.75, { freq: 2000 });
      T.after(160, function () {
        v75 = sampleAvg(8);
        var span = v75 - v25;
        T.metric("pwm_75", v75.toFixed(4));
        T.metric("pwm_span_25_to_75", span.toFixed(4));

        T.expectTrue("pwm_monotonic", v25 < v50 && v50 < v75,
          "vals=" + v25.toFixed(3) + "," + v50.toFixed(3) + "," + v75.toFixed(3));
        T.expectTrue("pwm_25_in_range", v25 >= 0.08 && v25 <= 0.42, "val=" + v25.toFixed(4));
        T.expectTrue("pwm_50_in_range", v50 >= 0.28 && v50 <= 0.68, "val=" + v50.toFixed(4));
        T.expectTrue("pwm_75_in_range", v75 >= 0.48 && v75 <= 0.90, "val=" + v75.toFixed(4));
        T.expectTrue("pwm_span_useful", span >= 0.25, "span=" + span.toFixed(4));

        if (typeof ESP32 !== "undefined" && ESP32.getState) {
          T.metric("native_free_heap", ESP32.getState().freeHeap);
        }
        T.finish();
      });
    });
  });
}

runAnalogPwmFeedback();
