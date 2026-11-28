import { createHash, randomUUID } from 'node:crypto'
import { closeSync, openSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { policy, type Action, type Audit, type CaseDetail, type CaseSummary, type Decision, type DocumentInfo, type Evaluation, type Evidence, type Fields, type Issue, type Kind, type Notification, type Registry, type User, type VersionDetail } from '../shared/model.js'
import { notificationMessage } from './notifications.js'
import { bankFields, evaluate, identifier, identityKey, mask, name } from './rules.js'
import { AppError, Store } from './store.js'

export type Expected = {expected_version:number,expected_revision:number}
export type Draft = {fields:Fields, document_ids:string[]}
type CaseRow = {id:string,owner:string,version:number,revision:number,draft:string,current_evaluation:string|null,vendor_id:string|null,updated_at:string}
type Version = {case_id:string,version:number,fields:string,rule_set:string,created_at:string}
type Document = DocumentInfo & {case_id:string,owner:string,storage_key:string}
type EvidenceRow = {id:string, document_id:string, reviewer:string, state:Evidence['state'], payload:string, supersedes:string|null, created_at:string}
type StoredEvaluation = Evaluation & {registry:Registry}
type Vendor = {id:string,canonical_case:string,canonical_bank:string,legal_name:string}
const sensitiveFields = ['account_identifier','routing_identifier']
const maskedFields = (fields:Fields) => Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,sensitiveFields.includes(key)?mask(value):value]))
const stripBank = (text:string) => text.normalize('NFKC').replace(/(?:ACCT|ROUTE)[\s-]*[0-9]+/gi,'[bank identifier]').replace(/\b\d{8,}\b/g,'[identifier]')
const emptyDraft:Draft = {fields:{},document_ids:[]}
const safeAction = (owner:'reviewer'|'system') => owner==='reviewer'?
  'A reviewer will follow up. No action is required from you for this check.':
  'Verification will be retried.'
const issueView = (issues:Issue[],user:User) => user.role==='reviewer'?issues:
  issues.map(issue=>issue.owner==='vendor'?issue:{...issue,required_action:safeAction(issue.owner)})

export class Cases {
  constructor(readonly store:Store) {}

