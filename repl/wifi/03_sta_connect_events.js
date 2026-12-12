// Standalone Web IDE / REPL test: STA connect/disconnect lifecycle and events.
// Demonstrates each stage of a full STA connection and teardown:
//   1. `associated` event   - 802.11 link established (BSSID mac/len=17, channel).
//   2. `connected` event    - DHCP IP/netmask/gw assigned.
//   3. `connect` callback   - `err=null`, `info`, `this===global`, plus `getIP()`,
//                             `getStatus()`, and masked `getDetails()`.
//   4. `disconnected` event - AP disassociation (BSSID mac/len=17, reason, msg).
//   5. `disconnect` cb      - `argc=0`, `this===global`.
//
// Expected event order:
//   associated -> connected -> connect_cb -> disconnected -> disconnect_cb
// (Note: current upstream master fires `disconnect_cb` twice — once
// synchronously on call and again on `STA_DISCONNECTED` — see issue #2779.)
//
// Replace SSID and PASSWORD before pasting into the Web IDE.

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var wifi = require("Wifi");
var order = [];

function maskDetails(d) {
  var out = {};
  for (var k in d) out[k] = (k === "password" && d[k]) ? "***" : d[k];
  return out;
}

wifi.on("associated", function (d) {
  order.push("associated");
  print("EVENT associated mac=" + JSON.stringify(d.mac) + " len=" + d.mac.length +
        " ch=" + d.channel + " (" + typeof d.channel + ")");
});
wifi.on("connected", function (d) {
  order.push("connected");
  print("EVENT connected ip=" + d.ip + " netmask=" + d.netmask + " gw=" + d.gw);
});
wifi.on("disconnected", function (d) {
  order.push("disconnected");
  print("EVENT disconnected mac=" + JSON.stringify(d.mac) + " len=" + d.mac.length +
        " reason=" + d.reason + " (" + typeof d.reason + ") msg=" + d.msg);
});

wifi.connect(SSID, { password: PASSWORD }, function (err, info) {
  order.push("connect_cb");
  print("CONNECT_CB err=" + JSON.stringify(err) + " this===global:" + (this === global) +
        " info=" + JSON.stringify(info));
  if (err) {
    wifi.removeAllListeners();
    print("DONE=FAIL");
    return;
  }
  print("getIP:", JSON.stringify(wifi.getIP()));
  print("getStatus:", JSON.stringify(wifi.getStatus()));
  print("getDetails:", JSON.stringify(maskDetails(wifi.getDetails())));

  wifi.disconnect(function () {
    order.push("disconnect_cb");
    print("DISCONNECT_CB argc=" + arguments.length + " this===global:" + (this === global));
  });

  setTimeout(function () {
    print("eventOrder=" + order.join(" -> "));
    wifi.removeAllListeners();
    print("DONE=PASS");
  }, 2500);
});
