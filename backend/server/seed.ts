import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import bcrypt from 'bcryptjs'
import type { Fields, Kind, User } from '../shared/model.js'
import { Cases } from './cases.js'
import { loadConfig } from './config.js'
import { account, business, companies, fixtureEvidence, type Fixture, registrations, required, syntheticPdf } from './fixtures.js'
import { identityKey } from './rules.js'
import { Store } from './store.js'

const config = loadConfig()
if (config.privateMode) throw new Error('Demo seeding and reset are disabled in private mode.')
const reset = process.argv.includes('--reset')
if (reset && config.supabase) throw new Error('Reset is only available for local SQLite.')
if (reset) {
  const local = resolve('.data')
  if (config.directory!==local || (existsSync(local)&&realpathSync(local)!==local)) throw new Error('Reset is restricted to the workspace .data directory.')
  if (!process.argv.includes('--confirm')) throw new Error('Reset erases local demo cases and uploads. Run npm run demo:reset -- --confirm to proceed.')
  rmSync(local,{force:true,recursive:true})
}
const store = await Store.connect(config)
const cases = new Cases(store)
const vendor:User = {id:'demo-vendor',role:'vendor',email:'vendor@example.test'}
const other:User = {id:'demo-vendor-b',role:'vendor',email:'vendor-b@example.test'}
const reviewer:User = {id:'demo-reviewer',role:'reviewer',email:'reviewer@example.test'}
const expected = (c:{version:number,revision:number}) => ({expected_version:c.version,expected_revision:c.revision})
const demoReason = 'Synthetic fixture review performed during demo seeding.'
const writtenUploads:string[] = []
async function seedUser(user:User,key:string) {
  const password = process.env[key]??''
  if (!password || Buffer.byteLength(password)>72) throw new Error(`Set a valid ${key} in .env.`)
  await store.run('INSERT INTO users VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING',user.id,user.email,user.role,bcrypt.hashSync(password,10),store.now())
}
mkdirSync('demo-fixtures',{recursive:true})
async function seedCase(id:string,fixture:Fixture,options:{owner?:User,omit?:Kind,overrides?:Partial<Record<Kind,Fields>>}={}) {
  if (await store.get('SELECT 1 FROM cases WHERE id=?',id)) return
  const owner = options.owner??vendor
  const fields = business(fixture)
  const docs: {id:string,fields:Fields}[] = []
  await cases.create(owner,id)
  for (const kind of required.filter(kind=>kind!==options.omit)) {
    const extracted = fixtureEvidence(fields,kind,options.overrides?.[kind]??(kind==='company_registration'?{trading_name:''}:{}))
    const name = `${fixture}-${kind}.pdf`
    const bytes = syntheticPdf(kind,extracted)
    writeFileSync(join('demo-fixtures',name),bytes)
    const row = await cases.access(id,owner)
    const uploaded = await cases.upload(row,owner,expected(row),{kind,name,mediaType:'application/pdf',bytes},path=>writtenUploads.push(path))
    docs.push({id:uploaded.document.id,fields:extracted})
  }
  let row = await cases.access(id,owner)
  await cases.save(row,owner,expected(row),{fields,document_ids:docs.map(doc=>doc.id)})
  row = await cases.access(id,owner)
  await cases.submit(row,owner,expected(row))
  for (const doc of docs) {
    row = await cases.access(id,reviewer)
    await cases.review(row,reviewer,expected(row),{document_id:doc.id,reason:demoReason,state:'confirmed',fields:doc.fields})
  }
}
try {
  await store.transaction(async()=>{
    await seedUser(vendor,'VENDOR_PASSWORD')
    await seedUser(other,'VENDOR_B_PASSWORD')
    await seedUser(reviewer,'REVIEWER_PASSWORD')
    for (const fixture of Object.keys(companies) as Fixture[]) {
      await store.run('INSERT INTO registry (identity,state,legal_name) VALUES (?,?,?) ON CONFLICT DO NOTHING',
        identityKey(business(fixture)),fixture==='harbor'?'CLOSED':fixture==='registry'?'UNAVAILABLE':'ACTIVE',companies[fixture])
    }
    await seedCase('VC-0100','clearfield')
    await seedCase('VC-0106','missing',{omit:'tax_certificate'})
    await seedCase('VC-0199','harbor')
    await seedCase('VC-0101','northstar')
    await seedCase('VC-0102','meadow',{overrides:{tax_certificate:{legal_name:'Cedar Office Limited',registration_number:'REG-000999'}}})
    await seedCase('VC-0103','ridge',{owner:other})
    await seedCase('VC-1103','ridge')
    await seedCase('VC-0104','shared')
    await seedCase('VC-0105','brookline',{omit:'tax_certificate'})
    await seedCase('VC-0107','registry')
    await seedCase('VC-0108','expired',{overrides:{bank_proof:{expiry:'2025-01-01'}}})
  })
} catch (error) {
  for (const key of writtenUploads) await store.storage.remove(key)
  throw error
}
const correctionFiles:[string,Kind,Fields][] = [
  ['juniper-tax-correction','tax_certificate',fixtureEvidence(business('missing'),'tax_certificate')],
  ['northstar-trading-link','trading_name_link',fixtureEvidence(business('northstar'),'trading_name_link',{statement:'Northstar Supplies is a trading name of Northstar Trading Limited.'})],
  ['meadow-matching-tax','tax_certificate',fixtureEvidence(business('meadow'),'tax_certificate')],
  ['alder-account-authorization','shared_account_authorization',fixtureEvidence(business('shared'),'shared_account_authorization',{relationship:'Alder and Ridge use a documented group settlement arrangement.',permission:'Ridge authorizes Alder to receive payment through the account stated above.'})],
  ['brookline-tax-correction','tax_certificate',fixtureEvidence(business('brookline'),'tax_certificate')],
  ['brookline-new-bank','bank_proof',fixtureEvidence(business('brookline'),'bank_proof',{account_identifier:account(205)})],
  ['elm-replacement-bank','bank_proof',fixtureEvidence(business('expired'),'bank_proof')]
]
for (const [filename,kind,fields] of correctionFiles) writeFileSync(join('demo-fixtures',`${filename}.pdf`),syntheticPdf(kind,fields))
console.log(`Seeded local users, policy fixtures and cases. ${Object.keys(registrations).length} simulated registry entries.`)
await store.close()
