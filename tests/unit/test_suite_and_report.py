"""Unit tests for espruino_test.orchestrator and espruino_test.report."""

from __future__ import annotations

import json
from pathlib import Path
import re
import tempfile
import unittest

from espruino_test.orchestrator import (
    discover_tests,
    load_target_mode,
    parse_test_spec,
    resolve_target_config_path,
    run_suite_on_session,
)
from espruino_test.report import (
    compare_suite_dicts,
    render_comparison_markdown,
    render_markdown_report,
)
from espruino_test.transport import ReplSession
from test_transport import FakeEspruinoStream


class SuiteAndReportTests(unittest.TestCase):
    def test_parse_test_spec_header_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "gpio_check.js"
            p.write_text(
                "// @requires: gpio, analog\n"
                "// @timeout: 12.5\n"
                "// @reset: reboot\n"
                "// @upload: storage\n"
                "T.start('gpio_check');\n",
                encoding="utf-8",
            )
            spec = parse_test_spec(p)
            self.assertEqual(spec.name, "gpio_check")
            self.assertEqual(spec.requires, ("gpio", "analog"))
            self.assertEqual(spec.timeout_s, 12.5)
            self.assertEqual(spec.reset, "reboot")
            self.assertEqual(spec.upload, "storage")

    def test_run_suite_filters_capabilities_and_recovers_after_panic(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            prelude = root / "prelude.js"
            prelude.write_text("var T = {};\n", encoding="utf-8")

            t_pass = root / "01_pass.js"
            t_pass.write_text("// @requires: bare\n// @timeout: 2\nRUN_PASS();\n", encoding="utf-8")

            t_skip = root / "02_needs_gpio.js"
            t_skip.write_text("// @requires: gpio\nRUN_GPIO();\n", encoding="utf-8")

            t_panic = root / "03_panic.js"
            t_panic.write_text("// @requires: bare\n// @timeout: 5\nRUN_PANIC();\n", encoding="utf-8")

            t_after = root / "04_after_panic.js"
            t_after.write_text("// @requires: bare\n// @timeout: 2\nRUN_AFTER();\n", encoding="utf-8")

            target_cfg = root / "s3.json"
            target_cfg.write_text(
                json.dumps(
                    {
                        "name": "esp32_s3",
                        "board_ids": ["ESP32S3"],
                        "default_mode": "bare",
                        "modes": {
                            "bare": {
                                "selectors": "none",
                                "capabilities": ["bare"],
                                "pins": {},
                            }
                        },
                    }
                ),
                encoding="utf-8",
            )

            def handler(stream: FakeEspruinoStream, data: bytes) -> None:
                text = data.decode("utf-8", "replace")
                if text.endswith("\x03\n") or "reset();" in text:
                    stream.feed("\r\n>")
                elif "__ESPR_JSON_" in text:
                    m = re.search(r"(__ESPR_JSON_\d+__=)", text)
                    assert m is not None
                    probe = {
                        "board": "ESP32S3",
                        "version": "2v29.548",
                        "git_commit": "f270e0e5c",
                        "jsvars_free": 3900,
                        "jsvars_total": 4095,
                        "free_heap": 113600,
                        "capabilities": {"wifi": True, "ble": True},
                    }
                    stream.feed(f"{m.group(1)}{json.dumps(probe)}\r\n>")
                elif "RUN_PASS();" in text:
                    stream.feed(
                        "TEST=01_pass\r\nMETRIC native_free_heap=113500\r\n"
                        "PASS ok\r\nDONE=PASS\r\n>"
                    )
                elif "RUN_PANIC();" in text:
                    stream.feed(
                        "TEST=03_panic\r\n"
                        "Guru Meditation Error: Core  0 panic'ed (LoadProhibited).\r\n"
                    )
                elif "RUN_AFTER();" in text:
                    stream.feed("TEST=04_after_panic\r\nPASS recovered\r\nDONE=PASS\r\n>")

            fake = FakeEspruinoStream(handler=handler)
            session = ReplSession(stream=fake, line_pace_s=0.0, drain_s=0.01)
            specs = discover_tests([root])
            # Exclude prelude.js which isn't under lib/
            specs = [s for s in specs if s.name != "prelude"]
            mode = load_target_mode(target_cfg)

            outcome = run_suite_on_session(
                session,
                "/dev/serial/by-path/fake",
                specs,
                prelude_path=prelude,
                target_mode=mode,
            )

            statuses = {r.name: r.status for r in outcome.results}
            self.assertEqual(statuses["01_pass"], "PASS")
            self.assertEqual(statuses["02_needs_gpio"], "SKIP")
            self.assertEqual(statuses["03_panic"], "PANIC")
            self.assertEqual(statuses["04_after_panic"], "PASS")
            self.assertFalse(outcome.ok)

            md = render_markdown_report(outcome)
            self.assertIn("ESP32S3", md)
            self.assertIn("Failure & Panic Details", md)
            self.assertIn("Guru Meditation Error", md)

    def test_compare_detects_fix_regression_and_heap_delta(self) -> None:
        base = {
            "board": {"board": "ESP32S3", "version": "2v29.500", "git_commit": "aaaa111", "free_heap": 110000},
            "results": [
                {"name": "t_a", "status": "FAIL", "elapsed_s": 1.0},
                {"name": "t_b", "status": "PASS", "elapsed_s": 1.2},
            ],
        }
        cand = {
            "board": {"board": "ESP32S3", "version": "2v29.501", "git_commit": "bbbb222", "free_heap": 112048},
            "results": [
                {"name": "t_a", "status": "PASS", "elapsed_s": 0.9},
                {"name": "t_b", "status": "PANIC", "elapsed_s": 0.5},
            ],
        }
        diff = compare_suite_dicts(base, cand)
        self.assertEqual(diff["fixes"], ["t_a"])
        self.assertEqual(diff["regressions"], ["t_b"])
        self.assertEqual(diff["heap_delta"], 2048)

        md = render_comparison_markdown(base, cand)
        self.assertIn("`FIXED`", md)
        self.assertIn("`REGRESSION`", md)
        self.assertIn("+2048", md)

    def test_v1_target_profiles_load_cleanly_with_pins_and_devices(self) -> None:
        esp32_base = load_target_mode(resolve_target_config_path("esp32_v1"), "baseline")
        self.assertIn("ESP32", esp32_base.board_ids)
        self.assertEqual(esp32_base.pins["GPIO_LOOP_A_OUT"], "D32")
        self.assertEqual(esp32_base.devices["I2C_PORT"], "I2C1")
        self.assertEqual(esp32_base.devices["MCP23008_ADDR"], 0x20)
        self.assertIn("SEL_D33=LOOP_A", esp32_base.selectors)

        esp32_uart = load_target_mode(resolve_target_config_path("esp32_v1"), "uart_crosslink")
        self.assertIn("uart_crosslink", esp32_uart.capabilities)
        self.assertEqual(esp32_uart.devices["UART_A_PORT"], "Serial2")
        self.assertEqual(esp32_uart.devices["UART_B_PORT"], "Serial3")

        c3_gpio = load_target_mode(resolve_target_config_path("esp32_c3_v1"), "gpio")
        self.assertIn("ESP32C3", c3_gpio.board_ids)
        self.assertEqual(c3_gpio.pins["GPIO_LOOP_A_OUT"], "D1")
        self.assertIn("LOOP_A_OUT", c3_gpio.selectors)

        c3_bus = load_target_mode(resolve_target_config_path("esp32_c3_v1"), "bus_spi_i2c")
        self.assertIn("i2c", c3_bus.capabilities)
        self.assertIn("spi", c3_bus.capabilities)
        self.assertEqual(c3_bus.pins["I2C_SDA"], "D1")
        self.assertEqual(c3_bus.pins["SPI_CS_ADC"], "D7")

        c3_ow = load_target_mode(resolve_target_config_path("esp32_c3_v1"), "onewire")
        self.assertEqual(c3_ow.pins["ONEWIRE_DQ"], "D0")
        self.assertIn("ONEWIRE_DQ", c3_ow.selectors)

    def test_wifi_secrets_capability_skip_and_echo_free_injection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            prelude = root / "prelude.js"
            prelude.write_text("var T = {};\n", encoding="utf-8")

            t_wifi = root / "01_wifi.js"
            t_wifi.write_text(
                "// @requires: wifi, wifi_secrets\n// @timeout: 5\nRUN_WIFI();\n",
                encoding="utf-8",
            )

            def handler(stream: FakeEspruinoStream, data: bytes) -> None:
                text = data.decode("utf-8", "replace")
                if text.endswith("\x03\n") or "reset();" in text:
                    stream.feed("\r\n>")
                elif "__ESPR_JSON_" in text:
                    m = re.search(r"(__ESPR_JSON_\d+__=)", text)
                    assert m is not None
                    if "BENCH_SECRETS" in text:
                        stream.feed(f"{m.group(1)}true\r\n>")
                    else:
                        probe = {
                            "board": "ESP32S3",
                            "version": "2v29.599",
                            "git_commit": "7ddcb2388",
                            "jsvars_free": 3943,
                            "jsvars_total": 4095,
                            "free_heap": 97312,
                            "capabilities": {"wifi": True, "ble": True},
                        }
                        stream.feed(f"{m.group(1)}{json.dumps(probe)}\r\n>")
                elif "RUN_WIFI();" in text:
                    stream.feed("TEST=01_wifi\r\nPASS ok\r\nDONE=PASS\r\n>")

            specs = discover_tests([t_wifi])

            # 1. Without secrets, test requiring wifi_secrets is SKIPped.
            fake_no_sec = FakeEspruinoStream(handler=handler)
            sess_no_sec = ReplSession(stream=fake_no_sec, line_pace_s=0.0, drain_s=0.01)
            out_skip = run_suite_on_session(
                sess_no_sec,
                "/dev/serial/by-path/fake",
                specs,
                prelude_path=prelude,
                secrets=None,
            )
            self.assertEqual(out_skip.results[0].status, "SKIP")
            self.assertIn("wifi_secrets", out_skip.results[0].reason)

            # 2. With valid secrets, BENCH_SECRETS is injected via \x10 and never stored in reports.
            secrets = {
                "wifi": {
                    "ssid": "SecretBenchSSID",
                    "password": "SuperSecretPassword123",
                    "wrong_password": "wrong_password",
                }
            }
            fake_sec = FakeEspruinoStream(handler=handler)
            sess_sec = ReplSession(stream=fake_sec, line_pace_s=0.0, drain_s=0.01)
            out_pass = run_suite_on_session(
                sess_sec,
                "/dev/serial/by-path/fake",
                specs,
                prelude_path=prelude,
                secrets=secrets,
            )
            self.assertEqual(out_pass.results[0].status, "PASS")
            secret_writes = [w for w in fake_sec.tx_log if b"BENCH_SECRETS" in w]
            self.assertEqual(len(secret_writes), 1)
            self.assertTrue(secret_writes[0].startswith(b"\x10"))

            dumped_json = json.dumps(out_pass.to_dict())
            dumped_md = render_markdown_report(out_pass)
            for secret_val in ("SecretBenchSSID", "SuperSecretPassword123"):
                self.assertNotIn(secret_val, dumped_json)
                self.assertNotIn(secret_val, dumped_md)


if __name__ == "__main__":
    unittest.main()
