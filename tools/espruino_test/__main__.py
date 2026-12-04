"""Allow `python3 -m espruino_test` execution."""

from .cli import main

raise SystemExit(main())
