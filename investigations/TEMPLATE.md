# Investigation: <Title>

- **ID**: `<AREA-NNN>`
- **Opened**: `YYYY-MM-DD`
- **Status**: `Investigating` | `Reproduced` | `Fix in progress` | `PR open` | `Closed`
- **Targets affected**: `ESP32`, `ESP32C3`, `ESP32S3`
- **Baseline firmware**: `upstream/master` `<commit>` (Espruino `<version>`, ESP-IDF `<version>`)
- **Local Espruino branch**: `<branch-name>` in `../Espruino`
- **Upstream links**: Issue `#...` / PR `#...`

## Symptom

Short description of the observed defect and why it matters.

## Minimal Web IDE Reproducer

- Script: [`repros/<name>.js`](repros/<name>.js)
- Expected behavior:
- Observed behavior on unmodified `upstream/master`:

## Root Cause Analysis

Relevant files/functions in `../Espruino` and technical explanation.

## Proposed Minimal Fix

Smallest coherent change aligned with Espruino conventions.

## Qualification & Evidence

- Baseline failure evidence: `results/...`
- Upstream checks in `../Espruino`:
  - [ ] `scripts/check_code_patterns.py` clean on modified files
  - [ ] Clean-build flash/RAM size delta recorded (before vs. after)
  - [ ] Linux `bin/espruino --test-all` diff checked *(if shared core code modified)*
- Post-fix verification across targets:
  - [ ] `ESP32` (clean build + hardware)
  - [ ] `ESP32C3` (clean build + hardware)
  - [ ] `ESP32S3` (clean build + hardware)
