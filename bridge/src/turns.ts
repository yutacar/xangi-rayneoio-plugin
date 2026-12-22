import {Failure} from './auth.ts'
import {validId} from './sessions.ts'
import type {Host} from './xangi.ts'
type Input={requestId:string;sessionId?:string;model?:string;text:string}
type State='waiting'|'streaming'|'complete'|'error'|'aborted'
export class Turn {
  requestId:string
  sessionId:string
  state:State='waiting'
  text=''
  listeners=new Set<()=>void>()
  endTime=0
  timer?:NodeJS.Timeout
  metrics:Record<string,number>={}
  started=performance.now()
  latest=''
  constructor(requestId:string,sessionId:string){this.requestId=requestId;this.sessionId=sessionId}
  snapshot(){return {requestId:this.requestId,sessionId:this.sessionId,state:this.state,text:this.text,...(this.endTime?{metrics:this.metrics}:{})}}
  notify(){for(const fn of this.listeners)fn()}
  progress(text:string){
    this.latest=text
    const publish=()=>{this.timer=undefined;this.text=this.latest;this.state='streaming';this.notify()}
    if(!this.text)publish()
    else this.timer??=setTimeout(publish,text.length<240?45:95)
  }
  finish(state:State,text=''){
    clearTimeout(this.timer)
    this.state=state;this.text=text;this.latest=''
    this.metrics.bridgeMs=Math.round(performance.now()-this.started)
    this.endTime=Date.now()
    this.notify()
  }
}

export class Turns {
  entries=new Map<string,{input:Input;result:Promise<Turn>;turn?:Turn}>()
  host:Host
  active=new Set<string>()
  constructor(host:Host){this.host=host}
  prune(){
    for(const [k,v] of this.entries)if(v.turn?.endTime && Date.now()-v.turn.endTime>=600000)this.entries.delete(k)
  }
  find(id:string){
    this.prune()
    const entry=this.entries.get(id)
    if(!entry)throw new Failure(404)
    return entry.result
  }
  async submit(data:Input){
    if(!data || !validId(data.requestId)||typeof data.text!=='string'||!data.text.trim()||
      Array.from(data.text).length>8000||(data.sessionId!==undefined&&!validId(data.sessionId)))throw new Failure(400)
    this.prune()
    const old=this.entries.get(data.requestId)
    if(old){
      if(old.input.model!==data.model||old.input.text!==data.text||old.input.sessionId!==data.sessionId)throw new Failure(409)
      return old.result
    }
    if(data.model!==undefined && (typeof data.model!=='string'||!this.host.catalog.current?.models.includes(data.model)))throw new Failure(400)
    if(this.entries.size>=100){
      const done=[...this.entries].find(([,v])=>v.turn?.endTime)
      if(!done)throw new Failure(429)
      this.entries.delete(done[0])
    }
    const result=Promise.resolve().then(()=>this.start(data))
    this.entries.set(data.requestId,{input:data,result})
    try{
      const turn=await result
      this.entries.get(data.requestId)!.turn=turn
      return turn
    }catch(error){
      this.entries.delete(data.requestId)
      throw error
    }
  }
  private prepared=new Map<string,{until:number;check:Promise<boolean>}>()
  async warm(id:string){
    if(!validId(id)||id.startsWith('secret_'))throw new Failure(400)
    if(!this.host.config.events||this.active.has(id))return
    const prior=this.prepared.get(id)
    if(prior&&prior.until>Date.now())return
    if(this.prepared.size>=8)this.prepared.delete(this.prepared.keys().next().value!)
    const check=this.host.detail(id,1).then(({session})=>session.platform==='web'&&session.writable).catch(()=>false)
    const entry={until:Date.now()+30000,check}
    this.prepared.set(id,entry)
    if(await check && this.prepared.get(id)===entry)await this.host.pool.warm(this.host.config.events,id)
  }
  async close(id:string){
    this.prepared.delete(id)
    if(this.active.has(id))throw new Failure(409)
    this.active.add(id)
    try{return await this.host.close(id)}
    finally{this.active.delete(id)}
  }
  async start(data:Input){
    const started=performance.now()
    const id=data.sessionId??await this.host.create()
    if(this.active.has(id))throw new Failure(409)
    this.active.add(id)
    let platform='web'
    try{
      // The host inbox still verifies the session's actual lifecycle and scope on every write.
      const prepared=this.prepared.get(id)
      this.prepared.delete(id)
      if(data.sessionId&&!(prepared&&prepared.until>Date.now()&&await prepared.check)){
        const existing=(await this.host.detail(id,1)).session
        if(!existing.writable)throw new Failure(403)
        platform=existing.platform
        if(data.model&&platform!=='web')throw new Failure(400)
      }
    }catch(e){this.active.delete(id);throw e}
    const turn=new Turn(data.requestId,id)
    turn.started=started
    turn.metrics.prepareMs=Math.round(performance.now()-started)
    this.host.send(id,platform,data.text,t=>turn.progress(t),AbortSignal.timeout(300000),data.model,metrics=>{
      for(const name of ['hostMs','backendMs','generationMs','startupMs','cacheHit']){
        const value=metrics[name]
        if(Number.isFinite(value)&&value>=0&&value<=300000)turn.metrics[name]=Math.round(value)
      }
    })
      .then(text=>turn.finish('complete',text),error=>turn.finish(error instanceof Failure&&error.status===499?'aborted':'error'))
      .finally(()=>this.active.delete(id))
    return turn
  }
}
