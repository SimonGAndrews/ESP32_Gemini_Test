// @requires: wifi, wifi_secrets
// @timeout: 45
// @reset: reboot
// Verify STA connect failure with wrong password delivers error callback and valid
// disconnected event payload, then recovers on a subsequent valid connect.

function runStaWrongPassword() {
  T.start("wifi_sta_wrong_password", 45000);

  var wifi = require("Wifi");
  var cfg = (typeof BENCH_SECRETS !== "undefined" && BENCH_SECRETS && BENCH_SECRETS.wifi) ? BENCH_SECRETS.wifi : null;
  if (!cfg || !cfg.ssid || !cfg.password || !cfg.wrong_password) {
    T.fail("secrets_present", "BENCH_SECRETS.wifi incomplete");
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

  function isValidIpv4(s) {
    if (typeof s !== "string" || s === "0.0.0.0") return false;
    var parts = s.split(".");
    if (parts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      if (!parts[i].length || parts[i].length > 3) return false;
      for (var j = 0; j < parts[i].length; j++) {
        var c = parts[i].charAt(j);
        if (c < "0" || c > "9") return false;
      }
      var n = parseInt(parts[i], 10);
      if (isNaN(n) || n < 0 || n > 255) return false;
    }
    return true;
  }

  function safeVal(v) {
    if (typeof v !== "string") return typeof v + ":" + JSON.stringify(v);
    var out = "";
    var lim = v.length > 32 ? 32 : v.length;
    for (var i = 0; i < lim; i++) {
      var code = v.charCodeAt(i);
      if (code >= 32 && code <= 126) out += v.charAt(i);
      else out += "\\x" + ("0" + code.toString(16)).slice(-2);
    }
    return "len=" + v.length + " val=" + out;
  }

  function isSafeThis(ctx) {
    return ctx === global || ctx === undefined;
  }

  var discEvents = [];
  var wrongCbCount = 0;
  var recoverCbCount = 0;
  var phaseTimer = null;
  var doneWrongPhase = false;

  T.onCleanup(function () {
    if (phaseTimer) { try { clearTimeout(phaseTimer); } catch (e) {} }
    try { wifi.removeAllListeners(); } catch (e) {}
    try { wifi.disconnect(); } catch (e) {}
  });

  wifi.on("disconnected", function (d) { discEvents.push(d); });

  phaseTimer = T.after(22000, function () {
    if (!doneWrongPhase) {
      T.fail("wrong_password_cb_fired", "timeout_22000ms");
      T.finish();
    }
  });

  wifi.connect(cfg.ssid, { password: cfg.wrong_password }, function (err) {
    wrongCbCount++;
    if (wrongCbCount > 1) return;
    doneWrongPhase = true;
    if (phaseTimer) { clearTimeout(phaseTimer); phaseTimer = null; }

    T.expectTrue("wrong_password_cb_has_err", typeof err === "string" && err.length > 0, "err=" + safeVal(err));
    T.expectTrue("wrong_password_cb_this_safe", isSafeThis(this), "type=" + typeof this);
    T.expectTrue("wrong_password_disconnected_event", discEvents.length >= 1, "count=" + discEvents.length);
    if (discEvents.length >= 1) {
      var de = discEvents[discEvents.length - 1];
      T.expectTrue("wrong_password_ssid_match", de && de.ssid === cfg.ssid, "type=" + (de ? typeof de.ssid : "null"));
      T.expectTrue("wrong_password_mac_valid", de && isValidMac(de.mac), de ? safeVal(de.mac) : "no_event");
      T.expectTrue("wrong_password_reason_present", de && de.reason !== undefined && de.reason !== null, de ? ("val=" + de.reason) : "");
      T.expectTrue("wrong_password_msg_present", de && typeof de.msg === "string" && de.msg.length > 0, de ? ("msg=" + de.msg) : "");
    }

    phaseTimer = T.after(18000, function () {
      T.fail("recovery_connect_cb_fired", "timeout_18000ms");
      T.finish();
    });

    wifi.connect(cfg.ssid, { password: cfg.password }, function (recErr, recInfo) {
      recoverCbCount++;
      if (recoverCbCount > 1) return;
      if (phaseTimer) { clearTimeout(phaseTimer); phaseTimer = null; }

      T.expectEq("recovery_connect_err_null", recErr, null);
      T.expectTrue("recovery_ip_valid", recInfo && isValidIpv4(recInfo.ip), recInfo ? ("ip=" + recInfo.ip) : "no_info");
      T.expectEq("wrong_password_cb_once", wrongCbCount, 1);

      wifi.disconnect(function () {});
      T.after(1500, function () {
        T.finish();
      });
    });
  });
}

runStaWrongPassword();
