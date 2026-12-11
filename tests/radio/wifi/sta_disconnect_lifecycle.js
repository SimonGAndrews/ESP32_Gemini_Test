// @requires: wifi, wifi_secrets
// @timeout: 55
// @reset: reboot
// Verify Wifi.disconnect(cb) lifecycle across: (1) already-disconnected state,
// (2) first connect -> disconnect (exactly-once, 0 args), (3) second connect -> disconnect.

function runStaDisconnectLifecycle() {
  T.start("wifi_sta_disconnect_lifecycle", 55000);

  var wifi = require("Wifi");
  var cfg = (typeof BENCH_SECRETS !== "undefined" && BENCH_SECRETS && BENCH_SECRETS.wifi) ? BENCH_SECRETS.wifi : null;
  if (!cfg || !cfg.ssid || !cfg.password) {
    T.fail("secrets_present", "BENCH_SECRETS.wifi missing");
    T.finish();
    return;
  }

  var idleCbCount = 0;
  var stepTimer = null;

  T.onCleanup(function () {
    if (stepTimer) { try { clearTimeout(stepTimer); } catch (e) {} }
    try { wifi.removeAllListeners(); } catch (e) {}
    try { wifi.disconnect(); } catch (e) {}
  });

  function runConnectedCycle(cycleNum, onDone) {
    var connCount = 0;
    var discCount = 0;
    var discArgc = -1;
    var discThisSafe = false;
    var doneConn = false;

    stepTimer = T.after(18000, function () {
      if (!doneConn) {
        T.fail("cycle" + cycleNum + "_connect", "timeout_18000ms");
        T.finish();
      }
    });

    wifi.connect(cfg.ssid, { password: cfg.password }, function (err) {
      connCount++;
      if (connCount > 1) return;
      doneConn = true;
      if (stepTimer) { clearTimeout(stepTimer); stepTimer = null; }
      T.expectEq("cycle" + cycleNum + "_connect_err_null", err, null);
      if (err !== null) {
        T.finish();
        return;
      }

      var idleBeforeDisc = idleCbCount;
      var discEvtCount = 0;
      var waitDone = false;
      var settleStarted = false;
      var waitTimer = null;

      function completeDiscCycle() {
        if (waitDone) return;
        waitDone = true;
        if (waitTimer) { clearTimeout(waitTimer); waitTimer = null; }
        wifi.removeAllListeners("disconnected");
        T.expectEq("cycle" + cycleNum + "_disconnect_cb_count", discCount, 1);
        T.expectEq("cycle" + cycleNum + "_disconnect_argc_zero", discArgc, 0);
        T.expectTrue("cycle" + cycleNum + "_disconnect_this_safe", discThisSafe, "");
        T.expectEq("cycle" + cycleNum + "_idle_cb_not_late_fired", idleCbCount, idleBeforeDisc);
        onDone();
      }

      function maybeSettleDisc() {
        if (waitDone || settleStarted) return;
        if (discCount >= 1 && discEvtCount >= 1) {
          settleStarted = true;
          if (waitTimer) clearTimeout(waitTimer);
          waitTimer = T.after(1200, completeDiscCycle);
        }
      }

      wifi.removeAllListeners("disconnected");
      wifi.on("disconnected", function () {
        discEvtCount++;
        maybeSettleDisc();
      });

      waitTimer = T.after(8000, completeDiscCycle);

      wifi.disconnect(function () {
        discCount++;
        if (discCount === 1) {
          discArgc = arguments.length;
          discThisSafe = (this === global || this === undefined);
          maybeSettleDisc();
        }
      });
    });
  }

  // Phase 1: disconnect when already disconnected
  wifi.disconnect(function () {
    idleCbCount++;
  });

  stepTimer = T.after(3000, function () {
    T.expectEq("idle_disconnect_cb_count", idleCbCount, 1);
    runConnectedCycle(1, function () {
      runConnectedCycle(2, function () {
        T.finish();
      });
    });
  });
}

runStaDisconnectLifecycle();
