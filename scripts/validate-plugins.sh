#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Validating marketplace manifest..."
claude plugin validate --strict .

for plugin_dir in plugins/*/; do
  plugin_name="$(basename "$plugin_dir")"
  echo "Validating plugin: $plugin_name"
  claude plugin validate --strict "$plugin_dir"
done

echo "All manifests valid."
