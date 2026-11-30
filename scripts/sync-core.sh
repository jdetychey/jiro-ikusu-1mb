#!/bin/bash
# Copies the game's rules from a checkout of the main repository (detychey/jiro-ikusu) and prints
# the commit to put in CORE_SOURCE.md. The TypeScript port in src/tscore must then be brought in
# line: `npm test` fails on test/parity.test.ts until it is.
# usage: scripts/sync-core.sh <main repository checkout>
set -euo pipefail
main=$(realpath "$1")
for path in core/src shell/src; do
  rm -rf "$path"
  cp -r "$main/$path" "$path"
done
rm -rf wasm/src
cp -r "$main/web/wasm/src" wasm/src
cp "$main"/levels/*.bin levels/
echo "copied from $(git -C "$main" rev-parse --short HEAD)"
grep -n 'RULES_VERSION' core/src/consts.rs
