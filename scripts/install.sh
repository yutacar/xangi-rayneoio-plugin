#!/bin/sh
# Run from the intended xangi instance's tool environment.
set -eu
cd "$(dirname "$0")/.."
umask 077
command -v node >/dev/null || { echo 'Node.jsが必要です。' >&2; exit 1; }
node -e "if(Number(process.versions.node.split('.')[0])<22)process.exit(1)" || {
  echo 'Node.js 22.18以上を使用してください。' >&2; exit 1;
}
[ -f bridge/dist/main.js ] || { echo '先にbridgeをビルドしてください。' >&2; exit 1; }
if [ -z "${XANGI_TOOL_SERVER:-}" ]; then
  echo 'XANGI_TOOL_SERVER が未設定です。稼働中のxangiの会話から、このスクリプトを実行してください。' >&2
  exit 2
fi
command -v xangi >/dev/null || { echo '対象のxangi CLIがPATHに必要です。' >&2; exit 1; }
chmod +x scripts/xangi-extension
if [ ! -s .rayneo-device-token ]; then
  ./scripts/xangi-extension token >/dev/null
fi
chmod 600 .rayneo-device-token
xangi extension link "$PWD/xangi-extension.json"
xangi extension start xangi-rayneo-io
xangi extension doctor xangi-rayneo-io
echo 'ローカル接続を確認します。'
node scripts/check.mjs
