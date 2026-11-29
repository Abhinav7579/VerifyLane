export const policy = 'DEMO_CORPORATE_V1'
export const groups = {
  Company: {legal_name:'Legal name', trading_name:'Trading name (optional)', entity_type:'Entity type', registration_country:'Registration country', registration_number:'Registration number', address_line1:'Address line 1', address_line2:'Address line 2 (optional)', city:'City', postal_code:'Postal code'},
  Contact: {contact_name:'Contact name', contact_email:'Contact email'},
  Tax: {tax_country:'Tax country', tax_type:'Tax type', tax_number:'Tax number'},
  Banking: {account_holder_name:'Account holder', bank_country:'Bank country', bank_name:'Bank name', account_identifier:'Account identifier', routing_identifier:'Routing identifier'}
}
export const fieldLabels: Record<string,string> = Object.assign({}, ...Object.values(groups))
export const kinds = {
  company_registration:'Company registration', tax_certificate:'Tax certificate', bank_proof:'Bank proof',
  trading_name_link:'Trading-name link', shared_account_authorization:'Shared-account authorization'
}
export type Kind = keyof typeof kinds
export const evidenceFields: Record<Kind,string[]> = {
  company_registration:['legal_name','registration_country','registration_number','trading_name','expiry'],
  tax_certificate:['legal_name','registration_number','tax_country','tax_type','tax_number','expiry'],
  bank_proof:['account_holder_name','bank_country','account_identifier','routing_identifier','expiry'],
  trading_name_link:['legal_name','registration_number','trading_name','statement','expiry'],
  shared_account_authorization:['registration_number','account_holder_name','bank_country','account_identifier','routing_identifier','relationship','permission','expiry']
}
export const actions = {
  trading_name:'Confirm trading-name link', duplicate:'Link duplicate entity',
  shared_account:'Authorize shared account', reject_closed:'Confirm closed company', reject_submission:'Reject submission'
}
export type Action = keyof typeof actions
export type Fields = Record<string,string>
export type Decision = 'approved'|'pending'|'rejected'
export type Owner = 'vendor'|'reviewer'|'system'
export type Result = 'passed'|'needs_action'|'unknown'|'not_applicable'|'confirmed_rejection'
export type Registry = {state:'ACTIVE'|'CLOSED'|'UNKNOWN'|'UNAVAILABLE', legal_name?:string, source:'mock_registry', observed_at:string, revision:number}
export type Check = {
  rule_code:string, result:Result, mandatory:boolean, reason_code:string, internal_reason:string,
  vendor_reason:string, field_paths:string[], evidence_ids:string[], action_owner:Owner|null,
  required_action:string|null, evaluated_at:string, submission_version:number, rule_set_version:string
}
export type Evidence = {
  source?:'automatic'|'manual',
  document_id:string, kind:Kind, id?:string, state:'unreviewed'|'confirmed'|'unreadable',
  fields:Fields, reason?:string, reviewer?:string, created_at?:string, supersedes?:string|null
}
export type DocumentInfo = {id:string, kind:Kind, original_name:string, media_type:string, byte_length:number, created_at:string}
export type User = {id:string,email:string,role:'vendor'|'reviewer'}
export type Issue = {code:string, owner:Owner, reason:string, required_action:string}
export type Notification = {id:string,version:number,message:string,created_at:string,channel:'in_app',delivery_state:'available'}
export type Evaluation = {id:string, decision:Decision, checks:Check[], issues:Issue[], next_action:string, created_at:string}
export type CaseSummary = {
  id:string, name:string, version:number, revision:number, decision:Decision|null, updated_at:string, issues:Issue[]
}
export type CaseDetail = CaseSummary & {
  draft:{fields:Fields, document_ids:string[]}, documents:DocumentInfo[],
  versions:{version:number,created_at:string,decision:Decision|null}[],
  notification?:Notification, linked_vendor_id?:string
}
export type VersionDetail = {
  version:number, created_at:string, fields:Fields, documents:DocumentInfo[], evaluation?:Evaluation,
  registry?:Registry, evidence?:Evidence[], resubmission_allowed:boolean, rule_set_version:string,
  case_id:string, current_revision:number, verification_mode:'demo', account_display:string
}
export type Audit = {id:string, version:number, created_at:string, actor_role:string, actor_id?:string, type:string, summary:string, evidence_ids?:string[], rule_set_version?:string}
