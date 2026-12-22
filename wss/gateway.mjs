import {createServer} from 'node:https'
import {WebSocketServer, WebSocket} from 'ws'

// Only the paths used by XangiClient. No user-provided host, port, headers or redirects.
const id = '[a-zA-Z0-9_-](?:[a-zA-Z0-9_.-]|%3A){0,199}'
const warm = new RegExp('^/warm[?]session='+id+'$')
const history = new RegExp('^/sessions/'+id+'/messages[?]limit=[1-9][0-9]?(?:&before=[0-9]{1,8})?$')
const close = new RegExp('^/sessions/'+id+'/close$')
const turn = new RegExp('^/turns/'+id+'(?:/events)?$')
export function allowed(path,body){
  if(typeof path!=='string'||path.length>700||/[\r\n]/.test(path))return false
  if(body===undefined)return path==='/warm'||warm.test(path)||path==='/models'||path==='/models?refresh=1'||/^\/sessions\?limit=[1-9][0-9]?$/.test(path)||history.test(path)||turn.test(path)
  if(typeof body!=='string'||Buffer.byteLength(body)>65536)return false
  return path==='/turns'||(close.test(path)&&body==='{}')
}

export function gateway(tls,port=18888){
  const base='http://127.0.0.1:'+port+'/api/devices/xangi-rayneo-io/v1'
  const server=createServer({...tls,minVersion:'TLSv1.2',handshakeTimeout:5000,maxHeaderSize:8192},
    (_,res)=>{res.writeHead(404,{Connection:'close'});res.end()})
  server.maxConnections=16
  server.headersTimeout=8000
  const sockets=new WebSocketServer({server,path:'/xangi',maxPayload:128*1024,perMessageDeflate:false,
    verifyClient:({req})=>req.url==='/xangi'})
  sockets.on('connection',socket=>{
    // One outstanding RPC per socket. Each request still authenticates independently.
    const controller=new AbortController()
    let first=setTimeout(()=>socket.terminate(),8000)
    let limit
    socket.on('error',()=>socket.terminate())
    socket.on('close',()=>{clearTimeout(first);clearTimeout(limit);controller.abort()})
    const send=obj=>new Promise((resolve,reject)=>{
      socket.send(JSON.stringify(obj),err=>err?reject(err):resolve())
    })
    let started=false
    socket.on('message',async(bytes,binary)=>{
      if(started||binary)return socket.close(1008)
      started=true
      limit=setTimeout(()=>socket.terminate(),320000)
      clearTimeout(first)
      let data
      try{data=JSON.parse(bytes.toString())}catch{return socket.close(1008)}
      if(!data||!allowed(data.path,data.body)||typeof data.token!=='string'||!/^[-A-Za-z0-9._~+/=]{1,1024}$/.test(data.token))
        return socket.close(1008)
      const {path,body,token}=data
      const events=path.endsWith('/events')
      try{
        const res=await fetch(base+path,{
          method:body===undefined?'GET':'POST',redirect:'error',signal:controller.signal,
          headers:{Authorization:'Bearer '+token,Accept:events?'text/event-stream':'application/json',
            ...(body===undefined?{}:{'Content-Type':'application/json'})},body
        })
        await send({status:res.status})
        if(!res.ok)await res.body?.cancel()
        else if(res.body){
          const decoder=new TextDecoder('utf-8',{fatal:true})
          for await(const chunk of res.body){
            for(let offset=0;offset<chunk.length;offset+=8192){
              const text=decoder.decode(chunk.subarray(offset,offset+8192),{stream:true})
              if(text)await send({text})
            }
          }
          const tail=decoder.decode()
          if(tail)await send({text:tail})
        }
        clearTimeout(limit)
        if(data.keep===true&&res.ok){
          started=false
          first=setTimeout(()=>socket.terminate(),100000)
          await send({end:true,keep:true})
        }else{
          await send({end:true})
          socket.close(1000)
        }
      }catch{
        if(socket.readyState===WebSocket.OPEN)socket.close(1011)
      }
    })
  })
  return server
}
