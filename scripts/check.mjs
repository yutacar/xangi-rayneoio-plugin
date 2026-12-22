// Probe without exposing a credential or any conversation content.
import {readFileSync} from 'node:fs'
const port=Number(process.env.WEB_CHAT_PORT||18888)
if(!Number.isSafeInteger(port)||port<=0||port>65535)throw new Error('WEB_CHAT_PORT を確認してください。')
const url='http://127.0.0.1:'+port+'/api/devices/xangi-rayneo-io/v1/sessions?limit=1'
try {
  const key=process.env.RAYNEO_DEVICE_TOKEN||readFileSync(new URL('../.rayneo-device-token',import.meta.url),'utf8').trim()
  const get=async(headers={})=>fetch(url,{headers,redirect:'error',signal:AbortSignal.timeout(12000)})
  const denied=await get()
  await denied.body?.cancel()
  if(denied.status!==401)throw new Error('認証なしで HTTP '+denied.status+' になりました。拡張とポートを確認してください。')
  const allowed=await get({Authorization:'Bearer '+key})
  const info=allowed.ok?await allowed.json():{}
  if(!allowed.ok||!Array.isArray(info.sessions))throw new Error('端末認証または一覧の取得に失敗しました。HTTP '+allowed.status)
  if(info.sessionWarm!==true)throw new Error("会話の事前確認に未対応です。拡張を0.11.0に更新してください。")
  if(info.streamSubmit!==true)throw new Error('端末拡張の一括送受信に未対応です。0.11.0 の起動先を確認してください。')
  if(typeof info.catalogRevision!=='string')throw new Error('端末拡張を0.11.0に更新してください。')
  const modelsUrl=new URL('/api/devices/xangi-rayneo-io/v1/models',url)
  if(process.argv.includes('--refresh'))modelsUrl.searchParams.set('refresh','1')
  const catalog=await fetch(modelsUrl,{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(30000)})
  if(!catalog.ok)throw new Error('端末モデル一覧を取得できません。xangiの設定を確認してください。')
  const data=await catalog.json()
  if(!Array.isArray(data.models))throw new Error('端末モデル一覧の形式が違います。')
  const counts=new Map()
  for(const id of data.models){
    const backend=id.split('/')[0]
    counts.set(backend,(counts.get(backend)||0)+1)
  }
  console.log('Models:',data.models.length,Object.fromEntries(counts),'partial:',data.partial)
  const capability=await fetch(new URL('/api/devices/xangi-rayneo-io/v1/capabilities',url),{
    headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(12000)
  })
  if(!capability.ok||(await capability.json()).closeWebSession!==true)throw new Error('端末APIの更新を確認できません。拡張の登録先と再起動を確認してください。')
  console.log('RayNeo • 認証なし 401、認証あり 200、会話一覧と終了APIの対応を確認しました。会話は閉じていません。')
} catch(e) {
  console.error(e.message.startsWith('認証')||e.message.startsWith('端末')?e.message:'接続できません。xangiの起動・ポート・トークンファイルを確認してください。')
  process.exitCode=1
}
