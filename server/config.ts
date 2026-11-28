import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export type Config = {directory:string, encryptionKey:Buffer, fingerprintKey:Buffer, sessionSecret:string, clock?:()=>Date}
export function loadConfig() {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const key = (label:string) => {
    const value = process.env[label] ?? ''
    if (!/^[a-f\d]{64}$/i.test(value)) throw new Error(`Configure ${label} or run npm run setup.`)
    return Buffer.from(value,'hex')
  }
  const encryptionKey = key('ENCRYPTION_KEY')
  const fingerprintKey = key('FINGERPRINT_KEY')
  const sessionSecret = process.env.SESSION_SECRET ?? ''
  if (encryptionKey.equals(fingerprintKey)||sessionSecret.length<32) throw new Error('Configure distinct keys and a random session secret.')
  return {directory:resolve(process.env.DATA_DIR??'.data'), encryptionKey,fingerprintKey,sessionSecret}
}
