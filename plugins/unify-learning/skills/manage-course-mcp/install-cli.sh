#!/usr/bin/env bash
# 转交给 ensure-cli.mjs。没有 Node 时先按 release.json 安装带 node 的 CLI 包，再执行 ensure。
set -euo pipefail
HERE="$(CDPATH= cd -- "$(dirname "$0")" && pwd)"
ENSURE="$HERE/scripts/ensure-cli.mjs"

bundled_node() {
  if [[ -x "${HOME}/.local/share/unify-auth/bin/node" ]]; then
    printf '%s\n' "${HOME}/.local/share/unify-auth/bin/node"
  fi
}

NODE="$(bundled_node || true)"
if [[ -z "$NODE" && -n "$(command -v node || true)" ]]; then
  NODE="$(command -v node)"
fi
if [[ -n "$NODE" ]]; then
  exec "$NODE" "$ENSURE" "$@"
fi

os_name="$(uname -s)"
arch="$(uname -m)"
if [[ "$os_name" != "Darwin" ]]; then
  echo "当前没有 ${os_name} 安装包。" >&2
  exit 2
fi
case "$arch" in
  arm64|aarch64) key="darwin-arm64" ;;
  x86_64|amd64) key="darwin-x64" ;;
  *) echo "不支持的架构：$arch" >&2; exit 2 ;;
esac

release=""
dir="$HERE"
for _ in 1 2 3 4 5; do
  if [[ -f "$dir/release.json" ]]; then release="$dir/release.json"; break; fi
  dir="$(dirname "$dir")"
done
if [[ -z "$release" ]]; then
  echo "找不到 release.json" >&2
  exit 2
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "没有 Node 时需要 python3 才能读取 release.json。" >&2
  exit 2
fi
eval "$(python3 -c '
import json,sys
r=json.load(open(sys.argv[1],encoding="utf-8"))
file=(r.get("files") or {}).get(sys.argv[2]) or {}
name=file.get("name") if isinstance(file, dict) else (file or "")
sha=(file.get("sha256") if isinstance(file, dict) else "") or ""
base=(r.get("baseUrl") or "").rstrip("/")
print("BASE="+json.dumps(base))
print("NAME="+json.dumps(name))
print("SHA="+json.dumps(sha.lower()))
' "$release" "$key")"

if [[ -z "$BASE" ]]; then
  echo "release.json 的 baseUrl 未配置，无法自动下载。不会打开文件选择框。" >&2
  exit 2
fi
if [[ ! "$SHA" =~ ^[a-f0-9]{64}$ ]]; then
  echo "发行清单缺少 ${key} 的 SHA-256，已停止。" >&2
  exit 2
fi

zip_path="${TMPDIR:-/tmp}/$NAME"
curl -fsSL "$BASE/$NAME" -o "$zip_path"
actual="$(shasum -a 256 "$zip_path" | awk '{print $1}')"
if [[ "$actual" != "$SHA" ]]; then
  rm -f "$zip_path"
  echo "安装包 SHA-256 不一致，已拒绝安装。" >&2
  exit 1
fi
tmp="$(mktemp -d "${TMPDIR:-/tmp}/unify-auth-setup.XXXXXX")"
unzip -qo "$zip_path" -d "$tmp"
rm -f "$zip_path"
installer="$(find "$tmp" -name install.sh -type f | head -n 1)"
if [[ -z "$installer" ]]; then
  rm -rf "$tmp"
  echo "安装包中没有 install.sh" >&2
  exit 1
fi
UNIFY_AUTH_SKIP_LOGIN=1 UNIFY_AUTH_SKIP_SKILL=1 bash "$installer"
rm -rf "$tmp"
NODE="$(bundled_node || true)"
if [[ -z "$NODE" ]]; then
  echo "安装包未包含 bin/node，不能调用课程脚本。" >&2
  exit 2
fi
exec "$NODE" "$ENSURE" "$@"
