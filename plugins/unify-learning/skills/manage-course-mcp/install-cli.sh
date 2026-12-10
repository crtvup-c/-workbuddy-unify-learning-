#!/usr/bin/env bash
# 双击或由 Agent 执行：已安装则只打开浏览器登录；否则选择 / 下载安装包。
set -euo pipefail
HERE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"

launcher=""
if command -v unify-auth >/dev/null 2>&1; then
  launcher="$(command -v unify-auth)"
elif [[ -x "${HOME}/.local/share/unify-auth/bin/unify-auth" ]]; then
  launcher="${HOME}/.local/share/unify-auth/bin/unify-auth"
fi

if [[ -n "$launcher" ]]; then
  echo "Opening browser to sign in..."
  set +e
  "$launcher" login
  code=$?
  set -e
  status="$("$launcher" status 2>&1 || true)"
  echo "$status"
  if [[ "$status" == *"已登录"* ]]; then
    exit 0
  fi
  exit "$code"
fi

zip_path="${1:-}"
release_file="$HERE/release.json"
if [[ ! -f "$release_file" ]]; then
  release_file="$(cd "$HERE/../.." && pwd)/release.json"
fi

if [[ -z "$zip_path" && -f "$release_file" ]]; then
  base="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1],encoding="utf-8")).get("baseUrl") or "")' "$release_file" 2>/dev/null || true)"
  if [[ -z "$base" ]]; then
    base="$(node -e 'const r=require(process.argv[1]); process.stdout.write(r.baseUrl||"")' "$release_file" 2>/dev/null || true)"
  fi
  arch="$(uname -m)"
  case "$arch" in
    arm64|aarch64) key=darwin-arm64 ;;
    *) key=darwin-x64 ;;
  esac
  if [[ "$(uname -s)" == "Linux" ]]; then
    echo "Linux package is not published. Use the macOS or Windows installer." >&2
    exit 2
  fi
  if [[ -n "$base" ]]; then
    name="$(node -e 'const r=require(process.argv[1]); const k=process.argv[2]; process.stdout.write((r.files&&r.files[k])||"")' "$release_file" "$key")"
    zip_path="${TMPDIR:-/tmp}/$name"
    echo "Downloading ${base%/}/$name"
    curl -fsSL "${base%/}/$name" -o "$zip_path"
  fi
fi

if [[ -z "$zip_path" ]]; then
  zip_path="$(osascript -e 'POSIX path of (choose file with prompt "选择 unify-auth 的 macOS 安装包")' || true)"
  zip_path="${zip_path%$'\r'}"
fi
if [[ -z "$zip_path" || ! -f "$zip_path" ]]; then
  echo "No installer selected" >&2
  exit 2
fi

tmp="$(mktemp -d "${TMPDIR:-/tmp}/unify-auth-setup.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
unzip -qo "$zip_path" -d "$tmp"
installer="$(find "$tmp" -name install.sh -type f | head -n 1)"
if [[ -z "$installer" ]]; then
  echo "Zip has no install.sh. Use unify-auth-*-darwin-arm64.zip or darwin-x64.zip" >&2
  exit 2
fi
chmod +x "$installer"
bash "$installer"
