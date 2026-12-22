#!/bin/sh
# Use a drop-in so an existing user unit and the certificate remain intact.
set -eu
cd "$(dirname "$0")/../wss"
dir=$(pwd -P)
node=$(command -v node)
unit=xangi-rayneo-wss.service
conf="$HOME/.config/systemd/user/$unit.d/96-rayneo.conf"
umask 077
case "${1:-apply}" in
 apply)
   systemctl --user cat "$unit" >/dev/null
   test -f node_modules/ws/package.json
   mkdir -p "$(dirname "$conf")"
   if [ -e "$conf" ]; then echo 'Existing override. Inspect before updating.' >&2; exit 1; fi
   cat > "$conf" <<UNIT
[Service]
WorkingDirectory="$dir"
ExecStart=
ExecStart="$node" "$dir/start.mjs"
UNIT
   ;;
 undo)
   test -f "$conf" && grep -Fq "$dir/start.mjs" "$conf" || exit 1
   mv "$conf" "$conf.disabled"
   ;;
 *) exit 2 ;;
esac
systemctl --user daemon-reload
systemctl --user restart "$unit"
sleep 2
systemctl --user is-active "$unit"
