import {timingSafeEqual} from 'node:crypto'

export function bearer(header:string|string[]|undefined,secret?:string) {
  if (!secret || typeof header!=='string') return false
  const actual=Buffer.from(header)
  const expected=Buffer.from('Bearer '+secret)
  return actual.length===expected.length && timingSafeEqual(actual,expected)
}

export class Failure extends Error {
  status:number
  constructor(status:number){super('Request failed');this.status=status}
}
export type Config={cacheFile?:string;auth:string;device?:string;host?:string;events?:string;inbox?:string}
