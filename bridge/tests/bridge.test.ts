import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {createBridge} from '../src/server.ts'
const both={authorization:'Bearer parent','x-xangi-device-authorization':'Bearer glasses'}
const requestId='rayneo-request-0001'
async function listen(t,server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  return 'http://127.0.0.1:'+server.address().port
}
async function setup(t){
  const calls=[]
  let stream,failHistory=false
  const host=await listen(t,createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost')
    const path=url.pathname
    let raw=''
    for await(const chunk of req)raw+=chunk
    const body=raw?JSON.parse(raw):undefined
    calls.push({path,body,auth:req.headers.authorization})
    const json=data=>res.end(JSON.stringify(data))
    if(path==='/api/config')return json({allowedBackends:['antigravity','local-llm']})
    if(path==='/api/models'){
      const backend=url.searchParams.get('backend')
      return json({backend,status:'available',models:[{id:'org/qwen:35b',description:'private'}]})
    }
    if(path==='/api/events/stream'){
      assert.equal(url.searchParams.get('thread_id'),'web:new')
      stream=res
      res.writeHead(200,{'content-type':'text/event-stream'})
      res.write('event: ready\ndata: {}\n\n')
    }else if(path==='/api/device/inbox'){
      assert.equal(body.appSessionId,'new')
      assert.equal(req.headers.authorization,'Bearer inbox')
      const send=(type,text,id='mine',thread='web:new')=>stream.write('data: '+JSON.stringify({type,text,thread_id:thread,turn_id:id,rayneo:{hostMs:11,backendMs:29}})+'\n\n')
      send('turn.complete','wrong','other')
      send('turn.complete','wrong','mine','web:wrong')
      send('message.delta','途中')
      send('turn.complete','確定した答え')
      await new Promise(r=>setTimeout(r,15))
      res.statusCode=202
      json({accepted:true,thread_id:'web:new',turn_id:'mine'})
    }else if(path==='/api/sessions'&&body)json({sessionId:'new'})
    else if(path==='/api/sessions')json({sessions:[{id:'new',title:'会話',platform:'web',content:'private'},{id:'dc',platform:'discord',origin:{threadName:'開発',channelName:'雑談'}},{id:'sl',platform:'slack'}]})
    else if(path.endsWith('/discord-continue')){
      failHistory=true
      await new Promise(r=>setTimeout(r,25));json({response:'Discord回答'})
    }else if(failHistory){res.writeHead(500);res.end()}
    else{
      const before=Number(url.searchParams.get('before'))
      const messages=Array.from({length:31},(_,i)=>({id:String(i),role:'assistant',content:'本文'+i,replySuggestions:['続けて']}))
      json({id:path.split('/').pop(),platform:path.endsWith('/dc')?'discord':path.endsWith('/sl')?'slack':'web',messages:messages.slice(Math.max(0,1-before),31-before),nextBefore:before?null:30,hasMore:!before})
    }
  }))
  const url=await listen(t,createBridge({auth:'parent',device:'glasses',host,events:host+'/api/events/stream',inbox:'inbox'}))
  const get=(path,headers=both)=>fetch(url+path,{headers})
  const post=(body)=>fetch(url+'/device/v1/turns',{method:'POST',headers:both,body:JSON.stringify(body)})
  return {url,get,post,calls}
}
test('management is isolated and both credentials are required',async t=>{
  const {get,calls}=await setup(t)
  const parent={authorization:both.authorization}
  assert.equal((await get('/health',parent)).status,200)
  for(const h of [{},parent,{'x-xangi-device-authorization':both['x-xangi-device-authorization']}])
    assert.equal((await get('/device/v1/sessions',h)).status,401)
  assert.equal((await get('/device/health')).status,404)
  assert.equal(calls.length,0)
})
test('compact sessions, thread label, read-only Slack and message pages',async t=>{
  const {get,post,calls}=await setup(t)
  const {sessions}=await (await get('/device/v1/sessions')).json()
  assert.equal(sessions[0].content,undefined)
  assert.match(sessions[1].title,/開発/)
  assert.equal(sessions[2].writable,false)
  const path='/device/v1/sessions/new/messages?limit=30'
  const a=await (await get(path)).json()
  const b=await (await get(path+'&before='+a.before)).json()
  assert.equal(a.messages.length,30);assert.equal(b.messages.length,1)
  assert.equal(new Set([...b.messages,...a.messages].map(m=>m.id)).size,31)
  assert.equal((await post({requestId,sessionId:'sl',text:'blocked'})).status,403)
  assert.equal(calls.filter(c=>c.body).length,0)
})
test('concurrent retries reserve one web session and one inbox turn, match early events and replay terminal state',async t=>{
  const {get,post,calls}=await setup(t)
  const data={requestId,text:'日本語'}
  const results=await Promise.all([post(data),post(data)])
  for(const result of results)assert.equal(result.status,202)
  assert.equal((await post({...data,text:'other'})).status,409)
  const path='/device/v1/turns/'+requestId
  const stream=await (await get(path+'/events')).text()
  assert.match(stream,/確定した答え/);assert.doesNotMatch(stream,/wrong/)
  assert.equal((await (await get(path)).json()).state,'complete')
  assert.match(await (await get(path+'/events')).text(),/complete/)
  assert.equal(calls.filter(c=>c.path==='/api/sessions'&&c.body).length,1)
  assert.equal(calls.filter(c=>c.path==='/api/device/inbox').length,1)
  assert.deepEqual(calls.find(c=>c.path==='/api/device/inbox').body,{appSessionId:'new',source:'rayneo-io',text:'日本語'})
})
test('Discord returns 202, then preserves response despite history failure',async t=>{
  const {get,post}=await setup(t)
  const res=await post({requestId,text:'hi',sessionId:'dc'})
  assert.equal(res.status,202)
  assert.match(await (await get('/device/v1/turns/'+requestId+'/events')).text(),/Discord回答/)
})
test('entrypoint reports schema v2 readiness and exits on stdin close',async t=>{
  const child=spawn('../scripts/xangi-extension',['serve','--workspace',process.cwd()],{env:{...process.env,XANGI_EXTENSION_AUTH_TOKEN:'parent',RAYNEO_DEVICE_TOKEN:'glasses',XANGI_EXTENSION_HOST_URL:'http://127.0.0.1:1',XANGI_EXTENSION_EVENTS_URL:'http://127.0.0.1:1/api/events/stream'}})
  t.after(()=>child.kill())
  const ready=JSON.parse(String((await once(child.stdout,'data'))[0]))
  assert.equal(ready.event,'ready');assert.equal(ready.schemaVersion,2)
  assert.equal(ready.workspace,process.cwd())
  assert.equal((await fetch(ready.baseUrl+'/health',{headers:both})).status,200)
  const exit=once(child,'exit')
  child.stdin.end()
  await exit
  await assert.rejects(fetch(ready.baseUrl+'/health'))
})

