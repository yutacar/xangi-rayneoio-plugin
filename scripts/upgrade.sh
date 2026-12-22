#!/bin/sh
# Run in the target xangi tool environment, after pending replies finish.
set -eu
umask 077
old=${1:-"$HOME/xangi-rayneo-io-0.3.0"}
cd "$(dirname "$0")/.."
if [ -z "${XANGI_TOOL_SERVER:-}" ]; then
  echo '対象のxangiのWeb会話からこのスクリプトを実行してください。' >&2
  exit 2
fi
command -v xangi >/dev/null
[ -s bridge/dist/main.js ] && [ -x scripts/xangi-extension ] || exit 1
node --input-type=module - "$old" <<'JS'
import {readFileSync,realpathSync,lstatSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
const old=realpathSync(process.argv[2])
const manifest=JSON.parse(readFileSync(join(old,'xangi-extension.json'),'utf8'))
if(manifest.id!=='xangi-rayneo-io'||old===realpathSync('.'))throw Error('旧版の展開先を指定してください。')
const file='.rayneo-device-token'
const src=join(old,file)
if(!lstatSync(src).isFile())throw Error('旧版トークンファイルを確認してください。')
const token=readFileSync(src,'utf8').trim()
if(!token||/\s/.test(token))throw Error('旧版のトークンが無効です。')
if(existsSync(file)){
  if(!lstatSync(file).isFile()||readFileSync(file,'utf8').trim()!==token)throw Error('移行先のトークンが異なるため停止しました。')
}else{
  writeFileSync(file,token+'\n',{mode:0o600,flag:'wx'})
}
JS
xangi extension link "$PWD/xangi-extension.json"
xangi extension restart xangi-rayneo-io
xangi extension doctor xangi-rayneo-io
node scripts/check.mjs
