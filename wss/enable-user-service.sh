#!/bin/sh
set -eu
cd "$(dirname "$0")"
dir=$(pwd -P)
node=$(command -v node)
command -v tailscale >/dev/null
command -v openssl >/dev/null
unit="$HOME/.config/systemd/user/xangi-rayneo-wss.service"
if [ -e "$unit" ]; then
  echo "既に $unit があります。設定を確認してください。"
  exit 1
fi
mkdir -p "$(dirname "$unit")"
umask 077
cat > "$unit" <<UNIT
[Unit]
Description=xangi RayNeo WSS
StartLimitIntervalSec=0

[Service]
WorkingDirectory=$dir
ExecStart="$node" "$dir/start.mjs"
Environment="PATH=$(dirname "$(command -v tailscale)"):$(dirname "$(command -v openssl)"):/usr/bin:/bin"
Restart=on-failure
RestartSec=15
NoNewPrivileges=yes
UMask=0077

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now xangi-rayneo-wss.service