test('session closure requires both credentials, is limited to idle Web chats and never forces or deletes',async t=>{
  const calls=[]
  const host=await listen(t,createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost')
    const id=decodeURIComponent(url.pathname.split('/')[3])
    if(req.method==='GET'){
      res.end(JSON.stringify({id,platform:id==='dc'?'discord':'web',secret:id==='private',
        lifecycle:id==='done'?'closed':id==='unknown'?undefined:'open',isActive:id==='busy'}))
      return
    }
    let body=''
    for await(const chunk of req)body+=chunk
    calls.push([req.method,url.pathname,JSON.parse(body)])
    if(id==='race'){res.writeHead(409);res.end();return}
    if(id==='invalid'){res.end('{}');return}
    res.end(JSON.stringify({ok:true,lifecycle:'closed'}))
  }))
  const url=await listen(t,createBridge({auth:'parent',device:'glasses',host}))
  const post=(id,body={},headers=both)=>fetch(url+'/device/v1/sessions/'+id+'/close',{method:'POST',headers,body:JSON.stringify(body)})
  const caps=await fetch(url+'/device/v1/capabilities',{headers:both})
  assert.equal((await caps.json()).closeWebSession,true)
  for(const auth of [{},{authorization:both.authorization},{'x-xangi-device-authorization':'Bearer glasses'}])
    assert.equal((await post('allowed',{},auth)).status,401)
  assert.equal((await post('allowed',{force:true})).status,400)
  for(const name of ['dc','private','unknown'])assert.equal((await post(name)).status,403)
  assert.equal((await post('busy')).status,409)
  assert.equal((await post('done')).status,200)
  assert.deepEqual(calls,[])
  const ok=await post('owned:abc')
  assert.deepEqual(await ok.json(),{ok:true,lifecycle:'closed',sessionId:'owned:abc'})
  assert.deepEqual(calls,[['POST','/api/sessions/owned%3Aabc/close',{force:false}]])
  assert.equal((await post('race')).status,409)
  assert.equal((await post('invalid')).status,502)
})

