import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, it } from 'node:test'
import bcrypt from 'bcryptjs'
import type { CaseDetail, DocumentInfo, Fields, Kind, Notification, User, VersionDetail } from '../shared/model.js'
import { createApi } from '../server/api.js'
import { Cases } from '../server/cases.js'
import { account, business, companies, fixtureEvidence, type Fixture, required, syntheticPdf } from '../server/fixtures.js'
import { identityKey } from '../server/rules.js'
import { Store } from '../server/store.js'

const expected = (c:{version:number,revision:number})=>({expected_version:c.version,expected_revision:c.revision})
const password = 'test-password'
const passwordHash = bcrypt.hashSync(password,4)
const owner:User = {id:'vendor-a',email:'a@example.test',role:'vendor'}
const other:User = {id:'vendor-b',email:'b@example.test',role:'vendor'}
const reviewer:User = {id:'reviewer',email:'reviewer@example.test',role:'reviewer'}
let directory:string, store:Store, cases:Cases, server:Server, origin:string, now:Date
let cookies:Map<string,string>
type Options = {user?:User,method?:string,body?:unknown,status?:number,key?:string,header?:boolean}

async function request<T>(path:string,{user=owner,method='GET',body,status=200,key=randomUUID(),header=true}:Options={}):Promise<T> {
  const headers:Record<string,string> = {}
  if (cookies.has(user.id)) headers.cookie=cookies.get(user.id)!
  if (header) headers['X-VendorCheck']='1'
  if (method==='POST') headers['Idempotency-Key']=key
  if (body!==undefined&&!(body instanceof FormData)) headers['Content-Type']='application/json'
  const response = await fetch(`${origin}/api${path}`,{method,headers,
    body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body)})
  const text = await response.text()
  assert.equal(response.status,status,`${method} ${path} ${text.slice(0,500)}`)
  const cookie = response.headers.get('set-cookie')
  if (cookie) cookies.set(user.id,cookie.split(';')[0])
  return (response.headers.get('content-type')?.includes('application/json')?JSON.parse(text):text) as T
}

async function draft(fields:Fields,user=owner) {
  const c = await request<CaseDetail>('/cases',{user,method:'POST',body:{},status:201})
  return change(c,{fields},user)
}
const change = (c:CaseDetail,body:object,user=owner) => request<CaseDetail>(`/cases/${c.id}/draft`,{user,method:'PATCH',body:{...expected(c),...body}})
const submit = (c:CaseDetail,user=owner,key?:string) => request<CaseDetail>(`/cases/${c.id}/submit`,{user,method:'POST',body:expected(c),key})
const snapshot = (c:CaseDetail,user=reviewer,version=c.version) => request<VersionDetail>(`/cases/${c.id}/versions/${version}`,{user})
const notifications = (c:CaseDetail) => request<Notification[]>(`/cases/${c.id}/notifications`)
function file(c:CaseDetail,kind:Kind,bytes:Uint8Array<ArrayBufferLike>,name='synthetic.pdf',media='application/pdf') {
  const data = new FormData()
  data.set('expected_version',String(c.version))
  data.set('expected_revision',String(c.revision))
  data.set('kind',kind)
  data.set('file',new Blob([Uint8Array.from(bytes)],{type:media}),name)
  return data
}
async function upload(c:CaseDetail,kind:Kind,fields:Fields,user=owner) {
  const result = await request<{document:DocumentInfo,revision:number}>(`/cases/${c.id}/documents`,{user,method:'POST',status:201,body:file(c,kind,syntheticPdf(kind,fields))})
  return {...c,revision:result.revision,documents:[...c.documents,result.document]}
}
async function prepare(fixture:Fixture, options:{omit?:Kind, overrides?:Partial<Record<Kind,Fields>>,user?:User}={}) {
  const user = options.user??owner
  const fields = business(fixture)
  let c = await draft(fields,user)
  for (const kind of required.filter(kind=>kind!==options.omit)) {
    c = await upload(c,kind,fixtureEvidence(fields,kind,options.overrides?.[kind]??(kind==='company_registration'?{trading_name:''}:{})),user)
  }
  c = await change(c,{document_ids:c.documents.map(doc=>doc.id)},user)
  return submit(c,user)
}
const review = (c:CaseDetail,doc:DocumentInfo,fields:Fields) => request<CaseDetail>(`/cases/${c.id}/evidence-reviews`,{user:reviewer,method:'POST',
  body:{...expected(c),document_id:doc.id,state:'confirmed',fields,reason:'Read the synthetic evidence.'}})