  access(id:string,user:User) {
    const row = this.store.get<CaseRow>('SELECT * FROM cases WHERE id=?',id)
    if (!row || (user.role==='vendor'&&row.owner!==user.id)) throw new AppError(404,'CASE_NOT_FOUND','Case not found.')
    return row
  }
  private requireCurrent(c:CaseRow,expected:Expected) {
    if (c.version!==expected.expected_version||c.revision!==expected.expected_revision) throw new AppError(409,'STALE_CASE','The case changed. Reload the latest version before trying again.')
  }
  private audit(c:CaseRow, actor:User|null, event:string, summary:string, isPublic=false, evidenceIds:string[] = []) {
    this.store.run('INSERT INTO audit (id,case_id,version,actor_id,actor_role,event,summary,evidence_ids,is_public,rule_set,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      randomUUID(),c.id,c.version,actor?.id??'system',actor?.role??'system',event,summary,JSON.stringify(evidenceIds),Number(isPublic),c.version?policy:null,this.store.now())
  }
  private advance(c:CaseRow) {
    this.store.run('UPDATE cases SET revision=revision+1, updated_at=? WHERE id=?',this.store.now(),c.id)
  }
  private currentEvaluation(c:CaseRow) {
    if (!c.current_evaluation) return undefined
    return this.evaluationById(c.current_evaluation)
  }
  private evaluationById(id:string) {
    const row = this.store.get<{payload:string}>('SELECT payload FROM evaluations WHERE id=?',id)
    return row && this.store.open<StoredEvaluation>(row.payload)
  }
  private draft(c:CaseRow) { return this.store.open<Draft>(c.draft) }
  private rawVersion(c:CaseRow,version:number) {
    const row = this.store.get<Version>('SELECT * FROM versions WHERE case_id=? AND version=?',c.id,version)
    if (!row) throw new AppError(404,'VERSION_NOT_FOUND','Submission version not found.')
    return row
  }
  private versions(c:CaseRow) {
    return this.store.all<CaseDetail['versions'][number]>(`SELECT v.version,v.created_at,
      (SELECT d.state FROM decisions d WHERE d.case_id=v.case_id AND d.version=v.version ORDER BY d.rowid DESC LIMIT 1) AS decision
      FROM versions v WHERE v.case_id=? ORDER BY v.version DESC`,c.id)
  }
  private documentInfo(d:Document):DocumentInfo {
    return {id:d.id,kind:d.kind,original_name:stripBank(d.original_name),media_type:d.media_type,byte_length:d.byte_length,created_at:d.created_at}
  }
  private versionDocuments(c:CaseRow, version:number) {
    return this.store.all<Document>('SELECT d.* FROM version_documents vd JOIN documents d ON d.id=vd.document_id WHERE vd.case_id=? AND vd.version=? ORDER BY vd.rowid',c.id,version)
  }
  private evidence(c:CaseRow,version:number):Evidence[] {
    return this.versionDocuments(c,version).map(doc=>{
      const row = this.store.get<EvidenceRow>('SELECT * FROM evidence WHERE case_id=? AND version=? AND document_id=? ORDER BY rowid DESC LIMIT 1',c.id,version,doc.id)
      if (!row) return {document_id:doc.id,kind:doc.kind,state:'unreviewed',fields:{}}
      return {document_id:doc.id,kind:doc.kind,id:row.id,state:row.state,reviewer:row.reviewer,created_at:row.created_at,supersedes:row.supersedes,...this.store.open<{fields:Fields,reason:string}>(row.payload)}
    })
  }
  private summary(c:CaseRow,user:User):CaseSummary {
    const current = this.currentEvaluation(c)
    const fields = c.version ? this.store.open<Fields>(this.rawVersion(c,c.version).fields) : this.draft(c).fields
    return {id:c.id,name:fields.legal_name||'Untitled submission',version:c.version,revision:c.revision,decision:current?.decision??null,updated_at:c.updated_at,issues:issueView(current?.issues??[],user)}
  }
  list(user:User) {
    const cases = user.role==='reviewer' ? this.store.all<CaseRow>('SELECT * FROM cases ORDER BY updated_at DESC,id') :
      this.store.all<CaseRow>('SELECT * FROM cases WHERE owner=? ORDER BY updated_at DESC,id',user.id)
    return cases.map(c=>this.summary(c,user))
  }
  detail(c:CaseRow,user:User):CaseDetail {
    const draft = user.role==='vendor' ? this.draft(c) : emptyDraft
    const current = this.currentEvaluation(c)
    const latest = current && this.store.get<Notification>('SELECT id,version,message,created_at,channel,delivery_state FROM notifications WHERE fingerprint=?',
      this.notificationKey(c,current))
    return {...this.summary(c,user),draft:{fields:maskedFields(draft.fields),document_ids:draft.document_ids},
      documents:user.role==='reviewer' ? [] : this.store.all<Document>('SELECT * FROM documents WHERE case_id=? ORDER BY rowid DESC',c.id).map(d=>this.documentInfo(d)),
      versions:this.versions(c),notification:latest,
      ...(user.role==='reviewer'?{linked_vendor_id:c.vendor_id??undefined}:{})}
  }
  version(c:CaseRow,user:User,version:number):VersionDetail {
    const row = this.rawVersion(c,version)
    const pointer = version===c.version ? c.current_evaluation :
      this.store.get<{evaluation_id:string}>('SELECT evaluation_id FROM decisions WHERE case_id=? AND version=? ORDER BY rowid DESC LIMIT 1',c.id,version)?.evaluation_id
    const evaluation = pointer ? this.evaluationById(pointer) : undefined
    const {registry,...result} = evaluation ?? {}
    const reviewer = user.role==='reviewer'
    const fields = maskedFields(this.store.open<Fields>(row.fields))
    return {version,created_at:row.created_at,rule_set_version:row.rule_set,
      case_id:c.id,current_revision:c.revision,verification_mode:'demo',account_display:fields.account_identifier??'',
      fields,documents:this.versionDocuments(c,version).map(d=>this.documentInfo(d)),
      evaluation:evaluation?{...result as Evaluation,issues:issueView(evaluation.issues,user),
        checks:evaluation.checks.map(check=>({
          ...check,internal_reason:reviewer?stripBank(check.internal_reason):'',
          ...(reviewer?{}:{required_action:check.action_owner==='vendor'?check.required_action:null})
        }))}:undefined,
      registry:reviewer?registry:undefined,evidence:reviewer?this.evidence(c,version).map(e=>({...e,fields:maskedFields(e.fields),reason:e.reason&&stripBank(e.reason)})):undefined,
      resubmission_allowed:version===c.version&&evaluation?.decision!=='rejected'}
  }
  notifications(c:CaseRow) {
    return this.store.all<Notification>('SELECT id,version,message,created_at,channel,delivery_state FROM notifications WHERE case_id=? ORDER BY rowid DESC',c.id)
  }
  timeline(c:CaseRow,user:User):Audit[] {
    const reviewer = user.role==='reviewer'
    return this.store.all<{id:string,version:number,created_at:string,actor_role:string,actor_id:string,event:string,summary:string,evidence_ids:string,rule_set:string}>(
      'SELECT * FROM audit WHERE case_id=? AND (?=1 OR is_public=1) ORDER BY rowid DESC', c.id,Number(reviewer)
    ).map(row=>({id:row.id,version:row.version,created_at:row.created_at,actor_role:row.actor_role,type:row.event,summary:row.summary,
      actor_id:reviewer?row.actor_id:undefined,evidence_ids:reviewer?JSON.parse(row.evidence_ids):undefined,rule_set_version:row.rule_set??undefined}))
  }
  create(user:User,id=randomUUID() as string) {
    const now = this.store.now()
    this.store.run('INSERT INTO cases (id,owner,draft,created_at,updated_at) VALUES (?,?,?,?,?)',id,user.id,this.store.seal(emptyDraft),now,now)
    const c = this.access(id,user)
    this.audit(c,user,'draft_created','Created a vendor draft.',true)
    return {id,version:0,revision:0}
  }
  save(c:CaseRow,user:User,expected:Expected,patch:Partial<Draft>) {
    this.requireCurrent(c,expected)
    if (this.currentEvaluation(c)?.decision==='rejected') throw new AppError(409,'CASE_REJECTED','A reviewer must reopen this case first.')
    const current = this.draft(c)
    for (const id of patch.document_ids??[]) {
      if (!this.store.get('SELECT 1 FROM documents WHERE id=? AND case_id=?',id,c.id)) throw new AppError(404,'DOCUMENT_NOT_FOUND','An attachment could not be found in this case.')
    }
    const draft = {fields:{...current.fields,...patch.fields},document_ids:patch.document_ids??current.document_ids}
    this.store.run('UPDATE cases SET draft=? WHERE id=?',this.store.seal(draft),c.id)
    this.advance(c)
    this.audit(c,user,'draft_saved','Saved changes to the draft.')
    return this.detail(this.access(c.id,user),user)
  }
  upload(c:CaseRow,user:User,expected:Expected,file:{kind:Kind, name:string, mediaType:string, bytes:Buffer}, onWrite:(path:string)=>void) {
    this.requireCurrent(c,expected)
    if (this.currentEvaluation(c)?.decision==='rejected') throw new AppError(409,'CASE_REJECTED','A reviewer must reopen this case first.')
    const id = randomUUID()
    const path = join(this.store.uploads,id)
    const handle = openSync(path,'wx',0o600)
    onWrite(path)
    try { writeFileSync(handle,file.bytes) }
    finally { closeSync(handle) }
    this.store.run('INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?)',id,c.id,c.owner,file.kind,file.name,file.mediaType,file.bytes.length,createHash('sha256').update(file.bytes).digest('hex'),id,this.store.now())
    this.advance(c)
    this.audit(c,user,'document_uploaded','Uploaded private evidence.',false,[id])
    return {document:this.documentInfo(this.document(c,user,id)),revision:c.revision+1,version:c.version}
  }
  document(c:CaseRow,user:User,id:string) {
    const doc = this.store.get<Document>('SELECT * FROM documents WHERE id=? AND case_id=?',id,c.id)
    if (!doc || (user.role==='reviewer'&&!this.store.get('SELECT 1 FROM version_documents WHERE case_id=? AND document_id=?',c.id,id))) throw new AppError(404,'DOCUMENT_NOT_FOUND','Document not found.')
    return doc
  }
  download(user:User,id:string) {
    const found = this.store.get<Document>('SELECT * FROM documents WHERE id=?',id)
    if (!found) throw new AppError(404,'DOCUMENT_NOT_FOUND','Document not found.')
    const c = this.access(found.case_id,user)
    const doc = this.document(c,user,id)
    this.audit(c,user,'document_accessed','Accessed a private evidence file.',false,[id])
    return {path:join(this.store.uploads,doc.storage_key),doc:this.documentInfo(doc)}
  }
  private snapshot(c:CaseRow,user:User,draft:Draft,event:string) {
    const version = c.version+1
    this.store.run('INSERT INTO versions VALUES (?,?,?,?,?)',c.id,version,this.store.seal(draft.fields),policy,this.store.now())
    for (const id of draft.document_ids) this.store.run('INSERT INTO version_documents VALUES (?,?,?)',c.id,version,id)
    this.store.run('UPDATE cases SET version=?,draft=?,current_evaluation=NULL WHERE id=?',version,this.store.seal(draft),c.id)
    this.advance(c)
    const current = this.access(c.id,user)
    this.audit(current,user,event,event==='reopened'?'Reviewer reopened the case for corrections.':`Submitted version ${version}.`,true,draft.document_ids)
    return current
  }
  submit(c:CaseRow,user:User,expected:Expected) {
    this.requireCurrent(c,expected)
    if (this.currentEvaluation(c)?.decision==='rejected') throw new AppError(409,'CASE_REJECTED','A reviewer must reopen this case first.')
    const submitted = this.snapshot(c,user,this.draft(c),c.version?'resubmitted':'submitted')
    this.runEvaluation(submitted)
    return this.detail(this.access(c.id,user),user)
  }
  reopen(c:CaseRow,user:User,expected:Expected,reason:string) {
    this.requireCurrent(c,expected)
    if (this.currentEvaluation(c)?.decision!=='rejected') throw new AppError(409,'NOT_REJECTED','Only rejected cases can be reopened.')
    const draft = {fields:this.store.open<Fields>(this.rawVersion(c,c.version).fields),document_ids:this.versionDocuments(c,c.version).map(doc=>doc.id)}
    const reopened = this.snapshot(c,user,draft,'reopened')
    this.store.run('INSERT INTO actions VALUES (?,?,?,?,?,?,?,?)',randomUUID(),c.id,reopened.version,user.id,'reopen','',this.store.seal({reason}),this.store.now())
    this.audit(reopened,user,'review_action','Recorded a reason for reopening this case.')
    this.runEvaluation(reopened)
    return this.detail(this.access(c.id,user),user)
  }
  private activeReview(c:CaseRow) {
    if (!c.version || this.currentEvaluation(c)?.decision==='rejected') throw new AppError(409,'REVIEW_NOT_ACTIVE','Submit or reopen this case before recording a review.')
  }
  review(c:CaseRow,user:User,expected:Expected,data:{document_id:string,state:'confirmed'|'unreadable',fields:Fields,reason:string}) {
    this.requireCurrent(c,expected)
    this.activeReview(c)
    const current = this.evidence(c,c.version).find(e=>e.document_id===data.document_id)
    if (!current) throw new AppError(404,'EVIDENCE_NOT_FOUND','The document is not linked to this version.')
    this.store.run('INSERT INTO evidence VALUES (?,?,?,?,?,?,?,?,?)',randomUUID(),c.id,c.version,data.document_id,user.id,data.state,this.store.seal({fields:data.fields,reason:data.reason}),current.id??null,this.store.now())
    this.advance(c)
    this.audit(c,user,'evidence_review',data.state==='confirmed'?'Confirmed the evidence and recorded a review reason.':'Marked the document unreadable and recorded a replacement reason.',false,[data.document_id])
    this.runEvaluation(this.access(c.id,user))
    return this.detail(this.access(c.id,user),user)
  }
  private registry(fields:Fields,now:string):Registry {
    const row = identifier(fields.registration_country)==='DEMO' && identifier(fields.entity_type)==='REGISTERED_COMPANY' ?
      this.store.get<{state:Registry['state'],legal_name?:string,revision:number}>('SELECT state,legal_name,revision FROM registry WHERE identity=?',identityKey(fields)) : undefined
    return {state:row?.state??'UNKNOWN',legal_name:row?.legal_name??undefined,revision:row?.revision??0,source:'mock_registry',observed_at:now}
  }
  private context(c:CaseRow, now:string) {
    const fields = this.store.open<Fields>(this.rawVersion(c,c.version).fields)
    const evidence = this.evidence(c,c.version)
    const registry = this.registry(fields,now)
    const identity = identityKey(fields)
    const bankFingerprint = this.store.fingerprint(bankFields.map(key=>identifier(fields[key])))
    const existing = this.store.get<Vendor>('SELECT * FROM vendors WHERE identity=?',identity)
    const duplicate = existing?.canonical_case!==c.id ? existing : undefined
    const canonical = this.store.get<{identity:string}>('SELECT identity FROM vendors WHERE canonical_case=?',c.id)
    const changedIdentity = !!canonical && canonical.identity!==identity
    const reused = !!this.store.get('SELECT 1 FROM vendors WHERE canonical_bank=? AND identity<>? AND canonical_case<>?',bankFingerprint,identity,c.id)
    const binding = (action:Action, sources:Evidence[])=>this.store.fingerprint({
      action, identity, bankFingerprint, holder:name(fields.account_holder_name), trading:name(fields.trading_name),
      duplicate:duplicate?.id, registry:action==='reject_closed'||action==='duplicate'?{state:registry.state,revision:registry.revision,legal_name:registry.legal_name}:undefined,
      evidence:sources.map(e=>e.id).sort()
    })
    const resolved = (action:Action,sources:Evidence[])=>!!this.store.get(
      'SELECT 1 FROM actions WHERE case_id=? AND version=? AND type=? AND binding=?',c.id,c.version,action,binding(action,sources))
    return {fields,evidence,registry,identity,bankFingerprint,duplicate,reused,changedIdentity,binding,resolved}
  }
  action(c:CaseRow,user:User,expected:Expected,type:Action,reason:string) {
    this.requireCurrent(c,expected)
    this.activeReview(c)
    const now = this.store.now()
    const context = this.context(c,now)
    const {fields,evidence,registry,duplicate,binding} = context
    const registration = evidence.find(e=>e.kind==='company_registration'&&e.state==='confirmed'&&(!e.fields.expiry||e.fields.expiry>=now.slice(0,10)))
    const checks = evaluate({...context,now,version:c.version}).checks
    const findCheck = (code:string) => checks.find(check=>check.reason_code===code)
    const cited = (code:string) => (findCheck(code)?.evidence_ids??[]).map(id=>evidence.find(e=>e.document_id===id)!)
    const registrationMatches = !!registration && checks.some(check=>check.rule_code==='ENTITY_CONSISTENCY'&&check.reason_code==='MATCH'&&check.evidence_ids.includes(registration.document_id))
    let sources:Evidence[] = []
    if (type==='trading_name') sources = cited('LINK_REVIEW')
    if (type==='shared_account'&&findCheck('AUTHORIZATION_REVIEW')) sources = [...cited('AUTHORIZATION_REVIEW'),...(checks.find(check=>check.rule_code==='BANK_DETAILS_MATCH'&&check.result==='passed')?.evidence_ids??[]).map(id=>evidence.find(e=>e.document_id===id)!)]
    if (type==='duplicate'&&findCheck('DUPLICATE_REVIEW')&&registrationMatches&&duplicate&&name(duplicate.legal_name)===name(fields.legal_name)&&findCheck('REGISTRY_MATCH')) sources = [registration!]
    if (type==='reject_closed'&&registry.state==='CLOSED'&&registrationMatches&&findCheck('REGISTRY_MATCH')) sources = [registration!]
    if (!sources.length) throw new AppError(409,'ACTION_NOT_AVAILABLE','The current evidence does not support this review action.')
    this.store.run('INSERT INTO actions VALUES (?,?,?,?,?,?,?,?)',randomUUID(),c.id,c.version,user.id,type,binding(type,sources),this.store.seal({reason,evidence:sources.map(e=>e.id)}),now)
    this.advance(c)
    this.audit(c,user,'review_action',`Recorded ${type.replaceAll('_',' ')} with supporting evidence and a reason.`,false,sources.map(e=>e.document_id))
    this.runEvaluation(this.access(c.id,user))
    return this.detail(this.access(c.id,user),user)
  }
  retry(c:CaseRow,user:User,expected:Expected) {
    this.requireCurrent(c,expected)
    this.activeReview(c)
    const now = this.store.now()
    const context = this.context(c,now)
    const previous = this.currentEvaluation(c)
    const next = evaluate({...context,now,version:c.version})
    const comparable = (checks:Evaluation['checks']) => checks.map(({evaluated_at,...check})=>check)
    if (previous && this.store.fingerprint({checks:comparable(previous.checks),registry:previous.registry.revision,state:previous.registry.state})!==
      this.store.fingerprint({checks:comparable(next.checks),registry:context.registry.revision,state:context.registry.state})) {
      this.advance(c)
      c = this.access(c.id,user)
    }
    this.runEvaluation(c)
    return this.detail(this.access(c.id,user),user)
  }
  private notificationKey(c:CaseRow,{decision,issues,next_action}:Pick<Evaluation,'decision'|'issues'|'next_action'>) {
    return this.store.fingerprint({case:c.id,version:c.version,decision,next_action,issues,channel:'in_app'})
  }
  private runEvaluation(c:CaseRow) {
    let now = this.store.now()
    let context = this.context(c,now)
    let result = evaluate({...context,now,version:c.version})
    if (result.decision==='approved') {
      now = this.store.now()
      context = this.context(c,now)
      result = evaluate({...context,now,version:c.version})
    }
    const current = this.store.get<{version:number,revision:number}>('SELECT version,revision FROM cases WHERE id=?',c.id)!
    this.requireCurrent(c,{expected_version:current.version,expected_revision:current.revision})
    const normalizedChecks = result.checks.map(({evaluated_at,...check})=>check)
    const {observed_at,...registryFingerprint} = context.registry
    const fingerprint = this.store.fingerprint({revision:c.revision,registry:registryFingerprint,checks:normalizedChecks,evidence:context.evidence.map(e=>e.id)})
    const before = this.currentEvaluation(c)
    const existingRun = this.store.get<{id:string}>('SELECT id FROM evaluations WHERE case_id=? AND version=? AND fingerprint=?',c.id,c.version,fingerprint)
    let evaluationId = existingRun?.id
    if (!evaluationId) {
      evaluationId = randomUUID()
      this.store.run('INSERT INTO registry_observations VALUES (?,?,?,?,?)',randomUUID(),c.id,c.version,this.store.seal(context.registry),now)
      this.store.run('INSERT INTO evaluations VALUES (?,?,?,?,?,?,?)',evaluationId,c.id,c.version,c.revision,fingerprint,this.store.seal({...result,id:evaluationId,registry:context.registry,created_at:now}),now)
      this.audit(c,null,'evaluation','Evaluated the submitted version using the demo policy.')
    }
    const {decision,issues,next_action} = result
    const decisionFingerprint = this.store.fingerprint({decision,issues,next_action,checks:normalizedChecks})
    const newDecision = this.store.run('INSERT OR IGNORE INTO decisions VALUES (?,?,?,?,?,?,?,?)',randomUUID(),c.id,c.version,evaluationId,decision,decisionFingerprint,this.store.seal({issues,next_action}),now)
    // Preserve the latest result when this version returns to an older decision.
    const priorFingerprint = before && this.store.fingerprint({decision:before.decision,issues:before.issues,next_action:before.next_action,
      checks:before.checks.map(({evaluated_at,...check})=>check)})
    if (!newDecision.changes && priorFingerprint && priorFingerprint!==decisionFingerprint) {
      this.store.run('INSERT INTO decisions VALUES (?,?,?,?,?,?,?,?)',randomUUID(),c.id,c.version,evaluationId,decision,this.store.fingerprint({decisionFingerprint,previous:before.id,revision:c.revision,sequence:this.store.get<{count:number}>('SELECT count(*) AS count FROM decisions WHERE case_id=? AND version=?',c.id,c.version)!.count}),this.store.seal({issues,next_action}),now)
    }
    if (before?.decision!==decision) this.audit(c,null,'decision',`Decision recorded as ${decision}.`,true)
    const publicFingerprint = this.notificationKey(c,result)
    if (this.store.run('INSERT OR IGNORE INTO notifications VALUES (?,?,?,?,?,?,?,?)',randomUUID(),c.id,c.version,publicFingerprint,notificationMessage(c.version,decision,issues,next_action),'in_app','available',now).changes) {
      this.audit(c,null,'notification','A case status update is available.',true)
    }
    let vendorId = c.vendor_id
    if (decision==='approved') {
      const prior = this.store.get<Vendor>('SELECT * FROM vendors WHERE identity=?',context.identity)
      vendorId = prior?.id??randomUUID()
      if (!prior) {
        this.store.run('INSERT INTO vendors VALUES (?,?,?,?,?,?,?,?)',vendorId,context.identity,context.fields.legal_name,c.id,context.bankFingerprint,c.version,now,now)
      } else if (prior.canonical_case===c.id) {
        this.store.run('UPDATE vendors SET canonical_bank=?,approved_version=?,updated_at=? WHERE id=?',context.bankFingerprint,c.version,now,vendorId)
      }
    }
    this.store.run('UPDATE cases SET current_evaluation=?,vendor_id=?,updated_at=? WHERE id=?',evaluationId,vendorId,now,c.id)
  }
}
