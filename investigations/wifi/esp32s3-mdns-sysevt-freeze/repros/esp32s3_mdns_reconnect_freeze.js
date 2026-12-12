/*
 * Standalone Web IDE Reproducer: ESP32S3 Cycle-2 sys_evt Freeze via startMDNS()
 * Investigation: WIFI-002 (investigations/wifi/esp32s3-mdns-sysevt-freeze/)
 *
 * Instructions:
 * 1. Run E.reboot() first so C static mdns_started starts false, then reconnect Web IDE.
 * 2. Replace YOUR_SSID and YOUR_PASSWORD below and paste into Espruino Web IDE.
 * 3. Toggle CLEAR_HOST_ON_C1:
 *    - false (default): leaves hostname="espressif". On ESP32S3, Cycle 1 completes,
 *      Cycle 2 calls startMDNS() with mdns_started=true inside sys_evt and freezes
 *      sys_evt (station stays "connected" with bssid="00:00:00:00:00:00",
 *      STA_DISCONNECTED never fires, and wifi.scan() times out) -> DONE=FAIL.
 *    - true: calls wifi.setHostname("") on Cycle 1 so Cycle 2 skips startMDNS()
 *      inside sys_evt. Cycle 2 disconnects cleanly and wifi.scan() completes -> DONE=PASS.
 */

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var CLEAR_HOST_ON_C1 = false;

var wifi = require("Wifi");
var activeTimer = null;
var finished = false;

function onAssociated() { print("EVT associated"); }
function onConnected(d) { print("EVT connected", d && d.ip); }
function onDisconnected(d) { print("EVT disconnected", d && d.reason, d && d.msg); }

wifi.on("associated", onAssociated);
wifi.on("connected", onConnected);
wifi.on("disconnected", onDisconnected);

function finish(ok, reason) {
  if (finished) return;
  finished = true;
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  wifi.removeListener("associated", onAssociated);
  wifi.removeListener("connected", onConnected);
  wifi.removeListener("disconnected", onDisconnected);
  if (reason) print("RESULT:", reason);
  print(ok ? "DONE=PASS" : "DONE=FAIL");
}

function runCycle(n, clearHost, next) {
  print("--- CYCLE", n, "---");
  var connectDone = false;
  activeTimer = setTimeout(function() {
    if (!connectDone) finish(false, "C" + n + " connect timeout");
  }, 15000);

  wifi.connect(SSID, { password: PASSWORD }, function(err) {
    if (finished || connectDone) return;
    connectDone = true;
    clearTimeout(activeTimer);
    activeTimer = null;
    print("C" + n + " connect err=" + err + " host=" + JSON.stringify(wifi.getHostname()));
    if (err) {
      finish(false, "C" + n + " connect failed: " + err);
      return;
    }
    activeTimer = setTimeout(function() {
      if (clearHost) {
        print("C" + n + " calling setHostname(\"\")...");
        wifi.setHostname("");
        print("C" + n + " after setHostname host=" + JSON.stringify(wifi.getHostname()));
      }
      print("C" + n + " calling disconnect...");
      wifi.disconnect(function() { print("C" + n + " disconnect cb"); });
      activeTimer = setTimeout(function() {
        var st = wifi.getStatus();
        print("C" + n + " after 2.5s:", JSON.stringify(st));
        if (st.station === "connected") {
          print("C" + n + " STUCK in station=connected with bssid=" + st.bssid);
        }
        next(st);
      }, 2500);
    }, 1000);
  });
}

print("INIT:", JSON.stringify(wifi.getStatus()), "host=" + JSON.stringify(wifi.getHostname()));
runCycle(1, CLEAR_HOST_ON_C1, function(st1) {
  if (st1.station === "connected") {
    finish(false, "C1 failed to disconnect (did you run E.reboot() first?)");
    return;
  }
  runCycle(2, false, function(st2) {
    print("Testing sys_evt via wifi.scan()...");
    var scanDone = false;
    activeTimer = setTimeout(function() {
      if (!scanDone) {
        finish(false, "wifi.scan() timed out (sys_evt frozen; C2 station=" + st2.station + ")");
      }
    }, 8000);
    wifi.scan(function(aps) {
      if (finished || scanDone) return;
      scanDone = true;
      clearTimeout(activeTimer);
      activeTimer = null;
      print("SCAN OK count=" + aps.length);
      if (st2.station === "connected") {
        finish(false, "C2 stayed connected despite scan completion");
      } else {
        finish(true, "C1, C2, and scan completed cleanly");
      }
    });
  });
});
