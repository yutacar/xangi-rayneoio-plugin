import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {Failure} from './auth.ts'

type Snapshot={revision:string;models:string[];partial:boolean}
const validBackend=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,95}$/.test(v)
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_][a-zA-Z0-9_+.@:/-]{0,255}$/.test(v)
function snapshot(models:string[],partial:boolean):Snapshot{
  const revision=createHash('sha256').update(JSON.stringify([models,partial])).digest('hex')
  return {models,partial,revision}
}
export class Catalog {
  current?:Snapshot
  pending?:Promise<Snapshot>
  file?:string
  constructor(file?:string){
    this.file=file
    if(file)try{
      const data=JSON.parse(readFileSync(file,'utf8'))
      if(Array.isArray(data.models)&&data.models.every((s:string)=>typeof s==='string'&&validBackend(s.split('/')[0])&&s.includes('/')&&validId(s.slice(s.indexOf('/')+1)))){
        const value=snapshot(data.models,!!data.partial)
        if(value.revision===data.revision)this.current=value
      }
    }catch{/* cold start */}
  }
  get(refresh:boolean,request:(path:string)=>Promise<any>){
    if(!refresh&&this.current)return Promise.resolve(this.current)
    return this.pending??=this.discover(request).finally(()=>{this.pending=undefined})
  }
  private async discover(request:(path:string)=>Promise<any>){
    const {allowedBackends}=await request('/api/config')
    if(!Array.isArray(allowedBackends)||!allowedBackends.every(validBackend))throw new Failure(502)
    const names=Array.from(new Set<string>(allowedBackends))
    let partial=false
    const groups=await Promise.all(names.map(async backend=>{
      const prefix=backend+'/'
      try{
        const data=await request('/api/models?backend='+encodeURIComponent(backend))
        if(data.backend!==backend)throw new Failure(502)
        if(data.status==='unsupported')return []
        if(data.status!=='available'||!Array.isArray(data.models))throw new Failure(502)
        const ids:string[]=data.models.map((m:{id:string})=>m?.id).filter(validId)
        if(data.models.length&&!ids.length)throw new Failure(502)
        return ids.map(id=>prefix+id)
      }catch(err){
        // Disabled switching or removed permission must not revive stale choices.
        if(err instanceof Failure&&err.status===403)return []
        partial=true
        return this.current?.models.filter(id=>id.startsWith(prefix))??[]
      }
    }))
    const models=Array.from(new Set(groups.flat()))
    if(partial&&!models.length&&!this.current)throw new Failure(502)
    const result=snapshot(models,partial)
    if(this.file){
      const temp=this.file+'.'+process.pid
      writeFileSync(temp,JSON.stringify(result),{mode:0o600})
      renameSync(temp,this.file)
    }
    this.current=result
    return result
  }
}
