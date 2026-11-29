import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export type Config = {directory:string, supabase?:{url:string,key:string,database:string}, encryptionKey:Buffer, fingerprintKey:Buffer, sessionSecret:string, clock?:()=>Date, privateMode?:boolean}
export function loadConfig() {
  const localRoot = !existsSync('.env') && existsSync('../dev.mjs') && existsSync('../.env') ? '..' : '.'
  const envFile = resolve(localRoot,'.env')
  if (existsSync(envFile)) process.loadEnvFile(envFile)
  const key = (label:string) => {
    const value = process.env[label] ?? ''
    if (!/^[a-f\d]{64}$/i.test(value)) throw new Error(`Configure ${label} or run npm run setup.`)
    return Buffer.from(value,'hex')
  }
  const encryptionKey = key('ENCRYPTION_KEY')
  const fingerprintKey = key('FINGERPRINT_KEY')
  const sessionSecret = process.env.SESSION_SECRET ?? ''
  if (encryptionKey.equals(fingerprintKey)||sessionSecret.length<32) throw new Error('Configure distinct keys and a random session secret.')
  const privateMode = process.env.VERIFYLANE_MODE==='private' || process.env.NODE_ENV==='production'
  const {DATABASE_URL:database,SUPABASE_URL:url,SUPABASE_SECRET_KEY:keyValue} = process.env
  if ((database || url || keyValue) && !(database && url && keyValue)) throw new Error('Configure DATABASE_URL, SUPABASE_URL and SUPABASE_SECRET_KEY together.')
  const supabase = database && url && keyValue ? {database,url:url.replace(/\/$/,''),key:keyValue} : undefined
  if (!supabase && privateMode && (!process.env.DATA_DIR || resolve(process.env.DATA_DIR)===resolve('.data'))) {
    throw new Error('Set DATA_DIR to a separate private persistent volume.')
  }
  return {supabase,privateMode,directory:resolve(localRoot,process.env.DATA_DIR??'.data'), encryptionKey,fingerprintKey,sessionSecret}
}
