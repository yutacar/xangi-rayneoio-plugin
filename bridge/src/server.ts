import {createServer,type ServerResponse,type IncomingMessage} from 'node:http'
import {bearer,Failure,type Config} from './auth.ts'
import {Turns,type Turn} from './turns.ts'
import {Host} from './xangi.ts'

async function read(req:IncomingMessage) {
  const chunks:Buffer[]=[]
  let bytes=0
  for await(const buf of req){
    bytes+=buf.length
    if(bytes>65536)throw new Failure(413)
    chunks.push(buf)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString())}catch{throw new Failure(400)}
}
function events(res:ServerResponse,turn:Turn){
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no'})
  const heartbeat=setInterval(()=>res.write(': keepalive\n\n'),20000)
  let previous=''
  const push=()=>{
    const snapshot=turn.snapshot()
    const delta=previous && !turn.endTime && snapshot.text.startsWith(previous)
    const payload=delta?{...snapshot,text:snapshot.text.slice(previous.length)}:snapshot
    res.write('event: '+(delta?'delta':turn.endTime?turn.state:'snapshot')+'\ndata: '+JSON.stringify(payload)+'\n\n')
    previous=snapshot.text
    if(turn.endTime)res.end()
  }
  res.on('close',()=>{clearInterval(heartbeat);turn.listeners.delete(push)})
  turn.listeners.add(push)
  push()
}
export function createBridge(config:Config){
  const host=new Host(config)
  const turns=new Turns(host)
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    const json=(status:number,body:unknown)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(body))
    }
    try{
      if(!bearer(req.headers.authorization,config.auth))throw new Failure(401)
      const {pathname:path,searchParams:params}=new URL(req.url||'/','http://localhost')
      const get=req.method==='GET'
      if(get&&path==='/health')return json(200,{ready:!!(config.device&&config.host&&config.events),
        deviceConfigured:!!config.device,hostConfigured:!!config.host,eventsConfigured:!!config.events})
      if(!path.startsWith('/device/v1/'))throw new Failure(404)
      if(!bearer(req.headers['x-xangi-device-authorization'],config.device))throw new Failure(401)
      const number=(key:string,fallback:number,max:number)=>{
        const value=Number(params.get(key)??fallback)
        if(!Number.isSafeInteger(value)||value<0||value>max)throw new Failure(400)
        return value
      }
      if(get&&path==='/device/v1/warm'){
        const session=params.get('session')
        if(session)await turns.warm(session)
        return json(200,{ok:true})
      }
      if(get&&path==='/device/v1/models')return json(200,await host.models(params.get('refresh')==='1'))
      if(get&&path==='/device/v1/sessions')return json(200,await host.list(number('limit',10,100)||10))
      if(get&&path==='/device/v1/capabilities')return json(200,{closeWebSession:true})
      const close=path.match(/^\/device\/v1\/sessions\/([a-zA-Z0-9_:.%-]+)\/close$/)
      if(req.method==='POST'&&close){
        let id:string
        try{id=decodeURIComponent(close[1])}catch{throw new Failure(400)}
        const body=await read(req)
        if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)throw new Failure(400)
        return json(200,await turns.close(id))
      }
      const history=path.match(/^\/device\/v1\/sessions\/([^/]+)\/messages$/)
      if(get&&history)return json(200,await host.detail(decodeURIComponent(history[1]),number('limit',30,30)||30,number('before',0,10000000)))
      if(req.method==='POST'&&path==='/device/v1/turns'){
        const data=await read(req)
        const turn=await turns.submit(data)
        if(data.stream===true)return events(res,turn)
        return json(202,turn.snapshot())
      }
      const match=path.match(/^\/device\/v1\/turns\/([^/]+)(\/events)?$/)
      if(get&&match){
        const turn=await turns.find(decodeURIComponent(match[1]))
        if(match[2])return events(res,turn)
        return json(200,turn.snapshot())
      }
      throw new Failure(404)
    }catch(error){
      if(!res.headersSent)json(error instanceof Failure?error.status:502,{error:'request_failed'})
      else res.end()
    }
  })
  const sweep=setInterval(()=>turns.prune(),30000)
  sweep.unref()
  server.on('close',()=>{clearInterval(sweep);host.pool.close()})
  return server
}
