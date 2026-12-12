// Standalone Web IDE / REPL test: Wifi.scan() active/passive & overlap check.
// No AP credentials required.

var wifi = require("Wifi");

function showScan(label, aps) {
  print(label + " count=" + aps.length);
  for (var i = 0; i < aps.length; i++) {
    var a = aps[i];
    print("  [" + i + "] mac=" + a.mac + " ch=" + a.channel +
          " rssi=" + a.rssi + " auth=" + a.authMode +
          " hidden=" + a.isHidden + " ssid=" + JSON.stringify(a.ssid));
  }
}

wifi.scan(function (aps) {
  showScan("1) active scan", aps);
  wifi.scan(function (pAps) {
    showScan("3) passive scan", pAps);
    print("DONE=PASS");
  }, { passive: true });
});

try {
  wifi.scan(function () {});
  print("2) overlap scan: unexpectedly accepted");
} catch (e) {
  print("2) overlap scan rejected:", String(e));
}
