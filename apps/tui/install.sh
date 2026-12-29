#!/bin/sh
# Builds pizzaTUI from this checkout and installs it as `pizza`.
set -eu
cd "$(dirname "$0")"
bin_dir="${PIZZA_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/pizza"
if [ -e "$target" ] && ! "$target" --help 2>/dev/null | grep -q '^pizzaTUI:'; then
  echo "$target already exists and is not pizzaTUI. Set PIZZA_BIN_DIR to install elsewhere." >&2
  exit 1
fi
mkdir -p "$bin_dir"
temporary="$bin_dir/.pizza.$$"
trap 'rm -f "$temporary"' EXIT
./build.sh "$temporary"
# A rename also works while an older pizza is still running.
mv "$temporary" "$target"
echo "Installed $target"
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "Add $bin_dir to your PATH to run it as: pizza" ;;
esac
