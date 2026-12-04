// Minimal Web IDE reproducer for ESP32 OneWire search & DS18B20 CRC instability.
// Paste into Espruino Web IDE; adjust PIN for your OneWire bus (D13 on ESP32 V1).
var PIN = D13;
var ow = new OneWire(PIN);

function crc8(b) {
  var c = 0;
  for (var i = 0; i < b.length; i++) {
    var v = b[i];
    for (var j = 0; j < 8; j++) {
      var m = (c ^ v) & 1; c >>= 1; if (m) c ^= 0x8C; v >>= 1;
    }
  }
  return c;
}

var best = [], exact = 0;
for (var i = 0; i < 20; i++) {
  var r = ow.search().sort();
  if (r.length > best.length) best = r;
  if (r.join(",") === best.join(",") && best.length) exact++;
}
print("search exact:", exact + "/20", "roms:", best);

var ds = best.filter(function(a) { return a.substr(0, 2) === "28"; });
var ok = 0, fail = 0, n = 0;
function step() {
  if (n++ >= 5) { print("scratchpad crc ok:", ok, "fail:", fail); return; }
  ds.forEach(function(a) { ow.select(a); ow.write(0x44); });
  setTimeout(function() {
    ds.forEach(function(a) {
      ow.select(a); ow.write(0xBE);
      var p = ow.read(9);
      if (p.length === 9 && crc8(p) === 0) ok++; else fail++;
    });
    step();
  }, 800);
}
step();
