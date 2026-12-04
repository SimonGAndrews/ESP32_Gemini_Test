// @requires: bare
// @timeout: 8
// @reset: soft
// Core Storage lifecycle test: write, read, list, CRC32, and clean erase.

function runStorageTest() {
  T.start("core_storage_lifecycle", 6000);

  var st;
  try {
    st = require("Storage");
  } catch (e) {
    T.skip("storage_module", "unavailable");
    T.finish();
    return;
  }

  var fname = "__espr_core_test";
  var payload = "Espruino-Storage-Check-0123456789-abcdef";
  T.onCleanup(function () {
    try { st.erase(fname); } catch (e) {}
  });

  st.erase(fname);
  var wrote = st.write(fname, payload);
  T.expectEq("storage_write_ok", wrote, true);

  var readBack = st.read(fname);
  T.expectEq("storage_read_matches", readBack, payload);
  T.expectEq("storage_read_length", readBack ? readBack.length : -1, payload.length);

  var listed = st.list().indexOf(fname) >= 0;
  T.expectEq("storage_listed", listed, true);

  if (typeof E !== "undefined" && E.CRC32) {
    T.expectEq("storage_crc32_matches", E.CRC32(readBack), E.CRC32(payload));
  } else {
    T.skip("crc32_check", "no_E_CRC32");
  }

  st.erase(fname);
  T.expectEq("storage_erased_read_undefined", st.read(fname), undefined);
  T.expectEq("storage_erased_not_listed", st.list().indexOf(fname), -1);

  if (typeof ESP32 !== "undefined" && ESP32.getState) {
    T.metric("native_free_heap", ESP32.getState().freeHeap);
  }
  T.finish();
}

runStorageTest();
