#!/usr/bin/env bash
set -euo pipefail
NODE="${HOME}/.local/share/unify-auth/bin/node"
if [[ ! -x "$NODE" ]]; then
  echo "Missing bundled Node at $NODE. Run install-cli.command first." >&2
  exit 2
fi
exec "$NODE" "$(CDPATH= cd -- "$(dirname "$0")" && pwd)/upload-media.mjs" "$@"
