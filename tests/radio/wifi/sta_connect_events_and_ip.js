// @requires: wifi, wifi_secrets
// @timeout: 35
// @reset: reboot
// Verify STA connect, associated/connected/disconnected events, IP consistency,
// callback `this` binding, and disconnect callback arity/count without leaking secrets.

function runStaConnectEventsAndIp() {
  T.start("wifi_sta_connect_events_and_ip", 35000);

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

  function checkSafeThis(ctx) {
    if (ctx === global || ctx === undefined) return { ok: true, detail: "" };
    var detail = "type=" + typeof ctx;
    try {
      var keys = Object.keys(ctx);
      var shown = [];
      for (var i = 0; i < keys.length && i < 8; i++) {
        var k = keys[i];
        var s = "";
        for (var j = 0; j < k.length; j++) {
          var c = k.charCodeAt(j);
          s += (c >= 32 && c <= 126) ? k.charAt(j) : "?";
        }
        shown.push(s);
      }
      detail += " keys=" + shown.join(",");
    } catch (e) {}
    return { ok: false, detail: detail };
  }

  var heapStart = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : -1;
  var memStart = process.memory();
  T.metric("heap_start", heapStart);
  T.metric("jsvars_start", memStart.free);

  var assocEvents = [];
  var connEvents = [];
  var discEvents = [];
  var connectCbCount = 0;
  var disconnectCbCount = 0;
  var disconnectFirstArgc = -1;
  var disconnectFirstArg0 = undefined;
  var disconnectThisInfo = null;
  var disconnectWaitStarted = false;
  var disconnectTimer = null;
  var disconnectSettled = false;
  var connectTimer = null;
  var phase = "connecting";

  T.onCleanup(function () {
    if (connectTimer) { try { clearTimeout(connectTimer); } catch (e) {} }
    if (disconnectTimer) { try { clearTimeout(disconnectTimer); } catch (e) {} }
    try { wifi.removeAllListeners(); } catch (e) {}
    try { wifi.disconnect(); } catch (e) {}
  });

  function maybeScheduleFinish() {
    if (phase !== "disconnecting" || disconnectWaitStarted || disconnectSettled) return;
    if (disconnectCbCount >= 1 && discEvents.length >= 1) {
      disconnectWaitStarted = true;
      if (disconnectTimer) clearTimeout(disconnectTimer);
      disconnectTimer = T.after(1200, function () {
        disconnectSettled = true;
        finishChecks();
      });
    }
  }

  wifi.on("associated", function (d) { assocEvents.push(d); });
  wifi.on("connected", function (d) { connEvents.push(d); });
  wifi.on("disconnected", function (d) {
    discEvents.push(d);
    maybeScheduleFinish();
  });

  function finishChecks() {
    T.expectEq("connect_cb_count", connectCbCount, 1);
    T.expectEq("disconnect_cb_count", disconnectCbCount, 1);
    if (disconnectCbCount > 0) {
      var argcExtra = disconnectFirstArgc === 0 ? "argc=0" : ("argc=" + disconnectFirstArgc + " arg0=" + safeVal(disconnectFirstArg0));
      T.expectTrue("disconnect_cb_argc_zero", disconnectFirstArgc === 0, argcExtra);
      T.expectTrue("disconnect_cb_this_safe", disconnectThisInfo && disconnectThisInfo.ok, disconnectThisInfo ? disconnectThisInfo.detail : "");
    } else {
      T.fail("disconnect_cb_argc_zero", "callback_not_invoked");
      T.fail("disconnect_cb_this_safe", "callback_not_invoked");
    }

    T.expectTrue("disconnected_event_fired", discEvents.length >= 1, "count=" + discEvents.length);
    if (discEvents.length >= 1) {
      var de = discEvents[discEvents.length - 1];
      T.expectTrue("disconnected_ssid_match", de && de.ssid === cfg.ssid, "type=" + (de ? typeof de.ssid : "null"));
      T.expectTrue("disconnected_mac_valid", de && isValidMac(de.mac), de ? safeVal(de.mac) : "no_event");
      T.expectTrue("disconnected_reason_present", de && de.reason !== undefined && de.reason !== null, de ? ("type=" + typeof de.reason + " val=" + de.reason) : "");
      T.expectTrue("disconnected_msg_present", de && typeof de.msg === "string" && de.msg.length > 0, de ? ("msg=" + de.msg) : "");
      T.info("disconnected_reason_type", de ? typeof de.reason : "none");
    }

    var heapEnd = (typeof ESP32 !== "undefined" && ESP32.getState) ? ESP32.getState().freeHeap : -1;
    var memEnd = process.memory();
    T.metric("heap_end", heapEnd);
    if (heapStart >= 0 && heapEnd >= 0) T.metric("heap_delta", heapEnd - heapStart);
    T.metric("jsvars_end", memEnd.free);
    T.finish();
  }

  connectTimer = T.after(20000, function () {
    if (phase === "connecting") {
      T.fail("connect_cb_fired", "timeout_20000ms");
      T.finish();
    }
  });

  wifi.connect(cfg.ssid, { password: cfg.password }, function (err, info) {
    connectCbCount++;
    if (connectCbCount > 1) return;
    if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
    phase = "connected";

    var thisInfo = checkSafeThis(this);
    T.expectEq("connect_err_null", err, null);
    T.expectTrue("connect_cb_this_safe", thisInfo.ok, thisInfo.detail);

    if (err !== null) {
      T.finish();
      return;
    }

    T.expectTrue("associated_event_fired", assocEvents.length >= 1, "count=" + assocEvents.length);
    if (assocEvents.length >= 1) {
      var ae = assocEvents[0];
      T.expectTrue("associated_ssid_match", ae && ae.ssid === cfg.ssid, "type=" + (ae ? typeof ae.ssid : "null"));
      T.expectTrue("associated_mac_valid", ae && isValidMac(ae.mac), ae ? safeVal(ae.mac) : "no_event");
      T.info("associated_channel", ae ? String(ae.channel) : "none");
      T.info("associated_channel_type", ae ? typeof ae.channel : "none");
    }

    T.expectTrue("connected_event_fired", connEvents.length >= 1, "count=" + connEvents.length);
    var ce = connEvents.length >= 1 ? connEvents[0] : null;
    if (ce) {
      T.expectTrue("connected_ip_valid", isValidIpv4(ce.ip), "ip=" + ce.ip);
      T.expectTrue("connected_netmask_valid", isValidIpv4(ce.netmask), "netmask=" + ce.netmask);
      T.expectTrue("connected_gw_valid", isValidIpv4(ce.gw), "gw=" + ce.gw);
    }

    var ipObj = wifi.getIP();
    var statusObj = wifi.getStatus();
    T.expectTrue("connect_info_ip_valid", info && isValidIpv4(info.ip), info ? ("ip=" + info.ip) : "no_info");
    if (ce && info) {
      T.expectEq("connect_info_matches_event_ip", info.ip, ce.ip);
    }
    T.expectEq("getip_matches_info_ip", ipObj ? ipObj.ip : null, info ? info.ip : null);
    T.expectEq("status_station_connected", statusObj ? statusObj.station : null, "connected");

    phase = "disconnecting";
    disconnectTimer = T.after(8000, function () {
      if (!disconnectSettled) {
        disconnectSettled = true;
        finishChecks();
      }
    });

    wifi.disconnect(function () {
      disconnectCbCount++;
      if (disconnectCbCount === 1) {
        disconnectFirstArgc = arguments.length;
        disconnectFirstArg0 = arguments.length > 0 ? arguments[0] : undefined;
        disconnectThisInfo = checkSafeThis(this);
        maybeScheduleFinish();
      }
    });
  });
}

runStaConnectEventsAndIp();
