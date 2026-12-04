// @requires: uart_crosslink
// @timeout: 8
// @reset: soft
// Block 7 UART listener & reconfigure test: on("data"), removeAllListeners
// buffer fallback, re-attach listener, and baud-rate reconfiguration (9600/115200).

function runUartListenerReconfig() {
  T.start("uart_listener_and_reconfig", 7000);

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

  var rxText = "";
  var rxCalls = 0;
  function attach() {
    pB.on("data", function (d) {
      rxCalls++;
      rxText += d;
    });
  }

  // Phase 1: listener active
  attach();
  pA.write("LISTEN_ON");
  T.after(160, function () {
    T.expectEq("listener_first_text", rxText, "LISTEN_ON");
    T.expectTrue("listener_first_called", rxCalls >= 1, "calls=" + rxCalls);

    // Phase 2: removeAllListeners -> bytes buffer for read()
    var callsAtRemove = rxCalls;
    pB.removeAllListeners("data");
    pA.write("BUFFER_ONLY");
    T.after(160, function () {
      var buffered = drain(pB);
      T.expectEq("no_callback_after_remove", rxCalls, callsAtRemove);
      T.expectEq("buffered_after_remove", buffered, "BUFFER_ONLY");

      // Phase 3: re-attach listener
      rxText = "";
      rxCalls = 0;
      attach();
      pA.write("LISTEN_AGAIN");
      T.after(160, function () {
        T.expectEq("listener_reattach_text", rxText, "LISTEN_AGAIN");
        T.expectTrue("listener_reattach_called", rxCalls >= 1, "calls=" + rxCalls);

        // Phase 4: reconfigure both ports to 9600 baud and verify transfer
        pB.removeAllListeners("data");
        pA.setup(9600, { tx: aTx, rx: aRx });
        pB.setup(9600, { tx: bTx, rx: bRx });
        drain(pB);
        pA.write("BAUD_9600_OK");
        T.after(200, function () {
          T.expectEq("reconfig_9600_text", drain(pB), "BAUD_9600_OK");
          if (typeof ESP32 !== "undefined" && ESP32.getState) {
            T.metric("native_free_heap", ESP32.getState().freeHeap);
          }
          T.finish();
        });
      });
    });
  });
}

runUartListenerReconfig();
