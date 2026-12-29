#!/bin/sh
# Builds BunkerTUI as one standalone program and installs it as `bunker`.
set -eu
cd "$(dirname "$0")"
bin_dir="${BUNKER_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/bunker"
if [ -e "$target" ] && ! "$target" --help 2>/dev/null | grep -q '^BunkerTUI:'; then
  echo "$target already exists and is not BunkerTUI. Set BUNKER_BIN_DIR to install elsewhere." >&2
  exit 1
fi
mkdir -p "$bin_dir"
temporary="$bin_dir/.bunker.$$"
trap 'rm -f "$temporary"' EXIT
# Autoloading is off so that a project's .env or bunfig.toml cannot change how bunker runs.
bun build --compile --minify \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --define process.env.NODE_ENV='"production"' \
  --external '@opentui/core-*-musl' \
  src/main.tsx --outfile "$temporary"
# A rename also works while an older bunker is still running.
mv "$temporary" "$target"
echo "Installed $target"
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "Add $bin_dir to your PATH to run it as: bunker" ;;
esac
