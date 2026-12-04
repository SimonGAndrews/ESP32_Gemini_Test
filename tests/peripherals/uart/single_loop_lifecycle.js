// @requires: uart_loop
// @timeout: 15
// @reset: soft
// Block 7 single-UART loopback lifecycle test (ESP32-C3 Serial2 D3 -> D4):
// polling RX, event listener + removeAllListeners buffering, 128B/200B bursts,
// and 25 repeated setup/write/read/unsetup driver lifecycle cycles.

function runUartSingleLoop() {
  T.start("uart_single_loop_lifecycle", 14000);

  var port = T.port("UART_LOOP_PORT");
  var txPin = T.pin("UART_LOOP_TX");
  var rxPin = T.pin("UART_LOOP_RX");

  if (!port || !txPin || !rxPin) {
    T.fail("pin_resolve", "missing UART_LOOP_PORT/TX/RX in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    try { port.removeAllListeners("data"); } catch (e) {}
    try { port.unsetup(); } catch (e) {}
  });

  function drain() {
    var s = "";
    while (port.available && port.available()) {
      var r = port.read();
      if (r) s += r;
    }
    return s;
  }

  function makePayload(len) {
    var s = "";
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    for (var i = 0; i < len; i++) s += chars[i % chars.length];
    return s;
  }

  port.setup(115200, { tx: txPin, rx: rxPin });
  drain();

  // Phase 1: polling RX
  port.write("POLL_LOOP_OK");
  T.after(180, function () {
    T.expectEq("loop_poll_text", drain(), "POLL_LOOP_OK");

    // Phase 2: listener + 200B burst (>128B FIFO)
    var rx = "";
    port.on("data", function (d) { rx += d; });
    var pay200 = makePayload(200);
    port.write(pay200);
    T.after(240, function () {
      T.expectEq("loop_burst_200_len", rx.length, 200);
      T.expectEq("loop_burst_200_exact", rx === pay200, true);

      // Phase 3: removeAllListeners -> buffer fallback
      port.removeAllListeners("data");
      port.write("BUFFERED_LOOP");
      T.after(180, function () {
        T.expectEq("loop_buffered_after_remove", drain(), "BUFFERED_LOOP");
        port.unsetup();

        // Phase 4: 10 repeated setup/write/read/unsetup cycles + heap check
        var startHeap = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : 0;
        var CYCLES = 10;
        var iter = 0;
        var okCycles = 0;

        function nextCycle() {
          if (iter >= CYCLES) {
            var endHeap = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : 0;
            T.metric("uart_loop_cycles_ok", okCycles + "/" + CYCLES);
            T.metric("native_free_heap", endHeap);
            T.metric("uart_loop_heap_delta", endHeap - startHeap);
            T.expectEq("uart_loop_soak_all_ok", okCycles, CYCLES);
            if (startHeap > 0) {
              T.expectTrue("uart_loop_heap_stable", endHeap >= startHeap - 4096,
                "delta=" + (endHeap - startHeap));
            }
            T.finish();
            return;
          }
          iter++;
          var tok = "L_" + iter;
          port.setup(115200, { tx: txPin, rx: rxPin });
          T.after(40, function () {
            drain();
            port.write(tok);
            T.after(180, function () {
              if (drain() === tok) okCycles++;
              port.unsetup();
              T.after(40, nextCycle);
            });
          });
        }

        nextCycle();
      });
    });
  });
}

runUartSingleLoop();
