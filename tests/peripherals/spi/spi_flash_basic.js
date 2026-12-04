// @requires: spi, spi_flash
// @timeout: 6
// @reset: soft
// Block 4 SPI flash extension test: reads W25xxx JEDEC ID and status register
// on SPI_CS_FLASH and verifies shared-bus CS isolation with MCP3008.

function runSpiFlashBasic() {
  T.start("spi_flash_basic", 5000);

  var spi = T.port("SPI_PORT");
  var sck = T.pin("SPI_SCK");
  var miso = T.pin("SPI_MISO");
  var mosi = T.pin("SPI_MOSI");
  var csFlash = T.pin("SPI_CS_FLASH");
  var csAdc = T.pin("SPI_CS_ADC");
  var expectMfr = T.device("FLASH_MFR_ID", 0xEF);

  if (!spi || !sck || !miso || !mosi || !csFlash) {
    T.fail("pin_resolve", "missing SPI or SPI_CS_FLASH pins in BENCH_TARGET");
    T.finish();
    return;
  }

  T.onCleanup(function () {
    digitalWrite(csFlash, 1);
    if (csAdc) digitalWrite(csAdc, 1);
  });

  pinMode(csFlash, "output");
  digitalWrite(csFlash, 1);
  if (csAdc) {
    pinMode(csAdc, "output");
    digitalWrite(csAdc, 1);
  }

  spi.setup({ sck: sck, miso: miso, mosi: mosi, baud: 1000000, mode: 0 });

  // Wake flash from power-down (0xAB) just in case, then read JEDEC ID (0x9F)
  spi.send([0xAB], csFlash);
  var jedec = spi.send([0x9F, 0x00, 0x00, 0x00], csFlash);
  var mfr = jedec[1];
  var memType = jedec[2];
  var capacity = jedec[3];
  T.metric("flash_jedec_hex",
    mfr.toString(16) + ":" + memType.toString(16) + ":" + capacity.toString(16));

  T.expectEq("flash_mfr_id", mfr, expectMfr);
  T.expectTrue("flash_memtype_nonzero", memType !== 0x00 && memType !== 0xFF, "got=0x" + memType.toString(16));
  T.expectTrue("flash_capacity_nonzero", capacity !== 0x00 && capacity !== 0xFF, "got=0x" + capacity.toString(16));

  // Read Status Register-1 (0x05): expect not busy (bit 0 == 0)
  var sr1 = spi.send([0x05, 0x00], csFlash)[1];
  T.metric("flash_sr1", "0x" + sr1.toString(16));
  T.expectEq("flash_not_busy", sr1 & 1, 0);

  // Repeat JEDEC read after an MCP3008 transaction to prove shared-bus CS isolation
  if (csAdc) {
    spi.send([0x01, 0x80, 0x00], csAdc);
    var jedec2 = spi.send([0x9F, 0x00, 0x00, 0x00], csFlash);
    T.expectEq("flash_jedec_stable_after_adc",
      jedec2[1] === mfr && jedec2[2] === memType && jedec2[3] === capacity, true);
  }

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runSpiFlashBasic();
