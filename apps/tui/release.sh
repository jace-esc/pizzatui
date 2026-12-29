#!/bin/sh
# Builds the files for a GitHub release in apps/tui/release/.
set -eu
cd "$(dirname "$0")"
name=bunker-linux-x64
rm -rf release
mkdir -p "release/$name"
# Baseline also runs on processors without AVX2.
./build.sh "release/$name/bunker" --target=bun-linux-x64-baseline
cp ../../LICENSE "release/$name/LICENSE"
# The program contains these packages, and their licenses ask for the notice to travel along.
npx --yes pnpm@12.26.0 licenses list --prod --json --filter bunkertui |
  bun licenses.ts > "release/$name/THIRD-PARTY-LICENSES.txt"
tar -C release -czf "release/$name.tar.gz" "$name"
rm -rf "release/${name:?}"
(cd release && sha256sum "$name.tar.gz" > "$name.tar.gz.sha256")
ls -lh release
