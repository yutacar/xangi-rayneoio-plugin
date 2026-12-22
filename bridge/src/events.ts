import {Failure} from './auth.ts'

interface Event {type:string;thread_id:string;turn_id:string;text?:string;full_text?:string;rayneo?:Record<string,number>}
type Receipt={thread_id:string;turn_id:string}

// One authenticated host, one idle stream per Web thread. Drain while idle,
// but never replay a POST when the upstream stream dies.
class Feed {
  abort=new AbortController()
  ready=Promise.withResolvers<void>()
  failed?:()=>void
  receive?:(item:Event)=>void
  idle?:NodeJS.Timeout
  constructor(url:string,thread:string,remove:()=>void){
    this.pump(url,thread).catch(()=>{}).finally(()=>{
      clearTimeout(this.idle)
      this.abort.abort()
      remove()
      this.ready.reject(new Failure(502))
      this.failed?.()
    })
  }
  async pump(url:string,thread:string){
    const endpoint=new URL(url)
    endpoint.searchParams.set('thread_id',thread)
    const response=await fetch(endpoint,{headers:{Accept:'text/event-stream'},redirect:'error',signal:this.abort.signal})
    if(!response.ok||!response.body)throw new Failure(502)
    const decoder=new TextDecoder()
    let buffer=''
    for await(const chunk of response.body){
      buffer+=decoder.decode(chunk,{stream:true})
      const frames=buffer.split(/\r?\n\r?\n/)
      buffer=frames.pop()!
      if(buffer.length>2_000_000)throw new Failure(502)
      for(const frame of frames){
        const lines=frame.split(/\r?\n/)
        if(lines.some(l=>/^event:\s*ready\s*$/.test(l))){this.ready.resolve();continue}
        if(!this.receive)continue
        const data=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5)).join('\n')
        if(!data)continue
        const event:Event=JSON.parse(data)
        if(event.thread_id===thread)this.receive(event)
      }
    }
  }
}

export class EventPool {
  feeds=new Map<string,Feed>()
  close(){for(const feed of this.feeds.values())feed.abort.abort();this.feeds.clear()}
  async warm(url:string,id:string){
    const thread='web:'+id
    let feed=this.feeds.get(thread)
    if(!feed||feed.abort.signal.aborted){
      if(this.feeds.size>=8)return
      const created=new Feed(url,thread,()=>{if(this.feeds.get(thread)===created)this.feeds.delete(thread)})
      this.feeds.set(thread,created)
      feed=created
    }
    if(feed.receive)return
    clearTimeout(feed.idle)
    const controller=feed.abort
    feed.idle=setTimeout(()=>controller.abort(),90000).unref()
    await feed.ready.promise
  }
  async run(url:string,id:string,signal:AbortSignal,submit:()=>Promise<Receipt>,progress:(text:string)=>void,measure?:(value:Record<string,number>)=>void){
    const thread='web:'+id
    let feed=this.feeds.get(thread)
    if(!feed||feed.abort.signal.aborted){
      feed=new Feed(url,thread,()=>{if(this.feeds.get(thread)===feed)this.feeds.delete(thread)})
      this.feeds.set(thread,feed)
    }
    if(feed.receive)throw new Failure(409)
    clearTimeout(feed.idle)
    let turn='',text='',size=0
    const early:Event[]=[]
    const done=Promise.withResolvers<string>()
    const failed=()=>done.reject(new Failure(502))
    feed.failed=failed
    feed.receive=item=>{
      if(!turn){
        size+=(item.full_text?.length??0)+(item.text?.length??0)
        if(early.length>=2048||size>2_000_000)return failed()
        early.push(item)
        return
      }
      if(item.turn_id!==turn)return
      switch(item.type){
        case 'message.delta':
          text=item.full_text??(text+(item.text||''))
          if(text)progress(text)
          break
        case 'turn.complete':
          if(item.rayneo)measure?.(item.rayneo)
          if(item.text?.trim())done.resolve(item.text)
          else failed()
          break
        case 'turn.aborted':done.reject(new Failure(499));break
        case 'agent.error':failed();break
      }
    }
    signal.addEventListener('abort',failed,{once:true})
    try{
      const receipt=await Promise.race([feed.ready.promise.then(()=>{
        if(feed.abort.signal.aborted||signal.aborted)throw new Failure(502)
        return submit()
      }),done.promise.then(()=>{throw new Failure(502)})])
      if(receipt.thread_id!==thread||!receipt.turn_id)throw new Failure(502)
      turn=receipt.turn_id
      for(const item of early)feed.receive(item)
      early.length=0
      return await done.promise
    }catch(e){
      feed.abort.abort()
      throw e
    }finally{
      signal.removeEventListener('abort',failed)
      feed.receive=undefined
      feed.failed=undefined
      if(this.feeds.size>8)feed.abort.abort()
      else if(!feed.abort.signal.aborted)feed.idle=setTimeout(()=>feed.abort.abort(),90000).unref()
    }
  }
}
