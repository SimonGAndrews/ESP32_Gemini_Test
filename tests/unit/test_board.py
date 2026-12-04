"""Unit tests for espruino_test.board discovery and provenance checks."""

from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from espruino_test.board import (
    BoardConfigError,
    BoardExpectation,
    BoardIdentity,
    check_unique_ports,
    discover_ports,
    verify_identity,
)


class BoardTests(unittest.TestCase):
    def test_discover_prefers_by_path_over_dev_fallback(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dev_dir = root / "dev"
            by_path_dir = dev_dir / "serial" / "by-path"
            by_path_dir.mkdir(parents=True)
            tty0 = dev_dir / "ttyUSB0"
            tty0.touch()
            link = by_path_dir / "pci-0000:00:14.0-usb-0:1:1.0-port0"
            link.symlink_to(tty0)

            found = discover_ports(by_path_dir=by_path_dir, dev_dir=dev_dir)
            self.assertEqual(found, [str(link)])

    def test_discover_deduplicates_udev_usb_and_usbv2_aliases(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dev_dir = root / "dev"
            by_path_dir = dev_dir / "serial" / "by-path"
            by_path_dir.mkdir(parents=True)
            acm0 = dev_dir / "ttyACM0"
            acm0.touch()
            usb_link = by_path_dir / "pci-0000:00:14.0-usb-0:2.4:1.0"
            usbv2_link = by_path_dir / "pci-0000:00:14.0-usbv2-0:2.4:1.0"
            usb_link.symlink_to(acm0)
            usbv2_link.symlink_to(acm0)

            found = discover_ports(by_path_dir=by_path_dir, dev_dir=dev_dir)
            self.assertEqual(found, [str(usb_link)])

    def test_discover_falls_back_to_tty_glob(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dev_dir = root / "dev"
            dev_dir.mkdir()
            acm0 = dev_dir / "ttyACM0"
            acm0.touch()

            found = discover_ports(
                by_path_dir=root / "missing",
                dev_dir=dev_dir,
            )
            self.assertEqual(found, [str(acm0)])

    def test_check_unique_ports_rejects_duplicate_symlinks(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tty = root / "ttyUSB0"
            tty.touch()
            alias_a = root / "by-path-a"
            alias_b = root / "by-path-b"
            alias_a.symlink_to(tty)
            alias_b.symlink_to(tty)

            with self.assertRaises(BoardConfigError):
                check_unique_ports([str(alias_a), str(alias_b)])

    def test_verify_identity_checks_board_commit_and_capabilities(self) -> None:
        ident = BoardIdentity(
            port="/dev/serial/by-path/usb-1",
            resolved_tty="/dev/ttyUSB0",
            board="ESP32C3",
            version="2v29.512",
            git_commit="6e717dea04f8",
            jsvars_free=2400,
            jsvars_total=2500,
            free_heap=120000,
            capabilities={"wifi": True, "ble": False},
        )
        self.assertEqual(
            verify_identity(
                ident,
                BoardExpectation(
                    board="ESP32C3",
                    version="2v29.512",
                    git_commit="6e717de",
                    capabilities=("wifi",),
                ),
            ),
            [],
        )

        mismatches = verify_identity(
            ident,
            BoardExpectation(
                board="ESP32",
                git_commit="deadbeef",
                capabilities=("ble",),
            ),
        )
        self.assertEqual(len(mismatches), 3)


if __name__ == "__main__":
    unittest.main()
