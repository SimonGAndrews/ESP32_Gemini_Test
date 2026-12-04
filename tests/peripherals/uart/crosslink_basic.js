// @requires: uart_crosslink
// @timeout: 8
// @reset: soft
// Block 7 UART crosslink basic test (ESP32 Serial2 <-> Serial3):
// full-duplex bidirectional write/print, available/read polling, flush, and unsetup.

function runUartCrosslinkBasic() {
  T.start("uart_crosslink_basic", 7000);

  var pA = T.port("UART_A_PORT");
  var pB = T.port("UART_B_PORT");
  var aTx = T.pin("UART_A_TX");
  var aRx = T.pin("UART_A_RX");
  var bTx = T.pin("UART_B_TX");
  var bRx = T.pin("UART_B_RX");

  if (!pA || !pB || !aTx || !aRx || !bTx || !bRx) {
    T.fail("pin_resolve", "missing UART_A/B ports or pins in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    try { pA.removeAllListeners("data"); } catch (e) {}
    try { pB.removeAllListeners("data"); } catch (e) {}
    try { pA.unsetup(); } catch (e) {}
    try { pB.unsetup(); } catch (e) {}
  });

  function drain(port) {
    var s = "";
    while (port.available && port.available()) {
      var r = port.read();
      if (r) s += r;
    }
    return s;
  }

  pA.setup(115200, { tx: aTx, rx: aRx });
  pB.setup(115200, { tx: bTx, rx: bRx });
  drain(pA);
  drain(pB);

  // Direction 1: A -> B via write() + flush()
  var msgAB = "HELLO_A_TO_B_0123456789";
  pA.write(msgAB);
  if (pA.flush) pA.flush();

  T.after(120, function () {
    var availB = pB.available ? pB.available() : -1;
    var gotB = drain(pB);
    T.metric("uart_ab_avail", availB);
    T.expectEq("uart_ab_poll_avail", availB, msgAB.length);
    T.expectEq("uart_ab_text", gotB, msgAB);

    // Direction 2: B -> A via println()
    var msgBA = "REPLY_B_TO_A_9876543210";
    pB.println(msgBA);
    if (pB.flush) pB.flush();

    T.after(120, function () {
      var gotA = drain(pA);
      T.expectEq("uart_ba_println", gotA, msgBA + "\r\n");

      // Simultaneous bidirectional full-duplex transfer
      var fdAB = "FULL_DUPLEX_A_TO_B_PAYLOAD";
      var fdBA = "FULL_DUPLEX_B_TO_A_PAYLOAD";
      pA.write(fdAB);
      pB.write(fdBA);

      T.after(150, function () {
        T.expectEq("uart_fullduplex_b_got_a", drain(pB), fdAB);
        T.expectEq("uart_fullduplex_a_got_b", drain(pA), fdBA);
        if (typeof ESP32 !== "undefined" && ESP32.getState) {
          T.metric("native_free_heap", ESP32.getState().freeHeap);
        }
        T.finish();
      });
    });
  });
}

runUartCrosslinkBasic();
