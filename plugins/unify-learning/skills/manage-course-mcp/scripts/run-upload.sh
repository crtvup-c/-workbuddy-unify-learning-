#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
SKILL_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
bash "$SKILL_DIR/install-cli.command"
NODE="${HOME}/.local/share/unify-auth/bin/node"
if [[ ! -x "$NODE" ]]; then
  echo "安装未完成：缺少 $NODE" >&2
  exit 2
fi
exec "$NODE" "$SCRIPT_DIR/upload-media.mjs" "$@"
