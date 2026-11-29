import { fieldLabels, kinds, policy, type Action, type Check, type Decision, type Evidence, type Fields, type Issue, type Kind, type Owner, type Registry, type Result } from '../shared/model.js'

export const identifier = (s = '') => s.normalize('NFKC').trim().toUpperCase()
export const name = (s = '') => identifier(s).replace(/[.'’]/gu,'').replace(/\p{P}/gu,' ').replace(/\s+/gu,' ').trim()
export const identityKey = (f:Fields) => [identifier(f.registration_country), identifier(f.registration_number)].join(':')
export const bankFields = ['bank_country','account_identifier','routing_identifier']
const bankProofFields = [...bankFields,'account_holder_name']
const idFormats = {
  registration_number:/^REG-[0-9]{6}$/, tax_number:/^TAX-[0-9]{8}$/,
  account_identifier:/^ACCT-[0-9]{10}$/, routing_identifier:/^ROUTE-[0-9]{4}$/
}
const scope = {entity_type:'REGISTERED_COMPANY', registration_country:'DEMO', tax_country:'DEMO', tax_type:'DEMO_TAX', bank_country:'DEMO'}
const requiredKinds:Kind[] = ['company_registration','tax_certificate','bank_proof']
const allPresent = (f:Fields, keys:string[]) => keys.every(key => f[key]?.trim())
const same = (a:Fields,b:Fields,keys:string[]) => keys.every(key => (key.endsWith('_name') ? name : identifier)(a[key]) === (key.endsWith('_name') ? name : identifier)(b[key]))
const safeName = (value:string) => /^[\p{L}\p{M} .,'’&()\-]{1,200}$/u.test(value) ? value : 'the submitted company'
export const mask = (value = '') => value ? `•••• ${identifier(value).match(/[0-9]{4}$/)?.[0] ?? '••••'}` : ''

type Input = {
  rejectionReason?:string
  fields:Fields, version:number, now:string, evidence:Evidence[], registry:Registry,
  duplicate?:{id:string,canonical_bank:string}, reused:boolean, bankFingerprint:string, changedIdentity?:boolean,
  resolved:(action:Action,evidence:Evidence[])=>boolean
}
type Report = (rule:string, result:Result, code:string, reason:string, owner?:Owner, action?:string, fields?:string[], evidence?:Evidence[], internal?:string) => void

function validateSubmission(f:Fields, report:Report) {
  for (const [key, value] of Object.entries(scope)) {
    if (!identifier(f[key])) {
      report('POLICY_SUPPORTED','needs_action','REQUIRED',`${fieldLabels[key]} is missing.`,'vendor',`Enter ${fieldLabels[key].toLowerCase()}.`,[key])
    } else if (identifier(f[key]) !== value) {
      report('POLICY_SUPPORTED','needs_action','OUTSIDE_DEMO_POLICY',`The demo policy cannot evaluate the submitted ${fieldLabels[key].toLowerCase()}.`,'reviewer','Review the case for policy coverage.',[key])
    } else report('POLICY_SUPPORTED','passed','SUPPORTED','The submitted value is supported.',undefined,undefined,[key])
  }
  for (const key of ['legal_name','address_line1','city','postal_code','contact_name','contact_email','account_holder_name','bank_name']) {
    const valid = f[key]?.trim() && (key !== 'contact_email' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f[key].trim()))
    report('COMPANY_REQUIRED',valid?'passed':'needs_action',valid?'PRESENT':'REQUIRED',valid?`${fieldLabels[key]} is present.`:`${fieldLabels[key]} is missing or invalid.`,valid?undefined:'vendor',valid?undefined:`Enter a valid ${fieldLabels[key].toLowerCase()}.`,[key])
  }
  const countryFor: Record<string,string> = {registration_number:'registration_country',tax_number:'tax_country',account_identifier:'bank_country',routing_identifier:'bank_country'}
  for (const [key, pattern] of Object.entries(idFormats)) {
    const supported = identifier(f[countryFor[key]]) === 'DEMO' && (key !== 'tax_number' || identifier(f.tax_type) === 'DEMO_TAX')
    const valid = pattern.test(identifier(f[key]))
    if (!supported) report('IDENTIFIER_FORMAT','unknown','WAITING_FOR_SCOPE','Identifier validation awaits demo policy coverage.',undefined,undefined,[key])
    else report('IDENTIFIER_FORMAT',valid?'passed':'needs_action',valid?'FORMAT_VALID':'FORMAT_INVALID',valid?`${fieldLabels[key]} matches the demo format.`:`${fieldLabels[key]} is missing or does not match the demo format.`,valid?undefined:'vendor',valid?undefined:`Correct ${fieldLabels[key].toLowerCase()} to match the demo format.`,[key])
  }
}

export function evaluate(input:Input) {
  const {fields:f, evidence, registry, now, version, duplicate, reused, resolved} = input
  const checks:Check[] = []
  const report:Report = (rule_code,result,reason_code,vendor_reason,owner,action,fields=[],sources=[],internal) => {
    checks.push({rule_code,result,mandatory:true,reason_code,vendor_reason,internal_reason:internal??vendor_reason,
      field_paths:fields,evidence_ids:sources.map(e=>e.document_id), action_owner:owner??null,required_action:action??null,
      evaluated_at:now,submission_version:version,rule_set_version:policy})
  }
  validateSubmission(f, report)
  const accepted = (kind:Kind, required:boolean) => {
    const docs = evidence.filter(e=>e.kind===kind)
    if (!docs.length) {
      if (required) report('DOCUMENT_REQUIRED','needs_action','DOCUMENT_MISSING',`The ${kinds[kind].toLowerCase()} is missing.`,'vendor',`Upload a ${kinds[kind].toLowerCase()}.`)
      return undefined
    }
    if (required) report('DOCUMENT_REQUIRED','passed','DOCUMENT_PRESENT',`${kinds[kind]} is attached.`,undefined,undefined,[],docs)
    const usable = docs.find(e=>e.state==='confirmed' && (!e.fields.expiry || e.fields.expiry>=now.slice(0,10)))
    if (docs.length>1 && docs.some(e=>e.source==='automatic')) {
      report('DOCUMENT_REVIEW','needs_action','MULTIPLE_DOCUMENTS',`Multiple ${kinds[kind].toLowerCase()} files need review.`,'reviewer','Review each attachment and resolve conflicting documents.',[],docs)
      return undefined
    }
    if (usable) {
      report('DOCUMENT_REVIEW','passed',usable.source==='automatic'?'AUTOMATIC_READ':'REVIEWED',usable.source==='automatic'?`${kinds[kind]} fields were read automatically.`:`${kinds[kind]} was reviewed.`,undefined,undefined,[],[usable])
      report('DOCUMENT_VALIDITY',usable.fields.expiry?'passed':'not_applicable',usable.fields.expiry?'CURRENT':'NO_EXPIRY',`${kinds[kind]} ${usable.fields.expiry?'is current.':'has no expiry date.'}`,undefined,undefined,[],[usable])
      return usable
    }
    const waiting = docs.some(e=>e.state==='unreviewed')
    const expired = docs.some(e=>e.state==='confirmed')
    report(expired&&!waiting?'DOCUMENT_VALIDITY':'DOCUMENT_REVIEW','needs_action',waiting?'AWAITING_REVIEW':expired?'EXPIRED':'UNREADABLE',
      `${kinds[kind]} ${waiting?'is awaiting review.':expired?'has expired.':'could not be read.'}`,waiting?'reviewer':'vendor',
      waiting?`Review the ${kinds[kind].toLowerCase()}.`:`Upload a replacement ${kinds[kind].toLowerCase()}.`,[],docs)
    return undefined
  }
  const [registration,tax,bank] = requiredKinds.map(kind=>accepted(kind,true))
  const comparison = (rule:string, key:string, doc:Evidence|undefined, fields:string[], label:string, request:string, supported=true) => {
    if (!doc || !supported || !allPresent(f,fields)) {
      report(rule,'unknown','MISSING_PREREQUISITE',`${label} awaits required information.`,undefined,undefined,fields,doc?[doc]:[])
      return
    }
    if (!allPresent(doc.fields,fields)) {
      report(rule,'needs_action','EVIDENCE_FIELDS_MISSING',`${label} could not be established from the evidence.`,'reviewer','Complete the evidence review or mark the document unreadable.',fields,[doc])
      return
    }
    const match = same(f,doc.fields,fields)
    const display = (field:string,value:string) => ['account_identifier','routing_identifier'].includes(field)?mask(value):value
    const details = fields.map(field=>`${fieldLabels[field]}: ${display(field,f[field])} / ${display(field,doc.fields[field])}`).join(' | ')
    const automatic = doc.source==='automatic'
    report(rule,match?'passed':'needs_action',match?'MATCH':key,match?`${label} matches.`:`${label} differs from the submitted details.`,match?undefined:automatic?'reviewer':'vendor',match?undefined:automatic?`Verify the discrepancy in ${label.toLowerCase()} against the uploaded document.`:request,fields,[doc],details)
  }
  const demoRegistration = identifier(f.registration_country)==='DEMO' && identifier(f.entity_type)==='REGISTERED_COMPANY'
  const demoTax = identifier(f.tax_country)==='DEMO' && identifier(f.tax_type)==='DEMO_TAX'
  const demoBank = identifier(f.bank_country)==='DEMO'
  comparison('ENTITY_CONSISTENCY','REGISTRATION_MISMATCH',registration,['legal_name','registration_country','registration_number'],'Registration identity','Correct the submitted legal identity or provide matching registration evidence.',demoRegistration)
  const registrationLabel = idFormats.registration_number.test(identifier(f.registration_number)) ? ` (${identifier(f.registration_number)})` : ''
  comparison('ENTITY_CONSISTENCY','TAX_ENTITY_MISMATCH',tax,['legal_name','registration_number'],'Tax certificate legal identity',`Provide a tax certificate for ${safeName(f.legal_name??'')}${registrationLabel}, or correct the submitted legal identity.`,demoRegistration&&demoTax)
  comparison('TAX_CONSISTENCY','TAX_MISMATCH',tax,['tax_country','tax_type','tax_number'],'Tax details','Correct the tax details or provide a matching tax certificate.',demoTax)
  comparison('BANK_DETAILS_MATCH','BANK_MISMATCH',bank,bankProofFields,'Bank details','Correct the bank details or upload bank proof for the submitted holder and account.',demoBank)

  let linked = false
  const differentTradingName = !!name(f.trading_name) && name(f.trading_name)!==name(f.legal_name)
  if (!differentTradingName) report('TRADING_NAME_LINK','not_applicable','NO_DISTINCT_NAME','No distinct trading name was supplied.')
  else if (!demoRegistration || !allPresent(f,['legal_name','registration_number'])) report('TRADING_NAME_LINK','unknown','MISSING_PREREQUISITE','Trading-name linkage awaits the submitted legal identity.')
  else {
    const fromRegistration = registration && same(f,registration.fields,['legal_name','registration_number','trading_name'])
    const separate = !fromRegistration && accepted('trading_name_link',false)
    const source = fromRegistration ? registration : separate || undefined
    linked = !!source && same(f,source.fields,['legal_name','registration_number','trading_name']) &&
      (!!fromRegistration || (!!source.fields.statement?.trim() && resolved('trading_name',[source])))
    const attached = evidence.some(e=>e.kind==='trading_name_link')
    if (linked) report('TRADING_NAME_LINK','passed','LINKED','The trading name is linked to the legal entity.',undefined,undefined,[],[source!])
    else if (source?.fields.statement?.trim() && same(f,source.fields,['legal_name','registration_number','trading_name'])) report('TRADING_NAME_LINK','needs_action','LINK_REVIEW','The trading-name link awaits confirmation.','reviewer','Confirm the trading-name link.',[],[source])
    else if (attached && !source) report('TRADING_NAME_LINK','unknown','WAITING_FOR_DOCUMENT','Trading-name linkage awaits usable evidence.')
    else report('TRADING_NAME_LINK','needs_action','LINK_MISSING','The trading name needs a documented link.', 'vendor',`Provide evidence linking ${safeName(f.trading_name)} to ${safeName(f.legal_name)}.`,[],source?[source]:[])
  }

  const registryReady = demoRegistration && idFormats.registration_number.test(identifier(f.registration_number))
  if (!registryReady) {
    report('ELIGIBILITY','unknown','WAITING_FOR_IDENTITY','Registry verification awaits a supported registration identity.')
    report('ENTITY_CONSISTENCY','unknown','WAITING_FOR_REGISTRY','Registry identity has not been verified.')
  } else if (registry.state==='ACTIVE'||registry.state==='CLOSED') {
    const matches = !!registry.legal_name && !!name(f.legal_name) && name(f.legal_name)===name(registry.legal_name)
    if (!f.legal_name?.trim()) report('ENTITY_CONSISTENCY','unknown','WAITING_FOR_NAME','Registry identity comparison awaits the legal name.')
    else report('ENTITY_CONSISTENCY',matches?'passed':'needs_action',matches?'REGISTRY_MATCH':'REGISTRY_MISMATCH',matches?'The simulated registry identity matches.':'The legal name differs from the simulated registry.',matches?undefined:'vendor',matches?undefined:'Check the legal name and registration number.', ['legal_name','registration_number'],[],`${f.legal_name} / ${registry.legal_name??'Unknown'}`)
    if (registry.state==='ACTIVE') report('ELIGIBILITY','passed','ACTIVE','The simulated registry shows an active company.')
    else if (matches && registration && same(f,registration.fields,['legal_name','registration_country','registration_number']) && resolved('reject_closed',[registration])) report('ELIGIBILITY','confirmed_rejection','CLOSED_CONFIRMED','The reviewer confirmed that the simulated registry lists the company as closed.',undefined,undefined,[],[registration])
    else report('ELIGIBILITY','needs_action','CLOSED_REVIEW','The simulated registry shows a closed company and needs reviewer confirmation.','reviewer','Verify identity and confirm the closed-company observation.')
  } else {
    report('ELIGIBILITY','unknown',registry.state,'Simulated registry verification is currently incomplete.','system','Retry registry verification.')
    report('ENTITY_CONSISTENCY','unknown','WAITING_FOR_REGISTRY','Registry identity has not been verified.')
  }

  const identityReady = registryReady && !!name(f.legal_name)
  if (input.changedIdentity) report('ENTITY_DUPLICATE','needs_action','CANONICAL_IDENTITY_CHANGED','This case is already associated with a different approved legal identity.','vendor','Restore the approved registration identity or create a separate case for the new company.')
  else if (!identityReady) report('ENTITY_DUPLICATE','unknown','WAITING_FOR_IDENTITY','Duplicate review awaits a supported legal identity.')
  else if (!duplicate) report('ENTITY_DUPLICATE','not_applicable','NO_DUPLICATE','No existing vendor has this registration identity.')
  else if (registration && same(f,registration.fields,['legal_name','registration_country','registration_number']) && resolved('duplicate',[registration])) {
    report('ENTITY_DUPLICATE','passed','DUPLICATE_LINKED','The reviewer linked the existing legal entity.',undefined,undefined,[],[registration])
    if (duplicate.canonical_bank!==input.bankFingerprint) report('BANK_REUSE','needs_action','CANONICAL_BANK_DIFFERS','A banking update must start in the original authorized case.','reviewer','Coordinate the bank change in the original authorized case.')
  } else report('ENTITY_DUPLICATE','needs_action','DUPLICATE_REVIEW','The legal identity needs reviewer verification.','reviewer','Verify the duplicate identity and link the existing vendor.')

  const bankReady = demoBank && allPresent(f,bankProofFields) && idFormats.account_identifier.test(identifier(f.account_identifier)) && idFormats.routing_identifier.test(identifier(f.routing_identifier))
  const formMatches = bankReady && !!bank && same(f,bank.fields,bankProofFields)
  const legalHolder = name(f.account_holder_name)===name(f.legal_name) && !!name(f.legal_name)
  const aliasHolder = !!name(f.trading_name) && name(f.account_holder_name)===name(f.trading_name)
  const needsAuthorization = formMatches && (reused || (!legalHolder && !aliasHolder))
  const auth = needsAuthorization ? accepted('shared_account_authorization',false) : undefined
  const authMatches = !!auth && same(f,auth.fields,[...bankProofFields,'registration_number']) && !!auth.fields.relationship?.trim() && !!auth.fields.permission?.trim()
  const authorized = authMatches && resolved('shared_account',[auth!,bank!])
  const authAttached = evidence.some(e=>e.kind==='shared_account_authorization')
  if (needsAuthorization && !authorized) {
    if (authMatches) report('BANK_REUSE','needs_action','AUTHORIZATION_REVIEW','The account authorization awaits reviewer confirmation.','reviewer','Confirm the exact account arrangement.',[],[auth!])
    else if (authAttached&&!auth) report('BANK_REUSE','unknown','WAITING_FOR_AUTHORIZATION','The account authorization awaits usable evidence.')
    else report('BANK_REUSE','needs_action','AUTHORIZATION_REQUIRED','The submitted account requires evidence of authorization.','vendor','Upload authorization connecting the company and exact holder, account and routing details to the payment arrangement.',[],auth?[auth]:[])
  } else if (!formMatches) report('BANK_REUSE','unknown','WAITING_FOR_BANK_PROOF','Bank reuse checks await matching bank proof.')
  else if (authorized) report('BANK_REUSE','passed','AUTHORIZED','The account arrangement was authorized.',undefined,undefined,[],[auth!,bank!])
  else if (duplicate) report('BANK_REUSE','not_applicable','SAME_ENTITY','Same-entity reuse is handled by duplicate review.')
  else report('BANK_REUSE','not_applicable','NO_REUSE','No other legal entity uses the submitted account.')
  if (!formMatches || !name(f.legal_name) || (!legalHolder&&!authorized)) {
    if (formMatches && aliasHolder && linked && !reused) report('BANK_OWNERSHIP','passed','LINKED_HOLDER','The account holder is an evidenced trading name.',undefined,undefined,[],[bank!])
    else report('BANK_OWNERSHIP','unknown','WAITING_FOR_OWNERSHIP','Bank ownership awaits matching evidence and the applicable relationship checks.')
  } else report('BANK_OWNERSHIP','passed',authorized?'AUTHORIZED_HOLDER':'LEGAL_HOLDER','The account holder is supported by reviewed evidence.',undefined,undefined,[],authorized?[bank!,auth!]:[bank!])

  if (input.rejectionReason) report('REVIEWER_DECISION','confirmed_rejection','REJECTED_BY_REVIEWER',input.rejectionReason)
  const rejected = checks.find(check=>check.result==='confirmed_rejection')
  const decision:Decision = rejected?'rejected':checks.some(check=>check.result==='needs_action'||check.result==='unknown')?'pending':'approved'
  const actionable = checks.filter(check=>check.action_owner&&check.required_action)
  const issues:Issue[] = rejected ? [] : [...new Map(actionable.map(check=>[check.required_action,{code:check.rule_code,owner:check.action_owner!,reason:check.vendor_reason,required_action:check.required_action!}])).values()]
    .sort((a,b)=>['vendor','reviewer','system'].indexOf(a.owner)-['vendor','reviewer','system'].indexOf(b.owner)||a.required_action.localeCompare(b.required_action))
  const next_action = rejected?`${rejected.vendor_reason} Request reviewer reconsideration if the evidence is incorrect.`:
    decision==='approved'?'The checks are complete under the demo policy.':
    issues.some(issue=>issue.owner==='vendor')?'Provide the requested corrections and resubmit.':
    issues.some(issue=>issue.owner==='system')?'Verification is incomplete. Your submission remains pending and will be retried.':
    'Under review. No action is required from you now.'
  return {decision, checks, issues, next_action}
}
