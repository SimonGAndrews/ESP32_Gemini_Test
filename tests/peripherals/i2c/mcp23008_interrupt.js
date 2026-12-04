// @requires: i2c
// @timeout: 6
// @reset: soft
// Block 3 I2C MCP23008 interrupt test: GP1 -> GP2 change triggers active-low
// INT on I2C_INT observed by setWatch, then reading GPIO clears INT.

function runI2cMcp23008Interrupt() {
  T.start("i2c_mcp23008_interrupt", 5000);

  var i2c = T.port("I2C_PORT");
  var sda = T.pin("I2C_SDA");
  var scl = T.pin("I2C_SCL");
  var intPin = T.pin("I2C_INT");
  var addr = T.device("MCP23008_ADDR", 0x20);

  if (!i2c || !sda || !scl || !intPin) {
    T.fail("pin_resolve", "missing I2C_PORT/SDA/SCL/INT in BENCH_TARGET");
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

  var watchId = null;
  T.onCleanup(function () {
    if (watchId !== null) {
      try { clearWatch(watchId); } catch (e) {}
      watchId = null;
    }
    try { wr(0x02, 0x00); } catch (e) {}
    try { wr(0x00, 0xFF); } catch (e) {}
    try { rd(0x09); } catch (e) {}
    pinMode(intPin, "input");
  });

  try {
    i2c.setup({ sda: sda, scl: scl, bitrate: 100000 });
    pinMode(intPin, "input");

    // Push-pull active-low INT (IOCON=0x00), GP1=output, GP2=input (IODIR=0xFD)
    wr(0x02, 0x00); // disable INT while configuring
    wr(0x05, 0x00); // IOCON: push-pull active-low
    wr(0x04, 0x00); // INTCON: compare against previous pin value
    wr(0x00, 0xFD); // GP1 output, others input
    wr(0x09, 0x00); // drive GP1 low -> GP2 low
    rd(0x09);       // clear any pending interrupt
    wr(0x02, 0x04); // enable interrupt-on-change on GP2 (bit 2)
  } catch (e) {
    T.fail("i2c_setup", "" + e);
    T.finish();
    return;
  }

  T.expectEq("int_idle_high", digitalRead(intPin), 1);

  var fallingCount = 0;
  watchId = setWatch(function (e) {
    if (!e.state) fallingCount++;
  }, intPin, { repeat: true, edge: "falling", debounce: 0 });

  T.after(30, function () {
    try {
      wr(0x09, 0x02); // drive GP1 high -> GP2 rises -> INT asserts low
    } catch (e) {
      T.fail("i2c_trigger", "" + e);
      T.finish();
      return;
    }

    T.after(60, function () {
      try {
        var intAsserted = digitalRead(intPin);
        var intf = rd(0x07);
        var intcap = rd(0x08);
        var gpioAfterClear = rd(0x09);
        var intCleared = digitalRead(intPin);

        T.metric("int_falling_edges", fallingCount);
        T.expectEq("int_watch_fired", fallingCount, 1);
        T.expectEq("int_asserted_low", intAsserted, 0);
        T.expectEq("intf_gp2_bit_set", (intf >> 2) & 1, 1);
        T.expectEq("intcap_gp2_high", (intcap >> 2) & 1, 1);
        T.expectEq("gpio_gp2_high", (gpioAfterClear >> 2) & 1, 1);
        T.expectEq("int_cleared_high", intCleared, 1);
      } catch (e) {
        T.fail("i2c_verify", "" + e);
      }

      if (typeof ESP32 !== "undefined" && ESP32.getState) {
        T.metric("native_free_heap", ESP32.getState().freeHeap);
      }
      T.finish();
    });
  });
}

runI2cMcp23008Interrupt();
