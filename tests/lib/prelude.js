// Shared Espruino JS test prelude (ES5-compatible, low JSVar overhead).
// Composed ahead of modular tests under tests/ by `espruino-test`, or exported
// into a single standalone script via `espruino-test export`.

var T = (function () {
  var name = "unnamed";
  var done = false;
  var overallTimer = null;
  var timers = [];
  var cleanups = [];
  var total = 0;
  var passed = 0;
  var failed = 0;
  var skipped = 0;

  function safe(fn) {
    try { fn(); } catch (e) {}
  }

  function info(key, value) {
    print("INFO " + key + "=" + value);
  }

  function metric(key, value) {
    print("METRIC " + key + "=" + value);
  }

  function pass(check, extra) {
    total++;
    passed++;
    print("PASS " + check + (extra ? " " + extra : ""));
  }

  function fail(check, extra) {
    total++;
    failed++;
    print("FAIL " + check + (extra ? " " + extra : ""));
  }

  function skip(reason, extra) {
    skipped++;
    print("SKIP " + reason + (extra ? " " + extra : ""));
  }

  function expectEq(check, actual, expected) {
    if (actual === expected) {
      pass(check, "got=" + JSON.stringify(actual));
    } else {
      fail(check, "got=" + JSON.stringify(actual) + " expected=" + JSON.stringify(expected));
    }
  }

  function expectTrue(check, cond, extra) {
    if (cond) pass(check, extra);
    else fail(check, extra);
  }

  function pin(nodeName) {
    if (typeof BENCH_TARGET === "undefined" || !BENCH_TARGET || !BENCH_TARGET.pins) return null;
    var pName = BENCH_TARGET.pins[nodeName];
    if (!pName) return null;
    try { return eval(pName); } catch (e) { return null; }
  }

  function device(key, fallback) {
    if (typeof BENCH_TARGET === "undefined" || !BENCH_TARGET || !BENCH_TARGET.devices) return fallback;
    var v = BENCH_TARGET.devices[key];
    return v === undefined ? fallback : v;
  }

  function port(deviceKey) {
    var pName = device(deviceKey, null);
    if (!pName) return null;
    try { return eval(pName); } catch (e) { return null; }
  }

  function onCleanup(fn) {
    cleanups.push(fn);
  }

  function after(ms, fn) {
    var id = setTimeout(fn, ms);
    timers.push(id);
    return id;
  }

  function finish() {
    if (done) return;
    done = true;
    if (overallTimer) clearTimeout(overallTimer);
    while (timers.length) {
      var id = timers.pop();
      safe(function () { clearTimeout(id); });
    }
    while (cleanups.length) {
      var fn = cleanups.pop();
      safe(fn);
    }
    safe(function () {
      if (typeof BENCH_SECRETS !== "undefined") delete global.BENCH_SECRETS;
    });
    metric("checks_total", total);
    metric("checks_passed", passed);
    metric("checks_failed", failed);
    if (skipped) metric("checks_skipped", skipped);
    echo(true);
    print("DONE=" + (failed ? "FAIL" : "PASS"));
  }

  function start(testName, timeoutMs) {
    name = testName;
    echo(false);
    print("TEST=" + name);
    print("TARGET=" + (process.env.BOARD || "UNKNOWN"));
    info("version", process.version || "UNKNOWN");
    info("git_commit", process.env.GIT_COMMIT || "UNKNOWN");
    if (typeof BENCH_TARGET !== "undefined" && BENCH_TARGET) {
      if (BENCH_TARGET.target) info("harness_target", BENCH_TARGET.target);
      if (BENCH_TARGET.mode) info("harness_mode", BENCH_TARGET.mode);
      if (BENCH_TARGET.selectors) info("selectors", BENCH_TARGET.selectors);
    }
    if (timeoutMs) {
      overallTimer = setTimeout(function () {
        fail("timeout", "ms=" + timeoutMs);
        finish();
      }, timeoutMs);
    }
  }

  return {
    start: start,
    info: info,
    metric: metric,
    pass: pass,
    fail: fail,
    skip: skip,
    expectEq: expectEq,
    expectTrue: expectTrue,
    pin: pin,
    device: device,
    port: port,
    onCleanup: onCleanup,
    after: after,
    finish: finish
  };
})();
