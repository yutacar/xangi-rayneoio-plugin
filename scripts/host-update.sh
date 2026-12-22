#!/bin/sh
# Patch only the source checkout used by the running xangi instance.
set -eu
root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
patch="$root/host/rayneo.patch"
if [ -f "${1:-}/src/rayneo-policy.ts" ] && [ "${2:-check}" != undo ]; then
  patch="$root/host/from-070.patch"
  if grep -q 'gemini-helium-low' "$1/src/rayneo-policy.ts"; then patch="$root/host/from-helium.patch"; fi
  if grep -q 'requested?:unknown' "$1/src/rayneo-policy.ts"; then patch="$root/host/from-080.patch"; fi
  if grep -q 'body.rayneoBackend' "$1/src/pet-inbox-server.ts"; then patch="$root/host/from-090.patch"; fi
  if grep -q 'rayneoClock' "$1/src/pet-inbox-server.ts"; then patch="$root/host/from-100.patch"; fi
fi
if [ "${2:-check}" = undo-100 ]; then patch="$root/host/from-100.patch"; set -- "$1" undo; fi
if [ "${2:-check}" = undo-090 ]; then patch="$root/host/from-090.patch"; set -- "$1" undo; fi
if [ "${2:-check}" = undo-080 ]; then patch="$root/host/from-080.patch"; set -- "$1" undo; fi
if [ "${2:-check}" = undo-upgrade ]; then patch="$root/host/from-070.patch"; set -- "$1" undo; fi
if [ "${2:-check}" = undo-helium ]; then patch="$root/host/from-helium.patch"; set -- "$1" undo; fi
cd "${1:?Usage: host-update.sh /path/to/xangi [check|apply|undo|undo-upgrade]}"
[ -f src/pet-inbox-server.ts ] && [ -f package.json ] || { echo 'xangi source root required' >&2; exit 1; }
[ "$(git rev-parse --show-toplevel)" = "$(pwd -P)" ] || exit 1
mode=${2:-check}
case "$mode" in
  check) git apply --check "$patch"; echo 'Patch compatible'; exit 0 ;;
  apply) forward=; reverse=-R ;;
  undo) forward=-R; reverse= ;;
  *) exit 2 ;;
esac
[ -x node_modules/.bin/tsc ] || { echo 'Install xangi build dependencies first.' >&2; exit 1; }
git apply $forward --check "$patch"
git apply $forward "$patch"
if ! npm run build; then
  git apply $reverse "$patch"
  echo 'Build failed. Source patch reverted. Rebuilding previous source.' >&2
  npm run build
  exit 1
fi
echo 'Build succeeded. Restart the intended xangi instance using its usual service manager.'
