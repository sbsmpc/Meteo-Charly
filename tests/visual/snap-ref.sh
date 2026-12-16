#!/usr/bin/env bash
# Capture de référence du dernier commit (ou d'une révision donnée) : tests/visual/snap-ref.sh [révision] [nom]
set -euo pipefail
cd "$(dirname "$0")/../.."
REV="${1:-HEAD}"; NAME="${2:-ref}"; TMP="$(mktemp -d)"
git archive "$REV" app/src/main/assets | tar -x -C "$TMP"
node tests/visual/snap.js "$TMP/app/src/main/assets" "$NAME"
rm -rf "$TMP"
