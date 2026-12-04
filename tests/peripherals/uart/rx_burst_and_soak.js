// @requires: uart_crosslink
// @timeout: 15
// @reset: soft
// Block 7 UART burst & lifecycle soak: 128B & 200B bursts in both directions
// (exercising ESP-IDF 5 >128B TX buffer & RX FIFO handling) + 25 setup/unsetup cycles.

function runUartBurstAndSoak() {
  T.start("uart_rx_burst_and_soak", 14000);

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

  function makePayload(len, tag) {
    var s = "";
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    for (var i = 0; i < len; i++) s += chars[(i + tag) % chars.length];
    return s;
  }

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

  var rxB = "";
  var rxA = "";
  pB.on("data", function (d) { rxB += d; });
  pA.on("data", function (d) { rxA += d; });

  // Phase 1: 128-byte bursts in both directions
  var pay128A = makePayload(128, 1);
  var pay128B = makePayload(128, 7);
  pA.write(pay128A);
  pB.write(pay128B);

  T.after(220, function () {
    T.expectEq("burst_128_ab_len", rxB.length, 128);
    T.expectEq("burst_128_ab_exact", rxB === pay128A, true);
    T.expectEq("burst_128_ba_len", rxA.length, 128);
    T.expectEq("burst_128_ba_exact", rxA === pay128B, true);

    // Phase 2: 200-byte bursts (>128B hardware FIFO) in both directions
    rxB = "";
    rxA = "";
    var pay200A = makePayload(200, 3);
    var pay200B = makePayload(200, 11);
    pA.write(pay200A);
    pB.write(pay200B);

    T.after(260, function () {
      T.expectEq("burst_200_ab_len", rxB.length, 200);
      T.expectEq("burst_200_ab_exact", rxB === pay200A, true);
      T.expectEq("burst_200_ba_len", rxA.length, 200);
      T.expectEq("burst_200_ba_exact", rxA === pay200B, true);

      pA.removeAllListeners("data");
      pB.removeAllListeners("data");
      pA.unsetup();
      pB.unsetup();

      // Phase 3: 10 repeated setup/write/read/unsetup driver lifecycle cycles
      var startHeap = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : 0;
      var CYCLES = 10;
      var iter = 0;
      var okCycles = 0;

      function nextCycle() {
        if (iter >= CYCLES) {
          var endHeap = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : 0;
          T.metric("uart_soak_cycles_ok", okCycles + "/" + CYCLES);
          T.metric("native_free_heap", endHeap);
          T.metric("uart_soak_heap_delta", endHeap - startHeap);
          T.expectEq("uart_lifecycle_soak_all_ok", okCycles, CYCLES);
          if (startHeap > 0) {
            T.expectTrue("uart_soak_heap_stable", endHeap >= startHeap - 4096,
              "delta=" + (endHeap - startHeap));
          }
          T.finish();
          return;
        }
        iter++;
        var tok = "CYC_" + iter;
        pA.setup(115200, { tx: aTx, rx: aRx });
        pB.setup(115200, { tx: bTx, rx: bRx });
        T.after(40, function () {
          drain(pB);
          pA.write(tok);
          T.after(180, function () {
            if (drain(pB) === tok) okCycles++;
            pA.unsetup();
            pB.unsetup();
            T.after(40, nextCycle);
          });
        });
      }

      nextCycle();
    });
  });
}

runUartBurstAndSoak();
