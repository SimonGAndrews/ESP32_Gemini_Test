// @requires: i2c, grove_i2c
// @timeout: 6
// @reset: soft
// Block 8 Grove I2C secondary MCP23008 test: verifies independent addressing
// and register isolation between onboard 0x20 and Grove 0x21 on shared I2C1.

function runI2cGroveSecondary() {
  T.start("i2c_grove_mcp23008_secondary", 5000);

  var i2c = T.port("I2C_PORT");
  var sda = T.pin("I2C_SDA");
  var scl = T.pin("I2C_SCL");
  var primaryAddr = T.device("MCP23008_ADDR", 0x20);
  var extAddr = T.device("GROVE_MCP23008_ADDR", 0x21);

  if (!i2c || !sda || !scl) {
    T.fail("pin_resolve", "missing I2C_PORT/SDA/SCL in BENCH_TARGET");
    T.finish();
    return;
  }

  function wr(addr, reg, val) {
    i2c.writeTo(addr, [reg, val]);
  }
  function rd(addr, reg) {
    i2c.writeTo(addr, [reg]);
    return i2c.readFrom(addr, 1)[0];
  }

  T.onCleanup(function () {
    try { wr(primaryAddr, 0x00, 0xFF); } catch (e) {}
    try { wr(extAddr, 0x00, 0xFF); } catch (e) {}
    try { wr(primaryAddr, 0x06, 0x00); } catch (e) {}
    try { wr(extAddr, 0x06, 0x00); } catch (e) {}
  });

  try {
    i2c.setup({ sda: sda, scl: scl, bitrate: 100000 });

    // Write distinct patterns to GPPU (pull-up register, safe while IODIR=0xFF inputs)
    wr(primaryAddr, 0x00, 0xFF);
    wr(extAddr, 0x00, 0xFF);
    wr(primaryAddr, 0x06, 0x55);
    wr(extAddr, 0x06, 0xAA);

    T.expectEq("primary_0x20_gppu", rd(primaryAddr, 0x06), 0x55);
    T.expectEq("grove_0x21_gppu", rd(extAddr, 0x06), 0xAA);

    // Swap patterns to prove neither device shadows the other
    wr(primaryAddr, 0x06, 0x33);
    wr(extAddr, 0x06, 0xCC);
    T.expectEq("primary_0x20_gppu_swapped", rd(primaryAddr, 0x06), 0x33);
    T.expectEq("grove_0x21_gppu_swapped", rd(extAddr, 0x06), 0xCC);
  } catch (e) {
    T.fail("i2c_grove_exception", "" + e);
  }

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runI2cGroveSecondary();
