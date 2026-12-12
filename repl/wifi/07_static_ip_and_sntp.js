// Standalone Web IDE / REPL test: Wifi.setAPIP(), Wifi.setIP(), and Wifi.setSNTP().
// No AP credentials required (note: setIP disables DHCP until reboot).

var wifi = require("Wifi");

try {
  wifi.setSNTP("pool.ntp.org", 0);
  print("1) numeric tz unexpectedly accepted");
} catch (e) {
  print("1) numeric tz rejected:", String(e));
}

wifi.setSNTP("pool.ntp.org", "UTC0");
print("2) setSNTP('pool.ntp.org', 'UTC0'): ok");

wifi.setAPIP({ ip: "192.168.5.1", gw: "192.168.5.1", netmask: "255.255.255.0" }, function (err) {
  print("3) setAPIP err=" + JSON.stringify(err) + " getAPIP=" + JSON.stringify(wifi.getAPIP()));

  wifi.setIP({ ip: "192.168.50.222", gw: "192.168.50.1", netmask: "255.255.255.0" }, function (err2) {
    print("4) setIP err=" + JSON.stringify(err2) + " getIP=" + JSON.stringify(wifi.getIP()));
    print("DONE=PASS");
  });
});
