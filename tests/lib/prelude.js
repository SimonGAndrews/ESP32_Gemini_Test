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
    onCleanup: onCleanup,
    after: after,
    finish: finish
  };
})();
