import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { loadConfig } from './config.js'
import { Store } from './store.js'

const config = loadConfig()
if (!config.supabase) throw new Error('Configure Supabase before importing.')
const local = new DatabaseSync(join(config.directory,'vendorcheck.sqlite'),{readOnly:true})
const remote = await Store.connect(config)
const tables = ['users','registry','cases','versions','vendors','documents','version_documents','evidence','actions',
  'registry_observations','evaluations','decisions','notifications','audit','automatic_evidence','idempotency']
try {
  local.exec('BEGIN')
  await remote.transaction(async()=>{
    // Never merge into a live installation or overwrite existing records.
    for (const table of tables) if (await remote.get('SELECT 1 FROM '+table+' LIMIT 1')) {
      throw new Error('Import requires empty destination tables. The source is preserved.')
    }
    for (const table of tables) {
      const rows = local.prepare('SELECT * FROM '+table+' ORDER BY rowid').iterate()
      for (const row of rows) {
        if (table==='documents') {
          const key = String(row.storage_key)
          if (!/^[a-zA-Z0-9-]+$/.test(key)) throw new Error('Invalid stored document key.')
          const bytes = await readFile(join(config.directory,'uploads',key))
          const hash = (buffer:Buffer)=>createHash('sha256').update(buffer).digest('hex')
          if (hash(bytes)!==row.hash) throw new Error('Local document failed its integrity check.')
          // A retry may find the same immutable object from a previous partial import.
          try { await remote.storage.put(key,bytes,String(row.media_type)) }
          catch (error) {
            if (hash(await remote.storage.read(key))!==row.hash) throw error
          }
          if (hash(await remote.storage.read(key))!==row.hash) throw new Error('Uploaded document failed its integrity check.')
        }
        const columns = Object.keys(row)
        await remote.run('INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')',...Object.values(row))
      }
    }
  })
  console.log('Existing records and verified document contents imported.')
} finally { local.close(); await remote.close() }
