import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { Config } from './config.js'

export class AppError extends Error {
  constructor(public status:number, public code:string, message:string, public fields?:Record<string,string>) { super(message) }
}
const stable = (value:unknown):string => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value==='object') return `{${Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>`${JSON.stringify(key)}:${stable(v)}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}
export class Store {
  readonly db:DatabaseSync
  readonly uploads:string
  constructor(readonly config:Config) {
    this.uploads = join(config.directory,'uploads')
    mkdirSync(this.uploads,{recursive:true,mode:0o700})
    this.db = new DatabaseSync(join(config.directory,'vendorcheck.sqlite'))
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
    this.transaction(()=>{
      const version = this.get<{user_version:number}>('PRAGMA user_version')!.user_version
      if (version<1) {
        this.db.exec(readFileSync(resolve('server/migrations/001.sql'),'utf8'))
        this.db.exec('PRAGMA user_version=1')
      }
    })
  }
  get<T>(sql:string,...args:SQLInputValue[]) { return this.db.prepare(sql).get(...args) as T|undefined }
  all<T>(sql:string,...args:SQLInputValue[]) { return this.db.prepare(sql).all(...args) as T[] }
  run(sql:string,...args:SQLInputValue[]) { return this.db.prepare(sql).run(...args) }
  now() { return (this.config.clock?.()??new Date()).toISOString() }
  fingerprint(value:unknown) { return createHmac('sha256',this.config.fingerprintKey).update(stable(value)).digest('hex') }
  seal(value:unknown) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm',this.config.encryptionKey,iv)
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
    return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')
  }
  open<T>(value:string):T {
    const bytes = Buffer.from(value,'base64')
    const decipher = createDecipheriv('aes-256-gcm',this.config.encryptionKey,bytes.subarray(0,12))
    decipher.setAuthTag(bytes.subarray(12,28))
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8')) as T
  }
  transaction<T>(fn:()=>T):T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  idempotent<T>(scope:string,key:string,payload:unknown,fn:()=>T) {
    const fingerprint = this.fingerprint(payload)
    const existing = this.get<{fingerprint:string,response:string}>('SELECT fingerprint,response FROM idempotency WHERE scope=? AND key=?',scope,key)
    if (existing) {
      if (existing.fingerprint!==fingerprint) throw new AppError(409,'IDEMPOTENCY_CONFLICT','This request key was already used with different data.')
      return this.open<T>(existing.response)
    }
    const response = fn()
    this.run('INSERT INTO idempotency VALUES (?,?,?,?)',scope,key,fingerprint,this.seal(response))
    return response
  }
}
