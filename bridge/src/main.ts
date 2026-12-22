import {fileURLToPath} from 'node:url'
import {randomBytes,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,rmSync,renameSync} from 'node:fs'
import {resolve} from 'node:path'
import {createBridge} from './server.ts'

const file=new URL('../../.rayneo-device-token',import.meta.url)
const [cmd,flag,workspace]=process.argv.slice(2)
if(cmd==='token'){
  const value=randomBytes(32).toString('base64url')
  const temp=new URL(file.href+'.'+process.pid)
  writeFileSync(temp,value+'\n',{mode:0o600,flag:'wx'})
  renameSync(temp,file)
  console.log(value)
  process.exit(0)
}
if(cmd==='revoke'){rmSync(file,{force:true});process.exit(0)}
const env=process.env
const auth=env.XANGI_EXTENSION_AUTH_TOKEN
if(cmd!=='serve'||flag!=='--workspace'||!workspace||!auth)throw new Error('Start this extension through xangi.')
let device=env.RAYNEO_DEVICE_TOKEN?.trim()
if(!device)try{device=readFileSync(file,'utf8').trim()}catch{}
const host=env.XANGI_EXTENSION_HOST_URL
const events=env.XANGI_EXTENSION_EVENTS_URL
if(!host||!events||!device)console.error('Check WEB_CHAT_ENABLED, XANGI_EVENTS_ENABLED and RayNeo device token.')
const cacheId=createHash('sha256').update(JSON.stringify([resolve(workspace),host])).digest('hex')
const cacheFile=fileURLToPath(new URL('../../.models-'+cacheId+'.json',import.meta.url))
const server=createBridge({cacheFile,auth,host,events,device,inbox:env.XANGI_DEVICE_INBOX_TOKEN||env.XANGI_PET_INBOX_TOKEN})
server.listen(0,'127.0.0.1',()=>{
  const address=server.address()
  if(!address||typeof address==='string')throw new Error('Invalid listener')
  console.log(JSON.stringify({schemaVersion:2,event:'ready',id:'xangi-rayneo-io',
    workspace:resolve(workspace),baseUrl:'http://127.0.0.1:'+address.port}))
})
function stop(){
  server.close(()=>process.exit(0))
  server.closeAllConnections()
}
process.stdin.on('end',stop).resume()
process.on('SIGTERM',stop)
process.on('SIGINT',stop)
