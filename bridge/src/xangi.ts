import {Failure,type Config} from './auth.ts'
import {summary,validId,page,type Session} from './sessions.ts'
import {EventPool} from './events.ts'

import {Catalog} from './catalog.ts'

export class Host {
  catalog:Catalog
  models(refresh=false){return this.catalog.get(refresh,path=>this.request(path))}
  pool=new EventPool()
  config:Config
  constructor(config:Config){this.config=config;this.catalog=new Catalog(config.cacheFile)}
  async request(path:string,body?:object,signal=AbortSignal.timeout(15000)){
    if(!this.config.host) throw new Failure(503)
    const headers:Record<string,string>={'Content-Type':'application/json'}
    if(path==='/api/device/inbox' && this.config.inbox)headers.Authorization='Bearer '+this.config.inbox
    const res=await fetch(new URL(path,this.config.host),{method:body?'POST':'GET',headers,signal,
      redirect:'error',body:body?JSON.stringify(body):undefined})
    if(!res.ok){await res.body?.cancel();throw new Failure([403,404,409].includes(res.status)?res.status:502)}
    return res.json()
  }
  async list(limit:number){
    const data=await this.request('/api/sessions?limit='+limit)
    return {sessionWarm:true,streamSubmit:true,catalogRevision:this.catalog.current?.revision??'',sessions:(data.sessions as Session[]).filter(s=>validId(s.id)&&!s.secret&&!s.id.startsWith('secret_')).slice(0,limit).map(summary)}
  }
  async detail(id:string,limit=30,before=0){
    if(!validId(id))throw new Failure(400)
    const result=await this.request('/api/sessions/'+encodeURIComponent(id)+'?limit='+limit+'&before='+before)
    if(result.id!==id)throw new Failure(404)
    return {session:summary(result),...page(result,before)}
  }
  async close(id:string){
    if(!validId(id)||id.startsWith('secret_'))throw new Failure(400)
    const path='/api/sessions/'+encodeURIComponent(id)
    const item=await this.request(path+'?limit=1&before=0')
    if(item.id!==id)throw new Failure(404)
    if(item.platform!=='web'||item.secret||item.scope==='scheduler')throw new Failure(403)
    if(item.lifecycle!=='closed'){
      if(item.lifecycle!=='open')throw new Failure(403)
      if(item.isActive)throw new Failure(409)
      const result=await this.request(path+'/close',{force:false})
      if(result?.ok!==true||result.lifecycle!=='closed')throw new Failure(502)
    }
    return {ok:true,sessionId:id,lifecycle:'closed'}
  }
  async create(){
    if(!this.config.events)throw new Failure(503)
    const {sessionId}=await this.request('/api/sessions',{})
    if(!validId(sessionId))throw new Failure(502)
    return sessionId as string
  }
  async send(id:string,platform:string,text:string,progress:(text:string)=>void,signal:AbortSignal,model?:string,measure?:(value:Record<string,number>)=>void){
    if(platform==='discord'){
      const {response}=await this.request('/api/sessions/'+encodeURIComponent(id)+'/discord-continue',{message:text},signal)
      if(typeof response!=='string'||!response.trim())throw new Failure(502)
      return response
    }
    if(platform!=='web'||!this.config.events)throw new Failure(503)
    return this.pool.run(this.config.events,id,signal,()=>this.request('/api/device/inbox',
      {appSessionId:id,source:'rayneo-io',text,rayneoBackend:model?.split('/')[0],rayneoModel:model?.slice(model.indexOf('/')+1)},signal),progress,measure)
  }
}
