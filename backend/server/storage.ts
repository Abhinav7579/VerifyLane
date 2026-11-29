import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Config } from './config.js'

const bucket = 'verifylane-documents'
export class DocumentStorage {
  constructor(private config:Config) {}
  private async request(path:string, init:RequestInit={}) {
    const remote = this.config.supabase!
    return fetch(remote.url+'/storage/v1/'+path,{...init,signal:AbortSignal.timeout(30000),
      headers:{apikey:remote.key,...init.headers}})
  }
  async initialize() {
    if (!this.config.supabase) return mkdir(join(this.config.directory,'uploads'),{recursive:true,mode:0o700})
    let info = await this.request('bucket/'+bucket)
    if (!info.ok) {
      await this.request('bucket',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:bucket,name:bucket,public:false,file_size_limit:10485760})})
      info = await this.request('bucket/'+bucket)
    }
    if (!info.ok || (await info.json()).public!==false) throw new Error('A private VerifyLane Storage bucket is required.')
  }
  async put(id:string,bytes:Buffer,type:string) {
    if (!this.config.supabase) return writeFile(join(this.config.directory,'uploads',id),bytes,{flag:'wx',mode:0o600})
    const response = await this.request('object/'+bucket+'/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':type},body:new Uint8Array(bytes)})
    if (!response.ok) throw new Error('Private document upload failed ('+response.status+').')
  }
  async read(id:string) {
    if (!this.config.supabase) return readFile(join(this.config.directory,'uploads',id))
    const response = await this.request('object/authenticated/'+bucket+'/'+encodeURIComponent(id))
    if (!response.ok) throw new Error('Private document retrieval failed ('+response.status+').')
    return Buffer.from(await response.arrayBuffer())
  }
  async remove(id:string) {
    if (!this.config.supabase) return unlink(join(this.config.directory,'uploads',id))
    const response = await this.request('object/'+bucket+'/'+encodeURIComponent(id),{method:'DELETE'})
    if (!response.ok) throw new Error('Private document removal failed ('+response.status+').')
  }
}
