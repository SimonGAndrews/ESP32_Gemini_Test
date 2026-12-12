// Standalone Web IDE / REPL test: Wifi status, details, hostname, and config.
// No AP credentials required.

var wifi = require("Wifi");

function maskDetails(d) {
  var out = {};
  for (var k in d) out[k] = (k === "password" && d[k]) ? "***" : d[k];
  return out;
}

print("1) initial getStatus:", JSON.stringify(wifi.getStatus()));
print("2) initial getIP:", JSON.stringify(wifi.getIP()));
print("3) initial getDetails:", JSON.stringify(maskDetails(wifi.getDetails())));
print("4) initial getHostname:", JSON.stringify(wifi.getHostname()));

wifi.setConfig({ powersave: "none" });
print("5) powersave=none ->", wifi.getStatus().powersave);
wifi.setConfig({ powersave: "max" });
print("6) powersave=max  ->", wifi.getStatus().powersave);
wifi.setConfig({ powersave: "min" });
print("7) powersave=min  ->", wifi.getStatus().powersave);

wifi.setHostname("esp32-repl-test", function () {
  print("8) setHostname cb -> getHostname:", JSON.stringify(wifi.getHostname()));
  print("DONE=PASS");
});
