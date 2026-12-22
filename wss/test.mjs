import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:http'
import WebSocket from 'ws'
import {allowed,gateway} from './gateway.mjs'

test('fixed device routes only',()=>{
  for(const path of ['/','/health','/sessions?limit=1&x=2','/turns/../events','/turns/%2F','/turns/a?token=x','/turns/../a','https://example.com','/sessions/x/close'])
    assert.equal(allowed(path),false,path)
  assert.equal(allowed('/sessions/a/close','{"other":true}'),false)
  assert.equal(allowed('/sessions/a%3Ab/messages?limit=1&before=45'),true)
  assert.equal(allowed('/warm?session=chat%3A1'),true)
  assert.equal(allowed('/warm?session=abc&extra=xxx'),false)
  assert.equal(allowed('/warm?session=abc','{}'),false)
  assert.equal(allowed('/turns/id/events','{}'),false)
})

test('loopback TLS + WSS, auth, streaming, two turns, history, close and redirect refusal',{timeout:12000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wss-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:P-256','-sha256','-nodes','-days','1',
    '-keyout',join(dir,'key'),'-out',join(dir,'cert'),'-subj','/CN=Test','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'})
  const cert=readFileSync(join(dir,'cert')),key=readFileSync(join(dir,'key'))
  const prefix='/api/devices/xangi-rayneo-io/v1'
  const posts=[]
  let redirected=false,redirect=false,closed=false
  const session={id:'chat:1',platform:'web',title:'青い鳥',writable:true}
  const received=Promise.withResolvers()
  const upstream=createServer(async(req,res)=>{
    if(req.url==='/redirect'){redirected=true;return res.end()}
    assert.ok(req.url.startsWith(prefix+'/'))
    const path=req.url.slice(prefix.length)
    if(req.headers.authorization!=='Bearer good'){res.writeHead(401);return res.end('unauthorized')}
    if(redirect){res.writeHead(307,{Location:'/redirect'});return res.end()}
    if(path==='/models?refresh=1'||path==='/models')return res.end(JSON.stringify({revision:'123',models:['local-llm/org/qwen:35b'],partial:false}))
    if(path==='/warm')return res.end('{"ok":true}')
    if(path==='/sessions?limit=1')return res.end('{"sessions":[],"streamSubmit":true}')
    if(path.startsWith('/sessions/chat%3A1/messages?limit='))return res.end(JSON.stringify({session,messages:[]}))
    if(path==='/sessions/chat%3A1/close'&&req.method==='POST'){
      closed=true
      return res.end(JSON.stringify({ok:true,sessionId:session.id,lifecycle:'closed'}))
    }
    let data=''
    for await(const chunk of req)data+=chunk
    if(path==='/turns'&&req.method==='POST')posts.push(JSON.parse(data))
    const frame={sessionId:session.id,requestId:posts.at(-1).requestId,state:'waiting',text:''}
    if(path==='/turns'&&!posts.at(-1).stream){res.writeHead(202);return res.end(JSON.stringify(frame))}
    if(path==='/turns'||path==='/turns/'+frame.requestId+'/events'){
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.write('event: snapshot\ndata: '+JSON.stringify({...frame,state:'streaming',text:'青い'})+'\n\n')
      await received.promise
      const text='青い鳥🌸'.repeat(3000)
      return res.end('event: complete\ndata: '+JSON.stringify({...frame,state:'complete',text})+'\n\n')
    }
    res.writeHead(404);res.end()
  })
  upstream.listen(0,'127.0.0.1')
  await once(upstream,'listening')
  t.after(()=>{upstream.closeAllConnections();upstream.close()})
  const server=gateway({cert,key},upstream.address().port)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  async function connect(){
    const ws=new WebSocket('wss://127.0.0.1:'+server.address().port+'/xangi',{ca:cert})
    t.after(()=>ws.terminate())
    await once(ws,'open')
    return ws
  }
  function request(ws,path,body,token='good'){
    return new Promise((resolve,reject)=>{
      let status, text=''
      function cleanup(){ws.off('message',message);ws.off('close',close)}
      function close(code){cleanup();reject(new Error('closed '+code))}
      function message(data){
        const frame=JSON.parse(data.toString())
        if(frame.status)status=frame.status
        if(frame.text){
          text+=frame.text
          if(text.includes('青い'))received.resolve()
        }
        if(frame.end){cleanup();resolve({status,text,keep:frame.keep})}
      }
      ws.on('message',message)
      ws.once('close',close)
      ws.send(JSON.stringify({path,body,token,keep:true}))
    })
  }
  const denied=await request(await connect(),'/sessions?limit=1',undefined,'bad')
  assert.equal(denied.status,401)
  assert.equal(denied.text,'')
  const ws=await connect()
  const get=async path=>JSON.parse((await request(ws,path)).text)
  assert.deepEqual((await get('/sessions?limit=1')).sessions,[])
  for(const path of ['/models','/models?refresh=1'])
    assert.deepEqual((await get(path)).models,['local-llm/org/qwen:35b'])
  assert.equal((await get('/warm')).ok,true)
  for(const question of ['質問','続き']){
    const body={requestId:String(posts.length+1),stream:true,question}
    if(posts.length)body.sessionId=session.id
    const reply=await request(ws,'/turns',JSON.stringify(body))
    assert.equal(reply.status,200)
    assert.equal(reply.keep,true)
    assert.deepEqual(posts.at(-1),body)
    const events=reply.text.trim().split('\n\n').map(s=>JSON.parse(s.split('data: ')[1]))
    assert.deepEqual(events.map(e=>e.text),['青い','青い鳥🌸'.repeat(3000)])
  }
  assert.equal(posts.length,2)
  assert.deepEqual((await get('/sessions/chat%3A1/messages?limit=1')).session,session)
  await request(ws,'/sessions/chat%3A1/close','{}')
  assert.equal(closed,true)
  redirect=true
  await assert.rejects(get('/sessions?limit=1'),/closed 1011/)
  assert.equal(redirected,false)
})
