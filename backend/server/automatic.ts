import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { DocumentStorage } from './storage.js'
import { z } from 'zod'
import { evidenceFields, kinds, type Kind, type Fields } from '../shared/model.js'

export async function extractEvidence(storage:DocumentStorage,docs:{id:string,kind:Kind,storage_key:string,media_type:string}[]) {
  const selected = docs.filter(d=>d.media_type==='application/pdf' && ['company_registration','tax_certificate','bank_proof'].includes(d.kind))
  if (!selected.length) return {}
  const directory = await mkdtemp(join(tmpdir(),'verifylane-reader-'))
  try {
    for (const doc of selected) await writeFile(join(directory,doc.storage_key),await storage.read(doc.storage_key),{mode:0o600})
    const input = selected.map(d=>({
      id:d.id,path:join(directory,d.storage_key),title:kinds[d.kind],allowed:evidenceFields[d.kind],
      required:evidenceFields[d.kind].filter(key=>key!=='expiry'&&key!=='trading_name')
    }))
    const result = spawnSync('python',['server/read-evidence.py'],{
      input:JSON.stringify(input),encoding:'utf8',timeout:8000,maxBuffer:131072,windowsHide:true
    })
    if (result.status!==0) return {}
    const parsed:Record<string,Fields|null> = JSON.parse(result.stdout)
    return Object.fromEntries(Object.entries(parsed).filter((entry):entry is [string,Fields]=>{
      const fields = entry[1]
      return !!fields && (!fields.expiry || z.iso.date().safeParse(fields.expiry).success)
    }))
  } finally { await rm(directory,{recursive:true,force:true}) }
}
