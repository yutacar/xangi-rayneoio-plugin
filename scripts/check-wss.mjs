// Probe the real WSS routes using the existing pinned TLS certificate and device token.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {isIPv4} from 'node:net'
import WebSocket from '../wss/node_modules/ws/wrapper.mjs'

async function check(){
  const ip=execFileSync('tailscale',['ip','-4'],{encoding:'utf8'}).trim()
  if(!isIPv4(ip)||!ip.startsWith('100.')||+ip.split('.')[1]<64||+ip.split('.')[1]>127)throw Error()
  const ca=readFileSync(join(homedir(),'.config','xangi-rayneo-wss',ip,'cert.pem'))
  const token=process.env.RAYNEO_DEVICE_TOKEN||readFileSync(new URL('../.rayneo-device-token',import.meta.url),'utf8').trim()
  for(const path of ['/warm','/models']){
    await new Promise((resolve,reject)=>{
      const ws=new WebSocket('wss://'+ip+':7443/xangi',{ca,handshakeTimeout:6000})
      const timer=setTimeout(()=>ws.terminate(),30000)
      let status,body=''
      ws.on('error',reject)
      ws.on('close',()=>{clearTimeout(timer);reject(Error())})
      ws.on('open',()=>ws.send(JSON.stringify({path,token})))
      ws.on('message',bytes=>{
        try{
          const msg=JSON.parse(bytes.toString())
          if(msg.status)status=msg.status
          if(msg.text)body+=msg.text
          if(msg.end){
            if(status!==200)throw Error()
            const value=JSON.parse(body)
            if(path==='/warm'?value.ok!==true:!Array.isArray(value.models))throw Error()
            console.log('WSS',path,status,path==='/models'?value.models.length+' models':'OK')
            resolve()
            ws.close()
          }
        }catch{ws.terminate();reject(Error())}
      })
    })
  }
}
check().catch(()=>{console.error('WSS 確認失敗。起動先・証明書・端末トークン・拡張の版を確認してください。');process.exitCode=1})
