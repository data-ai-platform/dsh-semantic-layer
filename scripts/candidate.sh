#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
unset DOMERY_BASE_URL
npm run build
test_home=$(mktemp -d)
trap 'rm -rf "$test_home"' EXIT
HOME="$test_home" DSH_HOME="$test_home/.dsh" npm test
mkdir -p dist
file=$(npm pack --ignore-scripts --loglevel=error --pack-destination dist)
(cd dist && zip -q -j -X -FS "${file%.tgz}-mac.zip" "$file")
node scripts/release-check.mjs
