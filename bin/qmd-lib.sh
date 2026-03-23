#!/usr/bin/env bash
set -euo pipefail

qmd_status_text() {
  local qmd_bin="$1"
  "$qmd_bin" status
}

qmd_collection_exists() {
  local qmd_bin="$1"
  "$qmd_bin" ls repo >/dev/null 2>&1
}

qmd_pending_embeddings() {
  local status_text="$1"
  local pending

  pending="$(sed -n "s/.*Pending:[[:space:]]*\\([0-9][0-9]*\\)[[:space:]]*need embedding.*/\\1/p" <<<"$status_text" | head -n 1)"

  if [[ -z "$pending" ]]; then
    echo "0"
  else
    echo "$pending"
  fi
}

qmd_vectors_embedded() {
  local status_text="$1"
  local vectors

  vectors="$(sed -n "s/.*Vectors:[[:space:]]*\\([0-9][0-9]*\\)[[:space:]]*embedded.*/\\1/p" <<<"$status_text" | head -n 1)"

  if [[ -z "$vectors" ]]; then
    echo "0"
  else
    echo "$vectors"
  fi
}