test('a second turn in the same session reuses the event stream',async t=>{
  const {get,post,calls}=await setup(t)
  for(const id of ['first','second']){
    assert.equal((await post({requestId:id,text:id,sessionId:'new'})).status,202)
    assert.match(await (await get('/device/v1/turns/'+id+'/events')).text(),/確定した答え/)
  }
  assert.equal(calls.filter(c=>c.path==='/api/events/stream').length,1)
  assert.equal(calls.filter(c=>c.path==='/api/device/inbox').length,2)
})
test('compact history and RayNeo policy',async()=>{
  const {compact}=await import('../src/sessions.ts')
  const {rayneoPolicy}=await import('../../host/rayneo-policy.ts')
  assert.equal(compact('hello\n[RayNeo iO] hidden\n[USER PROMPT HOOK CONTEXT: search]\nraw'),'hello')
  assert.equal(compact('<tool_call>json</tool_call>Answer'),'Answer')
  for(const text of ['詳しく','もっとくわしく教えて','in detail','详细说明']){
    const mode=rayneoPolicy(text,{})
    assert.equal(mode.detail,true)
    assert.doesNotMatch(mode.guide,/200/)
  }
  assert.match(rayneoPolicy('こんにちは',{}).guide,/200/)
  assert.equal(rayneoPolicy('今日の天気は？',{}).skip,true)
  assert.equal(rayneoPolicy('以前の会話を翻訳',{}).skip,false)
  assert.equal(rayneoPolicy('翻訳',{XANGI_RAYNEO_PREFLIGHT:'always'}).skip,false)
  assert.deepEqual(rayneoPolicy('hi',{}).defaults,{})
  assert.deepEqual(rayneoPolicy('hi',{XANGI_RAYNEO_BACKEND:'other'}).defaults,{defaultBackend:'other'})
  assert.deepEqual(rayneoPolicy('hi',{XANGI_RAYNEO_MODEL:'fast',XANGI_RAYNEO_BACKEND:'antigravity'}).defaults,{defaultModel:'fast',defaultBackend:'antigravity'})
})

test('model list, allowlist and request replay preserve the selected model',async t=>{
  const {get,post,calls}=await setup(t)
  const {models}=await (await get('/device/v1/models')).json()
  assert.deepEqual(models,['antigravity/org/qwen:35b','local-llm/org/qwen:35b'])
  assert.equal((await get('/device/v1/models',{})).status,401)
  await (await get('/device/v1/models')).json()
  assert.equal(calls.filter(c=>c.path==='/api/models').length,2)
  await (await get('/device/v1/models?refresh=1')).json()
  assert.equal(calls.filter(c=>c.path==='/api/models').length,4)
  models.reverse()
  const data={requestId,text:'こんにちは',model:models[0]}
  assert.equal((await post({...data,model:'unknown'})).status,400)
  assert.equal((await post(data)).status,202)
  assert.equal((await post({...data,model:models[1]})).status,409)
  await (await get('/device/v1/turns/'+requestId+'/events')).text()
  const {body}=calls.find(c=>c.path==='/api/device/inbox')
  assert.equal(body.rayneoModel,'org/qwen:35b')
  assert.equal(body.rayneoBackend,'local-llm')
  const {rayneoPolicy}=await import('../../host/rayneo-policy.ts')
  assert.deepEqual(rayneoPolicy(body.text,{XANGI_RAYNEO_MODEL:'old'},body.rayneoModel,body.rayneoBackend).defaults,
    {defaultBackend:'local-llm',defaultModel:'org/qwen:35b'})
})

