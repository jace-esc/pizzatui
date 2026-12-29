#!/bin/sh
# Builds BunkerTUI as one standalone program: build.sh <output file> [bun build options]
set -eu
output="$1"
shift
case "$output" in /*) ;; *) output="$PWD/$output" ;; esac
cd "$(dirname "$0")"
# Autoloading is off so that a project's .env or bunfig.toml cannot change how bunker runs.
bun build --compile --minify \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --define process.env.NODE_ENV='"production"' \
  --external '@opentui/core-*-musl' \
  "$@" src/main.tsx --outfile "$output"
