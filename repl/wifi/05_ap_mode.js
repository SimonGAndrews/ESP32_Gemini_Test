// Standalone Web IDE / REPL test: Wifi.startAP(), getAPIP(), getAPDetails(), stopAP().
// No external AP credentials required.

var wifi = require("Wifi");

function maskDetails(d) {
  var out = {};
  for (var k in d) out[k] = (k === "password" && d[k]) ? "***" : d[k];
  return out;
}

wifi.on("sta_joined", function (d) { print("EVENT sta_joined:", JSON.stringify(d)); });
wifi.on("sta_left", function (d) { print("EVENT sta_left:", JSON.stringify(d)); });

try {
  wifi.startAP("EspruinoBadAP", { password: "short", authMode: "wpa2" });
  print("1) short password unexpectedly accepted");
} catch (e) {
  print("1) short password rejected:", String(e));
}

wifi.startAP("EspruinoAPTest", { password: "testpass1234", authMode: "wpa2", channel: 6 }, function (err) {
  print("2) startAP cb err=" + JSON.stringify(err));
  print("3) getAPIP:", JSON.stringify(wifi.getAPIP()));
  print("4) getAPDetails:", JSON.stringify(maskDetails(wifi.getAPDetails())));
  print("5) getStatus (AP active):", JSON.stringify(wifi.getStatus()));

  wifi.stopAP(function () {
    setTimeout(function () {
      print("6) stopAP cb -> getStatus:", JSON.stringify(wifi.getStatus()));
      wifi.removeAllListeners();
      print("DONE=PASS");
    }, 500);
  });
});
