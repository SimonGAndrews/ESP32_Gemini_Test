// Minimal standalone Web IDE reproducer for upstream esp32_net_queue (#2797)
// Checks associated/disconnected MAC strings, callback `this` binding,
// disconnect callback arity, and idle Wifi.disconnect(cb) delivery.
// Replace SSID and PASSWORD before running in the Web IDE.

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var wifi = require("Wifi");

function checkThis(label, ctx) {
  var isGlobal = (ctx === global || ctx === undefined);
  print(label + " thisIsGlobal=" + isGlobal + (isGlobal ? "" : " keys=" + Object.keys(ctx).length));
}

wifi.on("associated", function (d) {
  print("EVENT associated mac=" + JSON.stringify(d.mac) + " len=" + d.mac.length + " chType=" + typeof d.channel);
});
wifi.on("connected", function (d) {
  print("EVENT connected ip=" + d.ip);
});
wifi.on("disconnected", function (d) {
  print("EVENT disconnected mac=" + JSON.stringify(d.mac) + " len=" + d.mac.length + " reason=" + JSON.stringify(d.reason));
});

wifi.disconnect(function () {
  print("IDLE_DISCONNECT_CB argc=" + arguments.length);
});

setTimeout(function () {
  wifi.connect(SSID, { password: PASSWORD }, function (err, info) {
    checkThis("CONNECT_CB", this);
    print("CONNECT_CB err=" + JSON.stringify(err) + " ip=" + (info && info.ip));
    if (!err) {
      wifi.disconnect(function () {
        checkThis("DISCONNECT_CB", this);
        print("DISCONNECT_CB argc=" + arguments.length + (arguments.length ? " arg0Type=" + typeof arguments[0] : ""));
      });
    }
  });
}, 2000);
