// Minimal Web IDE reproducer for non-PSRAM ESP32 GPIO17 (D17) SPICLK_out leak.
// Paste into Espruino Web IDE on a freshly booted/reset classic ESP32.
function reg17() {
  var iomux = peek32(0x3FF4907C);
  var func = peek32(0x3FF44574);
  var en = (peek32(0x3FF44020) >>> 17) & 1;
  return {
    iomux: "0x" + iomux.toString(16),
    func17: "0x" + func.toString(16),
    sig: func & 0x1ff,
    en17: en
  };
}

print("board:", process.env.BOARD, process.version, process.env.GIT_COMMIT);
var before = reg17();
print("before D17 touch:", JSON.stringify(before));
if (before.sig === 0 && before.en17 === 1) {
  print("LEAK DETECTED: GPIO17 is driving SPICLK_out (80MHz)");
}

pinMode(D17, "input");
var after = reg17();
print("after pinMode(D17,'input'):", JSON.stringify(after));
