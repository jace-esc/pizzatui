#!/bin/sh
# Installs BunkerTUI, an unofficial terminal client for T3 Code servers.
#
#   curl -fsSL https://raw.githubusercontent.com/jace-esc/bunkertui/bunkertui/install.sh | sh
#
# Environment:
#   BUNKER_BIN_DIR   where the `bunker` command goes (default: ~/.local/bin)
#   BUNKER_BASE_URL  where to download from (default: the latest GitHub release)
set -eu

# The T3 Code release this version of BunkerTUI is tested with.
t3_version=0.1.18
base_url="${BUNKER_BASE_URL:-https://github.com/jace-esc/bunkertui/releases/latest/download}"
bin_dir="${BUNKER_BIN_DIR:-$HOME/.local/bin}"
target="$bin_dir/bunker"

fail() {
  printf 'bunker install: %s\n' "$1" >&2
  exit 1
}

# In a function, so that a download cut off halfway runs nothing.
main() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64 | Linux-amd64) name=bunker-linux-x64 ;;
    *) fail "there is no ready-made build for $(uname -s) $(uname -m) yet. See the README to build it from source." ;;
  esac
  for tool in curl tar gzip sha256sum; do
    command -v "$tool" >/dev/null 2>&1 || fail "$tool is required"
  done
  if [ -e "$target" ] && ! "$target" --help 2>/dev/null | grep -q '^BunkerTUI:'; then
    fail "$target already exists and is not BunkerTUI. Set BUNKER_BIN_DIR to install elsewhere."
  fi

  temporary="$(mktemp -d)"
  trap 'rm -rf "$temporary"; rm -f "$bin_dir/.bunker.$$"' EXIT
  echo "Downloading BunkerTUI..."
  curl -fsSL "$base_url/$name.tar.gz" -o "$temporary/$name.tar.gz" || fail "the download failed"
  curl -fsSL "$base_url/$name.tar.gz.sha256" -o "$temporary/$name.tar.gz.sha256" ||
    fail "the checksum download failed"
  (cd "$temporary" && sha256sum -c "$name.tar.gz.sha256" >/dev/null 2>&1) ||
    fail "the download is damaged; try again"
  tar -C "$temporary" -xzf "$temporary/$name.tar.gz"
  mkdir -p "$bin_dir"
  # Copied next to the target first, so the rename also works while an older bunker is running.
  cp "$temporary/$name/bunker" "$bin_dir/.bunker.$$"
  chmod 755 "$bin_dir/.bunker.$$"
  mv "$bin_dir/.bunker.$$" "$target"
  echo "Installed BunkerTUI $("$target" --version) at $target"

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
    *":$bin_dir:"*) echo "Ready. Open a project folder and run: bunker" ;;
    *) echo "Add $bin_dir to your PATH, then open a project folder and run: bunker" ;;
  esac
}

main
