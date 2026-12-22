import {Failure} from './auth.ts'
export const validId=(value:unknown):value is string =>
  typeof value==='string' && /^[a-zA-Z0-9_:-][a-zA-Z0-9_.:-]{0,199}$/.test(value)
export interface Session {
  id:string; title?:string; platform?:string; lifecycle?:string; scope?:string; secret?:boolean
  updatedAt?:string;origin?:{threadName?:string;threadId?:string;channelName?:string}
}
export function summary(s:Session){
  if(!validId(s.id)||s.secret||s.id.startsWith('secret_')) throw new Failure(403)
  const platform=s.platform || 'unknown'
  const channel=s.origin?.channelName
  const thread=s.origin?.threadName || s.origin?.threadId
  const title=[channel?'#'+channel:'',thread?'↳ '+thread:''].filter(Boolean).join(' ') || s.title || s.id
  return {id:s.id,title:title.slice(0,160),platform,updatedAt:s.updatedAt,
    writable:(platform==='web'||platform==='discord') && s.lifecycle!=='closed'&&s.scope!=='scheduler'}
}
interface Message {id?:string;role:string;content:string;replySuggestions?:unknown;createdAt?:string}
export function page(s:Session & {messages:Message[];nextBefore?:number;hasMore?:boolean},before:number){
  if(!Array.isArray(s.messages))throw new Failure(502)
  const messages=s.messages.flatMap((m,i)=>{
    if(!['assistant','user'].includes(m.role)||typeof m.content!=='string')return []
    const id=String(m.id || [m.createdAt,m.role,before+s.messages.length-i].join('-'))
    const suggestions=Array.isArray(m.replySuggestions)?m.replySuggestions.filter((v):v is string=>typeof v==='string'&&!!v.trim()).slice(0,8):[]
    return [{id,role:m.role,text:compact(m.content),suggestions}]
  })
  return {messages,before:s.hasMore && s.nextBefore && s.nextBefore>before?String(s.nextBefore):undefined}
}

export function compact(content:string){
  return content.split(/(?:^|[\r\n])[ \t]*(?:\[USER PROMPT HOOK CONTEXT\s*:|\[RayNeo iO\] |<xangi_search_preflight\b)/i,1)[0]
    .replace(/<(tool_call|tool_response|system-reminder)\b[^>]*>[\s\S]*?<\/\1>/gi,'').trim()
}