test('cache survives extension restart and transient errors, removes deselected backends',async t=>{
  const {Catalog}=await import('../src/catalog.ts')
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const dir=mkdtempSync(tmpdir()+'/xangi-cache-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=dir+'/models'
  const cold=new Catalog(file)
  let count=0,allowedBackends=['local-llm','other']
  const request=async path=>{
    if(path==='/api/config'){count++;return {allowedBackends}}
    const backend=path.split('=')[1]
    return {backend,status:count>1&&backend==='local-llm'?'unavailable':'available',models:[{id:'m:1'}]}
  }
  await Promise.all([cold.get(false,request),cold.get(false,request)])
  const warm=new Catalog(file)
  assert.equal((await warm.get(false,request)).models.length,2)
  assert.equal(count,1)
  allowedBackends=['local-llm']
  const partial=await warm.get(true,request)
  assert.equal(partial.partial,true)
  assert.deepEqual(partial.models,['local-llm/m:1'])
  await assert.rejects(warm.get(true,async()=>{throw Error()}))
  assert.deepEqual(warm.current,partial)
  allowedBackends=[]
  assert.deepEqual((await warm.get(true,request)).models,[])
})

test('streaming POST sends one prompt, exposes timings and permits read-only recovery',async t=>{
  const {get,post,calls}=await setup(t)
  assert.equal((await get('/device/v1/warm',{})).status,401)
  assert.equal((await get('/device/v1/warm')).status,200)
  assert.equal(calls.length,0)
  const response=await post({requestId,text:'hello',stream:true})
  assert.match(response.headers.get('content-type'),/event-stream/)
  const body=await response.text()
  assert.match(body,/event: snapshot/)
  assert.match(body,/確定した答え/)
  const complete=await (await get('/device/v1/turns/'+requestId)).json()
  assert.equal(complete.metrics.hostMs,11)
  assert.ok(complete.metrics.bridgeMs>=complete.metrics.prepareMs)
  assert.equal(calls.filter(c=>c.path==='/api/device/inbox').length,1)
})
test('short general questions skip only preflight, personal context and explicit detail retain it',async()=>{
  const {rayneoPolicy}=await import('../../host/rayneo-policy.ts')
  for(const q of ['相対性理論って何？','define gravity','什么是量子力学'])assert.equal(rayneoPolicy(q,{}).skip,true)
  for(const q of ['この資料の意味','how many meetings in my calendar','詳しく翻訳して','以前の天気'])assert.equal(rayneoPolicy(q,{}).skip,false)
})
test('session warm reuses validated detail and feed without submitting input',async t=>{
  const {get,post,calls}=await setup(t)
  assert.equal((await get('/device/v1/warm?session=secret_private')).status,400)
  assert.equal((await get('/device/v1/warm?session=new')).status,200)
  assert.equal(calls.filter(c=>c.path==='/api/device/inbox').length,0)
  assert.equal(calls.filter(c=>c.path==='/api/events/stream').length,1)
  assert.equal((await post({requestId,text:'hello',sessionId:'new'})).status,202)
  assert.equal(calls.filter(c=>c.path==='/api/sessions/new').length,1)
  assert.equal(calls.filter(c=>c.path==='/api/events/stream').length,1)
})
