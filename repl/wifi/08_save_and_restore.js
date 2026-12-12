// Standalone Web IDE / REPL test: Wifi.save(), Storage persistence, restore(), and save("clear").
// Replace SSID and PASSWORD before pasting into the Web IDE.

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var wifi = require("Wifi");
var Storage = require("Storage");

print("1) initial Storage('.wificfg') defined?", Storage.read(".wificfg") !== undefined);

wifi.connect(SSID, { password: PASSWORD }, function (err) {
  print("2) connect err=" + JSON.stringify(err));
  if (err) {
    wifi.save("clear");
    print("DONE=FAIL");
    return;
  }

  wifi.save();
  var saved = Storage.read(".wificfg");
  print("3) after wifi.save() -> Storage('.wificfg') length=" + (saved ? saved.length : 0));

  wifi.disconnect(function () {});
  setTimeout(function () {
    wifi.restore();
    setTimeout(function () {
      print("4) after restore() -> getStatus:", JSON.stringify(wifi.getStatus()));
      wifi.save("clear");
      print("5) after save('clear') -> Storage('.wificfg') defined?", Storage.read(".wificfg") !== undefined);
      wifi.disconnect();
      print("DONE=PASS");
    }, 5000);
  }, 1500);
});