async function reviewAll(c:CaseDetail,fields:Fields,overrides:Partial<Record<Kind,Fields>>={}) {
  const current = await snapshot(c)
  for (const doc of current.documents) c = await review(c,doc,fixtureEvidence(fields,doc.kind,overrides[doc.kind]??(doc.kind==='company_registration'?{trading_name:''}:{})))
  return c
}
const action = (c:CaseDetail,type:string,status=200) => request<CaseDetail>(`/cases/${c.id}/review-actions`,{user:reviewer,method:'POST',status,body:{...expected(c),type,reason:'Verified the synthetic evidence and current version.'}})

describe('Vendor onboarding acceptance',()=>{
  beforeEach(async()=>{
    directory = mkdtempSync(join(tmpdir(),'.vendorcheck-test-'))
    now = new Date('2026-11-28T00:00:00Z')
    store = await Store.connect({directory,clock:()=>now,encryptionKey:randomBytes(32),fingerprintKey:randomBytes(32),sessionSecret:randomBytes(32).toString('hex')})
    cases = new Cases(store)
    for (const user of [owner,other,reviewer]) await store.run('INSERT INTO users VALUES (?,?,?,?,?)',user.id,user.email,user.role,passwordHash,store.now())
    for (const fixture of Object.keys(companies) as Fixture[]) await store.run('INSERT INTO registry (identity,state,legal_name) VALUES (?,?,?)',
      identityKey(business(fixture)),fixture==='harbor'?'CLOSED':fixture==='registry'?'UNAVAILABLE':'ACTIVE',companies[fixture])
    server = createServer(createApi(cases))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const address = server.address()
    assert(address&&typeof address!=='string')
    origin = `http://127.0.0.1:${address.port}`
    cookies = new Map()
    await Promise.all([owner,other,reviewer].map(user=>request('/auth/login',{user,method:'POST',body:{email:user.email,password}})))
  })
  afterEach(async()=>{
    if (server?.listening) await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()))
    await store?.close()
    if (directory) rmSync(directory,{recursive:true,force:true})
  })

  it('T01 approves fully reviewed evidence and masks banking details',async()=>{
    const fields = business('clearfield')
    const c = await prepare('clearfield')
    assert((await snapshot(c)).evidence?.every(e=>e.source==='automatic'))
    assert.equal(c.decision,'approved')
    assert.deepEqual(c.issues,[])
    const output = await snapshot(c,owner)
    assert(output.evaluation?.checks.every(check=>['passed','not_applicable'].includes(check.result)))
    assert(!JSON.stringify(output).includes(fields.account_identifier))
    assert(!JSON.stringify(output).includes(fields.routing_identifier))
    assert.equal(output.registry,undefined)
    const dbRows = await store.all<Record<string,string>>('SELECT fields FROM versions UNION ALL SELECT payload FROM evidence UNION ALL SELECT payload FROM evaluations')
    assert(!JSON.stringify(dbRows).includes(fields.account_identifier))
    assert.match((await notifications(c))[0].message,/Approved/)
  })

  it('T02 corrects missing evidence and preserves the original snapshot',async()=>{
    const fields = business('missing')
    let c = await prepare('missing',{omit:'tax_certificate'})
    c = await reviewAll(c,fields)
    assert(c.issues.some(issue=>issue.owner==='vendor'&&issue.required_action.includes('tax certificate')))
    const first = await snapshot(c,owner)
    c = await request<CaseDetail>(`/cases/${c.id}`)
    c = await upload(c,'tax_certificate',fixtureEvidence(fields,'tax_certificate'))
    c = await change(c,{document_ids:c.documents.map(doc=>doc.id)})
    c = await submit(c)
    assert.equal(c.version,2)
    assert((await snapshot(c)).evidence?.every(e=>e.source==='automatic'))
    assert.equal(c.decision,'approved')
    assert.deepEqual({...await snapshot(c,owner,1),current_revision:first.current_revision,resubmission_allowed:true},first)
  })

  it('T03 rejects only after a reviewer confirms CLOSED',async()=>{
    let c = await reviewAll(await prepare('harbor'),business('harbor'))
    assert.equal(c.decision,'pending')
    assert(c.issues.some(issue=>issue.owner==='reviewer'&&issue.code==='ELIGIBILITY'))
    c = await action(c,'reject_closed')
    assert.equal(c.decision,'rejected')
    assert.match((await notifications(c))[0].message,/reconsideration/)
    assert.deepEqual(c.issues,[])
  })

  it('T04 approves cosmetic matches and requires real trading-name linkage',async()=>{
    const fields = business('northstar')
    const c1 = await reviewAll(await prepare('clearfield'),{...business('clearfield'),legal_name:'  CLEARFIELD  OFFICE, LIMITED. '})
    assert.equal(c1.decision,'approved')
    let c = await reviewAll(await prepare('northstar'),fields)
    assert(c.issues.some(issue=>issue.owner==='vendor'&&issue.code==='TRADING_NAME_LINK'))
    c = await request<CaseDetail>(`/cases/${c.id}`)
    const link = fixtureEvidence(fields,'trading_name_link',{statement:'Documented connection between the registered entity and trading name.'})
    c = await upload(c,'trading_name_link',link)
    c = await change(c,{document_ids:c.documents.map(doc=>doc.id)})
    c = await submit(c)
    c = await reviewAll(c,fields,{trading_name_link:link})
    assert.equal(c.decision,'pending')
    c = await action(c,'trading_name')
    assert.equal(c.decision,'approved')
    const fuzzy = await change(await prepare('northstar'),{fields:{trading_name:'Northstar Trading Ltd'}})
    const reviewedFuzzy = await reviewAll(await submit(fuzzy),{...fields,trading_name:'Northstar Trading Ltd'})
    assert(reviewedFuzzy.issues.some(issue=>issue.code==='TRADING_NAME_LINK'&&issue.owner==='vendor'))
  })

  it('T05 exposes tax format success and contradictory entity evidence separately',async()=>{
    const wrong = {legal_name:'Cedar Office Limited',registration_number:'REG-000999'}
    const submitted = await prepare('meadow',{overrides:{tax_certificate:wrong}})
    assert.equal(submitted.decision,'pending')
    assert(submitted.issues.some(issue=>issue.code==='ENTITY_CONSISTENCY'&&issue.owner==='reviewer'))
    const c = await reviewAll(submitted,business('meadow'),{tax_certificate:wrong})
    const evaluated = (await snapshot(c)).evaluation!
    assert.equal(evaluated.decision,'pending')
    assert(evaluated.checks.some(check=>check.rule_code==='IDENTIFIER_FORMAT'&&check.field_paths.includes('tax_number')&&check.result==='passed'))
    assert(evaluated.checks.some(check=>check.rule_code==='TAX_CONSISTENCY'&&check.result==='passed'))
    assert(evaluated.checks.some(check=>check.reason_code==='TAX_ENTITY_MISMATCH'&&check.internal_reason.includes('Cedar Office Limited')))
    assert.match((await notifications(c))[0].message,/Meadow Office Limited \(REG-000102\)/)
  })

  it('T06 links a duplicate without creating a vendor or granting access',async()=>{
    const canonical = await reviewAll(await prepare('ridge',{user:other}),business('ridge'))
    let c = await reviewAll(await prepare('ridge'),business('ridge'))
    assert.equal(c.decision,'pending')
    assert(c.issues.some(issue=>issue.code==='ENTITY_DUPLICATE'))
    const publicView = await snapshot(c,owner)
    assert(!JSON.stringify(publicView).includes('link the existing vendor'))
    c = await action(c,'duplicate')
    assert.equal(c.decision,'approved')
    assert.equal(c.linked_vendor_id,canonical.linked_vendor_id)
    assert.equal((await store.get<{count:number}>('SELECT count(*) AS count FROM vendors'))?.count,1)
    await request(`/cases/${canonical.id}`,{status:404})
    const changed = {...business('ridge'),account_identifier:account(333)}
    const userC = await request<CaseDetail>(`/cases/${c.id}`)
    const replace = await upload(userC,'bank_proof',fixtureEvidence(changed,'bank_proof'))
    const revised = await change(replace,{fields:changed,document_ids:replace.documents.filter(doc=>doc.kind!=='bank_proof'||doc.id===replace.documents.at(-1)?.id).map(doc=>doc.id)})
    c = await reviewAll(await submit(revised),changed)
    c = await action(c,'duplicate')
    assert.equal(c.decision,'pending')
    assert((await snapshot(c)).evaluation?.checks.some(check=>check.reason_code==='CANONICAL_BANK_DIFFERS'))
  })

  it('T07 requires current exact-account authorization and keeps other vendor references private',async()=>{
    const canonical = await reviewAll(await prepare('ridge',{user:other}),business('ridge'))
    const fields = business('shared')
    let c = await reviewAll(await prepare('shared'),fields)
    assert.equal(c.decision,'pending')
    const message = (await notifications(c))[0].message
    for (const privateValue of [companies.ridge,canonical.id,fields.account_identifier]) assert(!message.includes(privateValue))
    const authorization = fixtureEvidence(fields,'shared_account_authorization',{relationship:'Documented arrangement',permission:'Exact holder, account and routing authorized.'})
    c = await request<CaseDetail>(`/cases/${c.id}`)
    c = await upload(c,'shared_account_authorization',authorization)
    c = await submit(await change(c,{document_ids:c.documents.map(doc=>doc.id)}))
    c = await reviewAll(c,fields,{shared_account_authorization:{...authorization,routing_identifier:'ROUTE-9999'}})
    assert.equal(c.decision,'pending')
    await action(c,'shared_account',409)
    const doc = (await snapshot(c)).documents.find(doc=>doc.kind==='shared_account_authorization')!
    c = await review(c,doc,authorization)
    c = await action(c,'shared_account')
    assert.equal(c.decision,'approved')
    c = await review(c,doc,authorization)
    assert.equal(c.decision,'pending','Superseding review invalidates an earlier authorization')
  })

  it('T08 changed bank details invalidate prior evidence and permit a new correction',async()=>{
    const former = business('brookline')
    const current = {...former,account_identifier:account(205)}
    let c = await reviewAll(await prepare('brookline',{omit:'tax_certificate'}),former)
    c = await request<CaseDetail>(`/cases/${c.id}`)
    c = await upload(c,'tax_certificate',fixtureEvidence(current,'tax_certificate'))
    c = await submit(await change(c,{fields:current,document_ids:c.documents.map(doc=>doc.id)}))
    c = await reviewAll(c,current,{bank_proof:fixtureEvidence(former,'bank_proof')})
    assert(c.issues.some(issue=>issue.code==='BANK_DETAILS_MATCH'&&issue.owner==='vendor'))
    assert.equal((await snapshot(c,owner,1)).fields.account_identifier,'•••• 0105')
    c = await request<CaseDetail>(`/cases/${c.id}`)
    c = await upload(c,'bank_proof',fixtureEvidence(current,'bank_proof'))
    c = await submit(await change(c,{document_ids:c.documents.filter((doc,i,docs)=>doc.kind!=='bank_proof'||i===docs.length-1).map(doc=>doc.id)}))
    c = await reviewAll(c,current)
    assert.equal(c.decision,'approved')
    assert.equal(c.version,3)
    assert.equal((await snapshot(c,owner,2)).evaluation?.decision,'pending')
  })

  it('T09 rejects stale revisions and version-1 reviewer actions after a bank change',async()=>{
    const c = await prepare('brookline',{omit:'tax_certificate'})
    const oldDoc = (await snapshot(c)).documents.find(doc=>doc.kind==='bank_proof')!
    const updated = await change(c,{fields:{account_identifier:account(205)}})
    await request(`/cases/${c.id}/draft`,{method:'PATCH',body:{...expected(c),fields:{bank_name:'Stale name'}},status:409})
    const latest = await submit(updated)
    await request(`/cases/${c.id}/evidence-reviews`,{user:reviewer,method:'POST',status:409,
      body:{...expected(c),document_id:oldDoc.id,state:'confirmed',fields:fixtureEvidence(business('brookline'),'bank_proof'),reason:'Stale review'}})
    assert.equal((await snapshot(latest)).evidence?.find(e=>e.document_id===oldDoc.id)?.source,'automatic')
    assert(latest.issues.some(issue=>issue.code==='BANK_DETAILS_MATCH'&&issue.owner==='reviewer'))
    assert.equal((await request<CaseDetail>(`/cases/${c.id}`)).revision,latest.revision)
  })

  it('T10 deduplicates requests, decisions and notifications',async()=>{
    const c = await draft(business('clearfield'))
    const key = randomUUID()
    const first = await submit(c,owner,key)
    assert.deepEqual(await submit(c,owner,key),first)
    await request(`/cases/${c.id}/submit`,{method:'POST',status:409,key,body:expected(first)})
    const messageCount = (await notifications(c)).length
    const decisionCount = (await store.get<{count:number}>('SELECT count(*) AS count FROM decisions'))!.count
    await request(`/cases/${c.id}/evaluate`,{user:reviewer,method:'POST',body:expected(first)})
    assert.equal((await notifications(c)).length,messageCount)
    assert.equal((await store.get<{count:number}>('SELECT count(*) AS count FROM decisions'))!.count,decisionCount)
    assert.equal((await request<CaseDetail>(`/cases/${c.id}`)).versions.length,1)
  })

  it('T11 keeps UNKNOWN and UNAVAILABLE pending and retries against fresh registry data',async()=>{
    const fields = business('registry')
    const registryKey = identityKey(fields)
    await store.run('DELETE FROM registry WHERE identity=?',registryKey)
    let c = await reviewAll(await prepare('registry'),fields)
    assert.equal((await snapshot(c)).registry?.state,'UNKNOWN')
    assert(c.issues.some(issue=>issue.owner==='system'))
    await store.run('INSERT INTO registry (identity,state,legal_name) VALUES (?,?,?)',registryKey,'UNAVAILABLE',fields.legal_name)
    c = await request(`/cases/${c.id}/evaluate`,{user:reviewer,method:'POST',body:expected(c)})
    assert.equal((await snapshot(c)).registry?.state,'UNAVAILABLE')
    assert.equal(c.decision,'pending')
    await store.run('UPDATE registry SET state=?, revision=revision+1 WHERE identity=?','ACTIVE',registryKey)
    c = await request(`/cases/${c.id}/evaluate`,{user:reviewer,method:'POST',body:expected(c)})
    assert.equal(c.decision,'approved')
  })

  it('T12 protects case and file ownership and requires role and same-origin mutation header',async()=>{
    const c = await prepare('clearfield',{user:other})
    const doc = (await snapshot(c)).documents[0]
    await request(`/cases/${c.id}`,{status:404})
    await request(`/cases/${c.id}/draft`,{method:'PATCH',body:{...expected(c),fields:{legal_name:'Unauthorized edit'}},status:404})
    await request(`/documents/${doc.id}`,{status:404})
    await request(`/cases/${c.id}/evaluate`,{method:'POST',body:expected(c),status:403})
    await request('/cases',{method:'POST',body:{},header:false,status:403})
    await request(`/cases/${c.id}/versions/${c.version}`,{status:404})
    assert.match(await request<string>(`/documents/${doc.id}`,{user:other}),/SYNTHETIC DOCUMENT/)
    assert.match(await request<string>(`/documents/${doc.id}`,{user:reviewer}),/SYNTHETIC DOCUMENT/)
  })

  it('T13 rechecks expiry on the decision date',async()=>{
    const fields = business('expired')
    let c = await prepare('expired',{overrides:{bank_proof:{expiry:'2026-11-28'}}})
    const docs = (await snapshot(c)).documents
    for (const doc of docs.filter(doc=>doc.kind!=='tax_certificate')) c = await review(c,doc,fixtureEvidence(fields,doc.kind,{expiry:'2026-11-28'}))
    now = new Date('2026-11-29T00:00:00Z')
    c = await review(c,docs.find(doc=>doc.kind==='tax_certificate')!,fixtureEvidence(fields,'tax_certificate'))
    assert.equal(c.decision,'pending')
    assert(c.issues.some(issue=>issue.code==='DOCUMENT_VALIDITY'&&issue.owner==='vendor'))
  })

  it('routes an unfamiliar document layout to a reviewer while matching documents pass',async()=>{
    const fields = business('clearfield')
    let c = await prepare('clearfield',{omit:'tax_certificate'})
    c = await upload(c,'tax_certificate',{unrecognized_label:'Needs visual review'})
    c = await submit(await change(c,{document_ids:c.documents.map(d=>d.id)}))
    assert.equal(c.decision,'pending')
    assert.equal(c.issues.length,1)
    assert.equal(c.issues[0].owner,'reviewer')
    const evidence = (await snapshot(c)).evidence!
    assert.equal(evidence.filter(e=>e.state==='confirmed').length,2)
    assert.equal(evidence.find(e=>e.kind==='tax_certificate')?.state,'unreviewed')
  })

  it('T14 rejects oversize and spoofed files and serves restricted valid files',async()=>{
    const c = await draft(business('clearfield'))
    const path = `/cases/${c.id}/documents`
    await request(path,{method:'POST',status:413,body:file(c,'bank_proof',Buffer.alloc(10*1024*1024+1))})
    await request(path,{method:'POST',status:415,body:file(c,'bank_proof',Buffer.from('text masquerading as a PDF'))})
    await request(path,{method:'POST',status:415,body:file(c,'bank_proof',syntheticPdf('bank_proof',{}),'proof.png','image/png')})
    const updated = await upload(c,'bank_proof',fixtureEvidence(business('clearfield'),'bank_proof'))
    const doc = updated.documents[0]
    await request(`/documents/${doc.id}`,{user:other,status:404})
    assert.match(await request<string>(`/documents/${doc.id}`),/^%PDF/)
  })

  it('records an explicit reviewer rejection and shows the vendor its reason',async()=>{
    const c = await prepare('clearfield')
    assert.equal(c.decision,'approved')
    const reason = 'The vendor withdrew its signed onboarding authorization.'
    const path = `/cases/${c.id}/review-actions`
    const body = {...expected(c),type:'reject_submission',reason}
    await request(path,{user:owner,method:'POST',status:403,body})
    await request(path,{user:reviewer,method:'POST',status:400,body:{...body,reason:'  '}})
    const rejected = await request<CaseDetail>(path,{user:reviewer,method:'POST',body})
    assert.equal(rejected.decision,'rejected')
    assert((await notifications(c))[0].message.includes(reason))
    assert((await snapshot(c,owner)).evaluation?.checks.some(check=>check.reason_code==='REJECTED_BY_REVIEWER'&&check.vendor_reason===reason))
  })

  it('T15 reopens with a new version and retains rejection history',async()=>{
    const c = await action(await reviewAll(await prepare('harbor'),business('harbor')),'reject_closed')
    await request(`/cases/${c.id}/submit`,{method:'POST',status:409,body:expected(c)})
    const next = await request<CaseDetail>(`/cases/${c.id}/reopen`,{user:reviewer,method:'POST',body:{...expected(c),reason:'Reconsideration requested for the registry observation.'}})
    assert.equal(next.version,2)
    assert.equal(next.decision,'pending')
    assert.equal((await snapshot(next,owner,1)).evaluation?.decision,'rejected')
    const history = await request<{id:string,version:number,name:string}[]>('/review/history/rejected',{user:reviewer})
    assert.deepEqual(history,[{id:c.id,version:1,name:companies.harbor}])
    await request('/review/history/rejected',{user:owner,status:403})
    const historical = await snapshot(next,reviewer,history[0].version)
    assert.equal(historical.documents.length,3)
    assert.equal(historical.fields.legal_name,companies.harbor)
    assert((await notifications(next)).some(n=>n.version===1&&n.message.includes('Rejected')))
  })

  it('T16 serializes competing approvals for duplicate identities and shared banking',async()=>{
    const ready = async (fields:Fields,user:User)=>{
      let c = await draft(fields,user)
      for (const kind of required) c = await upload(c,kind,fixtureEvidence(fields,kind),user)
      return change(c,{document_ids:c.documents.map(d=>d.id)},user)
    }
    const compete = async (a:Fields,b:Fields)=>{
      const [first,second] = await Promise.all([ready(a,owner),ready(b,other)])
      return Promise.all([submit(first,owner),submit(second,other)])
    }
    const outcomes = await compete(business('clearfield'),business('clearfield'))
    assert.deepEqual(outcomes.map(c=>c.decision).sort(),['approved','pending'])
    assert.equal((await store.get<{count:number}>('SELECT count(*) AS count FROM vendors'))?.count,1)

    const a = business('ridge')
    const b = {...business('shared'),account_holder_name:companies.shared}
    const bankOutcomes = await compete(a,b)
    assert.deepEqual(bankOutcomes.map(c=>c.decision).sort(),['approved','pending'])
    assert(bankOutcomes.some(c=>c.issues.some(issue=>issue.code==='BANK_REUSE')))
  })
})
