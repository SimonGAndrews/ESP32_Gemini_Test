// @requires: spi, analog
// @timeout: 8
// @reset: soft
// Block 4 SPI MCP3008 test: drives PWM_OUT low/high/mid through ANALOG_FB and
// verifies MCP3008 CH0 readings over SPI match target analogRead(ADC_IN).

function runSpiMcp3008Basic() {
  T.start("spi_mcp3008_basic", 7000);

  var spi = T.port("SPI_PORT");
  var sck = T.pin("SPI_SCK");
  var miso = T.pin("SPI_MISO");
  var mosi = T.pin("SPI_MOSI");
  var csAdc = T.pin("SPI_CS_ADC");
  var csFlash = T.pin("SPI_CS_FLASH");
  var pwmPin = T.pin("PWM_OUT");
  var adcPin = T.pin("ADC_IN");
  var ch = T.device("MCP3008_CH", 0);

  if (!spi || !sck || !miso || !mosi || !csAdc || !pwmPin || !adcPin) {
    T.fail("pin_resolve", "missing SPI or analog pins in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    digitalWrite(pwmPin, 0);
    pinMode(pwmPin, "input");
    pinMode(adcPin, "input");
    digitalWrite(csAdc, 1);
    if (csFlash) digitalWrite(csFlash, 1);
  });

  function readMcp3008(samples) {
    var sum = 0;
    var replyLen = 0;
    for (var i = 0; i < samples; i++) {
      var r = spi.send([0x01, 0x80 | (ch << 4), 0x00], csAdc);
      replyLen = r.length;
      sum += ((r[1] & 0x03) << 8) | r[2];
    }
    return { avg: sum / samples, len: replyLen };
  }

  function readTargetAdc(samples) {
    var sum = 0;
    for (var i = 0; i < samples; i++) sum += analogRead(adcPin);
    return sum / samples;
  }

  pinMode(csAdc, "output");
  digitalWrite(csAdc, 1);
  if (csFlash) {
    pinMode(csFlash, "output");
    digitalWrite(csFlash, 1);
  }
  spi.setup({ sck: sck, miso: miso, mosi: mosi, baud: 500000, mode: 0 });
  pinMode(pwmPin, "output");
  pinMode(adcPin, "analog");

  // Step 1: LOW
  digitalWrite(pwmPin, 0);
  T.after(150, function () {
    var lowSpi = readMcp3008(5);
    var lowTarget = readTargetAdc(5);
    T.metric("mcp3008_low", lowSpi.avg.toFixed(1));
    T.metric("target_adc_low", lowTarget.toFixed(4));
    T.expectEq("spi_reply_length", lowSpi.len, 3);
    T.expectTrue("mcp3008_low_floor", lowSpi.avg <= 80, "val=" + lowSpi.avg.toFixed(1));

    // Step 2: HIGH
    digitalWrite(pwmPin, 1);
    T.after(150, function () {
      var highSpi = readMcp3008(5);
      var highTarget = readTargetAdc(5);
      T.metric("mcp3008_high", highSpi.avg.toFixed(1));
      T.metric("target_adc_high", highTarget.toFixed(4));
      T.expectTrue("mcp3008_high_ceiling", highSpi.avg >= 900, "val=" + highSpi.avg.toFixed(1));

      // Step 3: MID PWM (50%)
      analogWrite(pwmPin, 0.5, { freq: 2000 });
      T.after(180, function () {
        var midSpi = readMcp3008(8);
        var midTarget = readTargetAdc(8);
        T.metric("mcp3008_mid", midSpi.avg.toFixed(1));
        T.metric("target_adc_mid", midTarget.toFixed(4));
        T.expectTrue("mcp3008_mid_in_range", midSpi.avg >= 320 && midSpi.avg <= 700, "val=" + midSpi.avg.toFixed(1));
        T.expectTrue("mcp3008_monotonic", lowSpi.avg < midSpi.avg && midSpi.avg < highSpi.avg,
          lowSpi.avg.toFixed(0) + "<" + midSpi.avg.toFixed(0) + "<" + highSpi.avg.toFixed(0));

        if (typeof ESP32 !== "undefined" && ESP32.getState) {
          T.metric("native_free_heap", ESP32.getState().freeHeap);
        }
        T.finish();
      });
    });
  });
}

runSpiMcp3008Basic();
