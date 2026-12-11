// @requires: wifi
// @timeout: 25
// @reset: reboot
// Sanity check for 2 serialized non-overlapping Wifi.ping("127.0.0.1") sessions
// (baseline marker for #2797).

function runPingLoopbackSanity() {
  T.start("wifi_ping_loopback_sanity", 25000);

  var wifi = require("Wifi");
  var totalReplies = 0;
  var badReplies = 0;
  var sessionTimer = null;

  T.onCleanup(function () {
    if (sessionTimer) { try { clearTimeout(sessionTimer); } catch (e) {} }
  });

  function runSession(sessionNum, onDone) {
    var count = 0;
    var done = false;
    sessionTimer = T.after(8000, function () {
      if (!done) {
        done = true;
        T.expectEq("session" + sessionNum + "_replies", count, 5);
        onDone();
      }
    });

    wifi.ping("127.0.0.1", function (r) {
      count++;
      totalReplies++;
      var ok = r && typeof r === "object" && typeof r.totalCount === "number";
      if (ok) {
        try {
          var s = JSON.stringify(r);
          if (!s || s.charAt(0) !== "{") ok = false;
        } catch (e) {
          ok = false;
        }
      }
      if (!ok) badReplies++;
      if (!done && count >= 5) {
        done = true;
        clearTimeout(sessionTimer);
        sessionTimer = null;
        T.expectEq("session" + sessionNum + "_replies", count, 5);
        T.after(1500, onDone);
      }
    });
  }

  runSession(1, function () {
    runSession(2, function () {
      T.metric("total_replies", totalReplies);
      T.expectEq("total_replies", totalReplies, 10);
      T.expectEq("bad_replies", badReplies, 0);
      T.finish();
    });
  });
}

runPingLoopbackSanity();
