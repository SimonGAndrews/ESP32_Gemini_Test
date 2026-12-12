// Standalone Web IDE / REPL test: Wifi.ping() and Wifi.getHostByName().
// Replace SSID and PASSWORD before pasting into the Web IDE.

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var wifi = require("Wifi");

try {
  wifi.ping("not-an-ip", function () {});
  print("1) invalid ping target unexpectedly accepted");
} catch (e) {
  print("1) invalid ping rejected:", String(e));
}

var lbCount = 0;
wifi.ping("127.0.0.1", function (r) {
  print("2) loopback ping #" + (++lbCount) + ":", JSON.stringify(r));
});

setTimeout(function () {
  wifi.connect(SSID, { password: PASSWORD }, function (err, info) {
    print("3) connect err=" + JSON.stringify(err));
    if (err) { print("DONE=FAIL"); return; }

    wifi.getHostByName("127.0.0.1", function (ip1) {
      print("4) getHostByName('127.0.0.1'):", JSON.stringify(ip1));

      wifi.getHostByName("www.espruino.com", function (ip2) {
        print("5) getHostByName('www.espruino.com'):", JSON.stringify(ip2));

        wifi.getHostByName("invalid.invalid.local", function (ip3) {
          print("6) getHostByName('invalid.invalid.local'):", JSON.stringify(ip3));

          var gw = info && info.gw ? info.gw : wifi.getIP().gw;
          var gwCount = 0;
          wifi.ping(gw, function (r) {
            print("7) gateway ping #" + (++gwCount) + ":", JSON.stringify(r));
          });

          setTimeout(function () {
            wifi.disconnect();
            print("DONE=PASS");
          }, 3500);
        });
      });
    });
  });
}, 3500);
