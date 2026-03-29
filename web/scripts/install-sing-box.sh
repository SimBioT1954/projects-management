#!/usr/bin/env bash
set -euo pipefail

VERSION="${SING_BOX_VERSION:-1.13.4}"
TARGET_DIR="${SING_BOX_INSTALL_DIR:-$HOME/.local/bin}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64)
    ASSET_ARCH="amd64"
    ;;
  aarch64|arm64)
    ASSET_ARCH="arm64"
    ;;
  *)
    echo "Unsupported architecture: $ARCH" >&2
    exit 1
    ;;
esac

ASSET="sing-box-${VERSION}-linux-${ASSET_ARCH}.tar.gz"
URL="https://github.com/SagerNet/sing-box/releases/download/v${VERSION}/${ASSET}"

mkdir -p "$TARGET_DIR"
curl -fsSL "$URL" -o "$TMP_DIR/$ASSET"
tar -xzf "$TMP_DIR/$ASSET" -C "$TMP_DIR"

BIN_PATH="$(find "$TMP_DIR" -type f -name sing-box | head -n 1)"
if [ -z "$BIN_PATH" ]; then
  echo "sing-box binary not found in downloaded archive." >&2
  exit 1
fi

install -m 0755 "$BIN_PATH" "$TARGET_DIR/sing-box"
"$TARGET_DIR/sing-box" version
