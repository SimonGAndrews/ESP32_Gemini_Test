// @requires: i2c
// @timeout: 6
// @reset: soft
// Block 3 I2C MCP23008 test: register R/W, GP0 -> I2C_FB digital feedback,
// and GP1 -> GP2 expander loopback.

function runI2cMcp23008Registers() {
  T.start("i2c_mcp23008_registers", 5000);

  var i2c = T.port("I2C_PORT");
  var sda = T.pin("I2C_SDA");
  var scl = T.pin("I2C_SCL");
  var fbPin = T.pin("I2C_FB");
  var addr = T.device("MCP23008_ADDR", 0x20);

  if (!i2c || !sda || !scl || !fbPin) {
    T.fail("pin_resolve", "missing I2C_PORT/SDA/SCL/FB in BENCH_TARGET");
    T.finish();
    return;
  }

  function wr(reg, val) {
    i2c.writeTo(addr, [reg, val]);
  }
  function rd(reg) {
    i2c.writeTo(addr, [reg]);
    return i2c.readFrom(addr, 1)[0];
  }

  T.onCleanup(function () {
    try { wr(0x00, 0xFF); } catch (e) {}
    try { wr(0x02, 0x00); } catch (e) {}
    try { wr(0x09, 0x00); } catch (e) {}
    pinMode(fbPin, "input");
  });

  try {
    i2c.setup({ sda: sda, scl: scl, bitrate: 100000 });
    pinMode(fbPin, "input");

    // GP0=output (to I2C_FB), GP1=output (to GP2), GP2..GP7=inputs -> IODIR=0xFC
    wr(0x02, 0x00); // disable interrupts
    wr(0x05, 0x00); // IOCON default
    wr(0x06, 0x00); // pull-ups off
    wr(0x00, 0xFC);
    T.expectEq("mcp23008_iodir_readback", rd(0x00), 0xFC);

    // Test GP0 -> I2C_FB low and high
    wr(0x09, 0x00);
    T.expectEq("mcp23008_gp0_fb_low", digitalRead(fbPin), 0);
    wr(0x09, 0x01);
    T.expectEq("mcp23008_gp0_fb_high", digitalRead(fbPin), 1);

    // Test GP1 -> GP2 loopback low and high
    wr(0x09, 0x00);
    T.expectEq("mcp23008_gp1_to_gp2_low", (rd(0x09) >> 2) & 1, 0);
    wr(0x09, 0x02);
    T.expectEq("mcp23008_gp1_to_gp2_high", (rd(0x09) >> 2) & 1, 1);

    // Test both GP0 and GP1 high simultaneously
    wr(0x09, 0x03);
    T.expectEq("mcp23008_both_fb_high", digitalRead(fbPin), 1);
    T.expectEq("mcp23008_both_gp2_high", (rd(0x09) >> 2) & 1, 1);
    T.expectEq("mcp23008_olat_readback", rd(0x0A) & 0x03, 0x03);
  } catch (e) {
    T.fail("i2c_exception", "" + e);
  }

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runI2cMcp23008Registers();
