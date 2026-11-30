#!/usr/bin/env bash
# Acceptance checks for issue #19: share button, confirmation and common drawing preview.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$root"
npx vitest run tests/acceptance/19/share-drawing.test.ts
