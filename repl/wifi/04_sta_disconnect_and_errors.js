// Standalone Web IDE / REPL test: idle disconnect, wrong password,
// disconnect callback count/arity, and second connect/disconnect cycle.
// Replace SSID and PASSWORD before pasting into the Web IDE.

var SSID = "YOUR_SSID";
var PASSWORD = "YOUR_PASSWORD";
var WRONG_PASSWORD = "wrong_password_test";
var wifi = require("Wifi");

wifi.on("disconnected", function (d) {
  print("EVENT disconnected reason=" + d.reason + " msg=" + d.msg);
});

// Step A: disconnect while already disconnected
var idleCount = 0;
wifi.disconnect(function () {
  idleCount++;
  print("A) idle disconnect cb argc=" + arguments.length);
});

setTimeout(function () {
  print("A) idleCount=" + idleCount);

  // Step B: wrong password
  wifi.connect(SSID, { password: WRONG_PASSWORD }, function (err) {
    print("B) wrong password cb err=" + JSON.stringify(err) + " this===global:" + (this === global));

    // Step C: connect then disconnect (cycle 1)
    wifi.connect(SSID, { password: PASSWORD }, function (err1) {
      print("C) cycle1 connect err=" + JSON.stringify(err1));
      if (err1) { wifi.removeAllListeners(); print("DONE=FAIL"); return; }

      var c1Disc = 0;
      wifi.disconnect(function () {
        c1Disc++;
        print("C) cycle1 disconnect cb #" + c1Disc + " argc=" + arguments.length);
      });

      setTimeout(function () {
        print("C) cycle1 disconnect total=" + c1Disc + " status=" + wifi.getStatus().station);

        // Step D: second connect then disconnect (cycle 2)
        wifi.connect(SSID, { password: PASSWORD }, function (err2) {
          print("D) cycle2 connect err=" + JSON.stringify(err2));
          if (err2) { wifi.removeAllListeners(); print("DONE=FAIL"); return; }

          var c2Disc = 0;
          wifi.disconnect(function () {
            c2Disc++;
            print("D) cycle2 disconnect cb #" + c2Disc + " argc=" + arguments.length);
          });

          setTimeout(function () {
            print("D) cycle2 disconnect total=" + c2Disc + " status=" + JSON.stringify(wifi.getStatus()));
            wifi.removeAllListeners();
            print("DONE=PASS");
          }, 3500);
        });
      }, 2500);
    });
  });
}, 2000);
