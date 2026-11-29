import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'
import { DocumentStorage } from './storage.js'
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
  readonly storage:DocumentStorage
  private sqlite?:DatabaseSync
  private pool?:pg.Pool
  private active = new AsyncLocalStorage<pg.PoolClient|DatabaseSync>()
  private queued = Promise.resolve()
  private constructor(readonly config:Config) { this.storage = new DocumentStorage(config) }

  static async connect(config:Config) {
    const store = new Store(config)
    if (config.supabase) {
      const url = new URL(config.supabase.database)
      url.searchParams.delete('sslmode')
      store.pool = new pg.Pool({connectionString:url.href,max:4,connectionTimeoutMillis:15000,
        options:'-c search_path=verifylane,pg_catalog',ssl:{ca:readFileSync(resolve('server/certs/supabase-ca.crt'),'utf8'),rejectUnauthorized:true}})
      await store.transaction(async()=>{
        const client = store.active.getStore() as pg.PoolClient
        await client.query('CREATE SCHEMA IF NOT EXISTS verifylane')
        await client.query('REVOKE ALL ON SCHEMA verifylane FROM PUBLIC, anon, authenticated')
        const existing = await client.query("SELECT to_regclass('verifylane.cases') AS relation")
        if (!existing.rows[0].relation) await client.query(readFileSync(resolve('server/migrations/postgres.sql'),'utf8'))
      })
    } else {
      mkdirSync(config.directory,{recursive:true,mode:0o700})
      const db = new DatabaseSync(join(config.directory,'vendorcheck.sqlite'))
      store.sqlite = db
      db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE')
      try {
        const version = db.prepare('PRAGMA user_version').get()!.user_version as number
        for (const [index,name] of ['001','002'].entries()) if (version<=index) db.exec(readFileSync(resolve('server/migrations',name+'.sql'),'utf8'))
        db.exec('PRAGMA user_version=2; COMMIT')
      } catch (err) { db.exec('ROLLBACK'); throw err }
    }
    await store.storage.initialize()
    return store
  }
  async close() { this.sqlite?.close(); await this.pool?.end() }
  private async query(sql:string,args:SQLInputValue[],write=false) {
    const db = this.active.getStore() ?? this.sqlite ?? this.pool!
    if (db instanceof DatabaseSync) {
      const stmt = db.prepare(sql)
      return write ? {rows:[],changes:stmt.run(...args).changes} : {rows:stmt.all(...args),changes:0}
    }
    let index = 0
    const result = await db.query(sql.replace(/\?/g,()=>'$'+(++index)),args)
    return {rows:result.rows,changes:result.rowCount??0}
  }
  async get<T>(sql:string,...args:SQLInputValue[]) { return (await this.query(sql,args)).rows[0] as T|undefined }
  async all<T>(sql:string,...args:SQLInputValue[]) { return (await this.query(sql,args)).rows as T[] }
  async run(sql:string,...args:SQLInputValue[]) { return this.query(sql,args,true) }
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
  async transaction<T>(fn:()=>Promise<T>):Promise<T> {
    if (this.pool) {
      const client = await this.pool.connect()
      try {
        await client.query('BEGIN')
        // Serialize case decisions across instances, including cross-case bank and identity checks.
        await client.query('SELECT pg_advisory_xact_lock(871342916)')
        const result = await this.active.run(client,fn)
        await client.query('COMMIT')
        return result
      } catch (err) { await client.query('ROLLBACK'); throw err }
      finally { client.release() }
    }
    const previous = this.queued
    let release!:()=>void
    this.queued = new Promise<void>(resolve=>{release=resolve})
    await previous
    const db = new DatabaseSync(join(this.config.directory,'vendorcheck.sqlite'))
    try {
      db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
      const result = await this.active.run(db,fn)
      db.exec('COMMIT')
      return result
    } catch (err) { db.exec('ROLLBACK'); throw err }
    finally { db.close(); release() }
  }
  async idempotent<T>(scope:string,key:string,payload:unknown,fn:()=>Promise<T>) {
    const fingerprint = this.fingerprint(payload)
    const existing = await this.get<{fingerprint:string,response:string}>('SELECT fingerprint,response FROM idempotency WHERE scope=? AND key=?',scope,key)
    if (existing) {
      if (existing.fingerprint!==fingerprint) throw new AppError(409,'IDEMPOTENCY_CONFLICT','This request key was already used with different data.')
      return this.open<T>(existing.response)
    }
    const response = await fn()
    await this.run('INSERT INTO idempotency VALUES (?,?,?,?)',scope,key,fingerprint,this.seal(response))
    return response
  }
}
