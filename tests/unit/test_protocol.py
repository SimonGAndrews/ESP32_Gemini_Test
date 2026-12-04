"""Unit tests for espruino_test.protocol and espruino_test.bundle."""

from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from espruino_test.bundle import bundle_test, compact_js
from espruino_test.protocol import parse_output


class ProtocolParserTests(unittest.TestCase):
    def test_parses_clean_pass_run(self) -> None:
        raw = """
        TEST=core_system_sanity
        TARGET=ESP32C3
        INFO version=2v29.500
        METRIC jsvars_free=2000
        PASS jsvars_available free=2000
        SKIP esp32_getstate not_esp32_target
        DONE=PASS
        """
        res = parse_output(raw)
        self.assertEqual(res.test_name, "core_system_sanity")
        self.assertEqual(res.target, "ESP32C3")
        self.assertEqual(res.info["version"], "2v29.500")
        self.assertEqual(res.metrics["jsvars_free"], "2000")
        self.assertEqual(res.passed_count, 1)
        self.assertEqual(res.failed_count, 0)
        self.assertEqual(res.skipped_count, 1)
        self.assertTrue(res.ok)

    def test_failure_marks_run_not_ok(self) -> None:
        raw = """
        TEST=sample
        FAIL check_a got=0 expected=1
        DONE=FAIL
        """
        res = parse_output(raw)
        self.assertEqual(res.failed_count, 1)
        self.assertFalse(res.ok)

    def test_panic_marks_run_not_ok_even_if_done_pass(self) -> None:
        raw = """
        TEST=sample
        PASS check_a
        Guru Meditation Error: Core  0 panic'ed (LoadProhibited).
        DONE=PASS
        """
        res = parse_output(raw)
        self.assertEqual(len(res.panic_lines), 1)
        self.assertFalse(res.ok)

    def test_missing_done_marks_run_not_ok(self) -> None:
        res = parse_output("TEST=sample\nPASS check_a\n")
        self.assertFalse(res.ok)

    def test_strips_leading_repl_prompt_from_structured_lines(self) -> None:
        raw = ">TEST=core_storage_lifecycle\n>PASS check_a\n>DONE=PASS\n"
        res = parse_output(raw)
        self.assertEqual(res.test_name, "core_storage_lifecycle")
        self.assertEqual(res.passed_count, 1)
        self.assertTrue(res.ok)


class BundleTests(unittest.TestCase):
    def test_bundles_prelude_target_and_body(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            prelude = root / "prelude.js"
            test_js = root / "sample.js"
            prelude.write_text("var T = {};\n", encoding="utf-8")
            test_js.write_text("T.start('sample');\n", encoding="utf-8")

            bundled = bundle_test(
                test_path=test_js,
                prelude_path=prelude,
                target_config={"board": "ESP32C3", "pins": {"LOOP_A": "D1"}},
            )
            self.assertIn("var BENCH_TARGET =", bundled)
            self.assertIn('"LOOP_A": "D1"', bundled)
            self.assertIn("var T = {};", bundled)
            self.assertIn("T.start('sample');", bundled)

    def test_compact_js_strips_full_line_comments_but_preserves_urls(self) -> None:
        src = """
        // Leading comment
        var url = "https://example.com/api";

          // Indented comment
        print(url);
        """
        compacted = compact_js(src)
        self.assertNotIn("Leading comment", compacted)
        self.assertNotIn("Indented comment", compacted)
        self.assertIn('var url = "https://example.com/api";', compacted)
        self.assertIn("print(url);", compacted)


if __name__ == "__main__":
    unittest.main()
