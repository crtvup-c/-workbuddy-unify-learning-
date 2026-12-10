#!/bin/bash
cd "$(dirname "$0")" || exit 1
chmod +x ./install-cli.sh
./install-cli.sh "$@"
echo ""
read -r -p "按回车关闭…"
