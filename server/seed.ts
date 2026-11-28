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
const reset = process.argv.includes('--reset')
if (reset) {
  const local = resolve('.data')
  if (config.directory!==local || (existsSync(local)&&realpathSync(local)!==local)) throw new Error('Reset is restricted to the workspace .data directory.')
  if (!process.argv.includes('--confirm')) throw new Error('Reset erases local demo cases and uploads. Run npm run demo:reset -- --confirm to proceed.')
  rmSync(local,{force:true,recursive:true})
}
const store = new Store(config)
if (process.argv.includes('--migrate')) {
  console.log('SQLite migrations are current.')
  store.db.close()
  process.exit(0)
}

const cases = new Cases(store)
const vendor:User = {id:'demo-vendor',role:'vendor',email:'vendor@example.test'}
const other:User = {id:'demo-vendor-b',role:'vendor',email:'vendor-b@example.test'}
const reviewer:User = {id:'demo-reviewer',role:'reviewer',email:'reviewer@example.test'}
const expected = (c:{version:number,revision:number}) => ({expected_version:c.version,expected_revision:c.revision})
const demoReason = 'Synthetic fixture review performed during demo seeding.'
const writtenUploads:string[] = []
function seedUser(user:User,key:string) {
  const password = process.env[key]??''
  if (!password || Buffer.byteLength(password)>72) throw new Error(`Set a valid ${key} in .env.`)
  store.run('INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)',user.id,user.email,user.role,bcrypt.hashSync(password,10),store.now())
}
mkdirSync('demo-fixtures',{recursive:true})
function seedCase(id:string,fixture:Fixture,options:{owner?:User,omit?:Kind,overrides?:Partial<Record<Kind,Fields>>}={}) {
  if (store.get('SELECT 1 FROM cases WHERE id=?',id)) return
  const owner = options.owner??vendor
  const fields = business(fixture)
  const docs: {id:string,fields:Fields}[] = []
  cases.create(owner,id)
  for (const kind of required.filter(kind=>kind!==options.omit)) {
    const extracted = fixtureEvidence(fields,kind,options.overrides?.[kind]??(kind==='company_registration'?{trading_name:''}:{}))
    const name = `${fixture}-${kind}.pdf`
    const bytes = syntheticPdf(kind,extracted)
    writeFileSync(join('demo-fixtures',name),bytes)
    const row = cases.access(id,owner)
    const uploaded = cases.upload(row,owner,expected(row),{kind,name,mediaType:'application/pdf',bytes},path=>writtenUploads.push(path))
    docs.push({id:uploaded.document.id,fields:extracted})
  }
  let row = cases.access(id,owner)
  cases.save(row,owner,expected(row),{fields,document_ids:docs.map(doc=>doc.id)})
  row = cases.access(id,owner)
  cases.submit(row,owner,expected(row))
  for (const doc of docs) {
    row = cases.access(id,reviewer)
    cases.review(row,reviewer,expected(row),{document_id:doc.id,reason:demoReason,state:'confirmed',fields:doc.fields})
  }
}
try {
  store.transaction(()=>{
    seedUser(vendor,'VENDOR_PASSWORD')
    seedUser(other,'VENDOR_B_PASSWORD')
    seedUser(reviewer,'REVIEWER_PASSWORD')
    for (const fixture of Object.keys(companies) as Fixture[]) {
      store.run('INSERT OR IGNORE INTO registry (identity,state,legal_name) VALUES (?,?,?)',
        identityKey(business(fixture)),fixture==='harbor'?'CLOSED':fixture==='registry'?'UNAVAILABLE':'ACTIVE',companies[fixture])
    }
    seedCase('VC-0100','clearfield')
    seedCase('VC-0106','missing',{omit:'tax_certificate'})
    seedCase('VC-0199','harbor')
    seedCase('VC-0101','northstar')
    seedCase('VC-0102','meadow',{overrides:{tax_certificate:{legal_name:'Cedar Office Limited',registration_number:'REG-000999'}}})
    seedCase('VC-0103','ridge',{owner:other})
    seedCase('VC-1103','ridge')
    seedCase('VC-0104','shared')
    seedCase('VC-0105','brookline',{omit:'tax_certificate'})
    seedCase('VC-0107','registry')
    seedCase('VC-0108','expired',{overrides:{bank_proof:{expiry:'2025-01-01'}}})
  })
} catch (error) {
  for (const path of writtenUploads) rmSync(path,{force:true})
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
store.db.close()
