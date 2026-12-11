// @requires: wifi, wifi_secrets
// @timeout: 90
// @reset: reboot
// Stress repeated STA connect/disconnect cycles alongside concurrent JS timer/allocation load
// to exercise sys_evt vs espruinoTask interaction and ioBuffer stability.

function runStaReconnectStress() {
  T.start("wifi_sta_reconnect_stress", 90000);

  var wifi = require("Wifi");
  var cfg = (typeof BENCH_SECRETS !== "undefined" && BENCH_SECRETS && BENCH_SECRETS.wifi) ? BENCH_SECRETS.wifi : null;
  if (!cfg || !cfg.ssid || !cfg.password) {
    T.fail("secrets_present", "BENCH_SECRETS.wifi missing");
    T.finish();
    return;
  }

  function isHexChar(c) {
    return (c >= "0" && c <= "9") || (c >= "a" && c <= "f") || (c >= "A" && c <= "F");
  }

  function isValidMac(s) {
    if (typeof s !== "string" || s.length !== 17) return false;
    for (var i = 0; i < 17; i++) {
      var ch = s.charAt(i);
      if ((i % 3) === 2) {
        if (ch !== ":") return false;
      } else if (!isHexChar(ch)) {
        return false;
      }
    }
    return true;
  }

  var TOTAL_CYCLES = 4;
  var heapStart = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : -1;
  var memStart = process.memory();
  T.metric("heap_start", heapStart);
  T.metric("jsvars_start", memStart.free);

  var cyclesCompleted = 0;
  var connectCbTotal = 0;
  var disconnectCbTotal = 0;
  var badMacs = 0;
  var discArgErrors = 0;
  var churnCount = 0;
  var cycleTimer = null;

  var loadInterval = setInterval(function () {
    churnCount++;
    var tmp = JSON.stringify({ n: churnCount, arr: [1, 2, 3, 4], s: "load" });
    if (!tmp.length) badMacs++;
  }, 25);

  T.onCleanup(function () {
    if (loadInterval) { try { clearInterval(loadInterval); } catch (e) {} }
    if (cycleTimer) { try { clearTimeout(cycleTimer); } catch (e) {} }
    try { wifi.removeAllListeners(); } catch (e) {}
    try { wifi.disconnect(); } catch (e) {}
  });

  var discEvtHook = null;

  wifi.on("associated", function (d) {
    if (!d || !isValidMac(d.mac)) badMacs++;
  });
  wifi.on("disconnected", function (d) {
    if (!d || !isValidMac(d.mac)) badMacs++;
    if (discEvtHook) discEvtHook();
  });

  function finishStress() {
    if (loadInterval) { clearInterval(loadInterval); loadInterval = null; }
    var heapEnd = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : -1;
    var memEnd = process.memory();
    T.metric("churn_ticks", churnCount);
    T.metric("cycles_completed", cyclesCompleted);
    T.metric("heap_end", heapEnd);
    if (heapStart >= 0 && heapEnd >= 0) T.metric("heap_delta", heapEnd - heapStart);
    T.metric("jsvars_end", memEnd.free);

    T.expectEq("cycles_completed", cyclesCompleted, TOTAL_CYCLES);
    T.expectEq("all_macs_valid", badMacs, 0);
    T.expectEq("all_connect_cbs_once", connectCbTotal, TOTAL_CYCLES);
    T.expectEq("all_disconnect_cbs_once", disconnectCbTotal, TOTAL_CYCLES);
    T.expectEq("disconnect_args_zero", discArgErrors, 0);
    T.finish();
  }

  function runCycle(idx) {
    if (idx >= TOTAL_CYCLES) {
      finishStress();
      return;
    }
    var cCount = 0;
    var dCount = 0;
    var connDone = false;

    cycleTimer = T.after(18000, function () {
      if (!connDone) {
        T.fail("cycle_" + (idx + 1) + "_connect", "timeout");
        finishStress();
      }
    });

    wifi.connect(cfg.ssid, { password: cfg.password }, function (err) {
      cCount++;
      connectCbTotal++;
      if (cCount > 1) return;
      connDone = true;
      if (cycleTimer) { clearTimeout(cycleTimer); cycleTimer = null; }

      if (err !== null) {
        T.fail("cycle_" + (idx + 1) + "_connect", "err=" + err);
        finishStress();
        return;
      }

      var discDone = false;
      var discEvtSeen = false;
      var settleStarted = false;

      function maybeNextCycle() {
        if (discDone || settleStarted) return;
        if (dCount >= 1 && discEvtSeen) {
          settleStarted = true;
          if (cycleTimer) clearTimeout(cycleTimer);
          cycleTimer = T.after(400, function () {
            discDone = true;
            discEvtHook = null;
            cyclesCompleted++;
            runCycle(idx + 1);
          });
        }
      }

      discEvtHook = function () {
        discEvtSeen = true;
        maybeNextCycle();
      };

      cycleTimer = T.after(8000, function () {
        if (!discDone) {
          discEvtHook = null;
          T.fail("cycle_" + (idx + 1) + "_disconnect", "timeout");
          finishStress();
        }
      });

      wifi.disconnect(function () {
        dCount++;
        disconnectCbTotal++;
        if (arguments.length !== 0) discArgErrors++;
        maybeNextCycle();
      });
    });
  }

  runCycle(0);
}

runStaReconnectStress();
