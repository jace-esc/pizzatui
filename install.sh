#!/bin/sh
# Installs pizzaTUI, an unofficial terminal client for T3 Code servers.
#
#   curl -fsSL https://raw.githubusercontent.com/jace-esc/pizzatui/pizzatui/install.sh | sh
#
# Environment:
#   PIZZA_BIN_DIR   where the `pizza` command goes (default: ~/.local/bin)
#   PIZZA_BASE_URL  where to download from (default: the latest GitHub release)
set -eu

# The T3 Code release this version of pizzaTUI is tested with.
t3_version=0.1.18
base_url="${PIZZA_BASE_URL:-https://github.com/jace-esc/pizzatui/releases/latest/download}"
bin_dir="${PIZZA_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/pizza"

fail() {
  printf 'pizza install: %s\n' "$1" >&2
  exit 1
}

# In a function, so that a download cut off halfway runs nothing.
main() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64 | Linux-amd64) name=pizza-linux-x64 ;;
    *) fail "there is no ready-made build for $(uname -s) $(uname -m) yet. See the README to build it from source." ;;
  esac
  for tool in curl tar gzip sha256sum; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is required"
  done
  if [ -e "$target" ] && ! "$target" --help 2>/dev/null | grep -q '^pizzaTUI:'; then
    fail "$target already exists and is not pizzaTUI. Set PIZZA_BIN_DIR to install elsewhere."
  fi

  temporary="$(mktemp -d)"
  trap 'rm -rf "$temporary"; rm -f "$bin_dir/.pizza.$$"' EXIT
  echo "Downloading pizzaTUI..."
  curl -fsSL "$base_url/$name.tar.gz" -o "$temporary/$name.tar.gz" || fail "the download failed"
  curl -fsSL "$base_url/$name.tar.gz.sha256" -o "$temporary/$name.tar.gz.sha256" ||
    fail "the checksum download failed"
  (cd "$temporary" && sha256sum -c "$name.tar.gz.sha256" >/dev/null 2>&1) ||
    fail "the download is damaged; try again"
  tar -C "$temporary" -xzf "$temporary/$name.tar.gz"
  mkdir -p "$bin_dir"
  # Copied next to the target first, so the rename also works while an older pizza is running.
  cp "$temporary/$name/pizza" "$bin_dir/.pizza.$$"
  chmod 755 "$bin_dir/.pizza.$$"
  mv "$bin_dir/.pizza.$$" "$target"
  echo "Installed pizzaTUI $("$target" --version) at $target"

  if ! command -v t3 >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/t3" ]; then
    echo "Installing the official T3 Code server..."
    curl -fsSL https://t3.codes/install.sh -o "$temporary/t3-install.sh" ||
      fail "could not download the T3 Code installer; run this again"
    T3CODE_VERSION="$t3_version" sh "$temporary/t3-install.sh" </dev/null ||
      fail "the T3 Code installer failed; run this again"
  fi

  found=
  for agent in claude codex opencode agy copilot; do
    if command -v "$agent" >/dev/null 2>&1; then found=1; fi
  done
  echo
  [ -n "$found" ] ||
    echo "You also need a coding agent, such as Claude Code: https://claude.com/claude-code"
  case ":$PATH:" in
    *":$bin_dir:"*) echo "Ready. Open a project folder and run: pizza" ;;
    *) echo "Add $bin_dir to your PATH, then open a project folder and run: pizza" ;;
  esac
}

main
