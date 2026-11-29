import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { actions, evidenceFields, fieldLabels, kinds, type Action, type Audit, type CaseDetail, type DocumentInfo, type Evidence, type Fields, type Kind, type Notification, type User, type VersionDetail } from '../shared/model.js'
import { api, ApiError, errorText } from './api.js'
import { Badge, capitalize, caseUrl, date, Empty, expected, Notice, Ownership } from './ui.js'
import { Editor } from './editor.js'

type Tab = 'overview'|'evidence'|'history'
type Operation = (work:()=>Promise<void>)=>Promise<void>

export function CasePage({id,edit,user,from,initialVersion}:{id:string,edit:boolean,user:User,from:string,initialVersion:number|null}) {
  const [data,setData] = useState<CaseDetail>()
  const [snapshot,setSnapshot] = useState<VersionDetail>()
  const [selected,setSelected] = useState<number|null>(initialVersion)
  const [history,setHistory] = useState<Audit[]>([])
  const [notifications,setNotifications] = useState<Notification[]>([])
  const [tab,setTab] = useState<Tab>('overview')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const reviewer = user.role==='reviewer'
  const path = `/cases/${id}`
  const refresh = useCallback(async (latest?:CaseDetail)=>{
    const detail = latest??await api<CaseDetail>(path)
    const version = selected!==null&&detail.versions.some(v=>v.version===selected)?selected:detail.version
    const [current,timeline,messages] = await Promise.all([
      version?api<VersionDetail>(`${path}/versions/${version}`):undefined,
      api<Audit[]>(`${path}/audit`),api<Notification[]>(`${path}/notifications`)
    ])
    setData(detail)
    setSnapshot(current)
    setHistory(timeline)
    setNotifications(messages)
  },[path,selected])
  useEffect(()=>{refresh().catch(err=>setError(errorText(err)))},[refresh])
  const perform:Operation = async work=>{
    setBusy(true)
    setError('')
    try {await work()}
    catch (err) {
      setError(errorText(err))
      if (err instanceof ApiError&&err.status===409) await refresh().catch(()=>{})
    } finally {setBusy(false)}
  }
  const mutate = (endpoint:string,body:object)=>perform(async()=>{
    if (data) await refresh(await api<CaseDetail>(`${path}/${endpoint}`,'POST',{...expected(data),...body}))
  })
  if (!data) return <>{error?<Notice tone="error">{error}</Notice>:<Notice>Loading case…</Notice>}<p><a href="#/workspace">Return to workspace</a></p></>
  if (edit && !reviewer && data.decision!=='rejected') {
    return <><a className="back-link" href={caseUrl(id)}>Case overview</a>
      <header className="page-heading"><div><h1>{data.version?'Edit submission':'New submission'}</h1>
        <p>{data.version?`Changes will create version ${data.version+1} when submitted.`:'Enter your company details and attach supporting evidence.'}</p></div></header>
      {error&&<Notice tone="error">{error}</Notice>}
      <Editor data={data} perform={perform} busy={busy} onChange={setData} onSubmit={async latest=>{setSelected(null);await refresh(latest);location.hash=caseUrl(id)}}/>
    </>
  }
  const onCurrent = !snapshot || snapshot.version===data.version
  const status = snapshot?.evaluation?.decision??data.decision
  return <>
    <a className="back-link" href={from?`#/review/${from}`:'#/workspace'}>{from?`${capitalize(from)} cases`:reviewer?'Review queue':'My submissions'}</a>
    <header className="page-heading">
      <div><div className="case-key">{id}{snapshot&&` • Version ${snapshot.version}`}</div>
        <h1>{snapshot?.fields.legal_name||data.name}</h1><p>Updated {date(data.updated_at)}</p></div>
      <div className="heading-actions"><Badge decision={status}/>{!reviewer&&data.decision!=='rejected'&&<a className="button primary" href={`${caseUrl(id)}/edit`}>{data.version?'Edit submission':'Continue draft'}</a>}</div>
    </header>
    {error&&<Notice tone="error">{error}</Notice>}
    {!!data.versions.length&&<div className="case-toolbar">
      <nav aria-label="Case sections" className="tabs">{(['overview','evidence','history'] as Tab[]).map(value=>
        <button key={value} className={tab===value?'active':''} aria-pressed={tab===value} onClick={()=>setTab(value)}>{capitalize(value)}</button>)}</nav>
      <label className="version-select">Version <select value={selected??data.version} onChange={e=>setSelected(Number(e.target.value)===data.version?null:Number(e.target.value))}>
        {data.versions.map(v=><option key={v.version} value={v.version}>v{v.version}{v.version===data.version?' (current)':''}</option>)}
      </select></label>
    </div>}
    {!data.version&&<section className="panel"><Empty title="This case is a draft">Submit the draft to start the review.</Empty></section>}
    {snapshot&&tab==='overview'&&<>
      <DecisionSummary snapshot={snapshot} reviewer={reviewer} notification={onCurrent?data.notification:notifications.find(n=>n.version===snapshot.version)}/>
      {reviewer&&onCurrent&&<ReviewActions key={`${snapshot.version}:${snapshot.evaluation?.id??''}`} snapshot={snapshot} busy={busy} mutate={mutate}/>}
      <Submission snapshot={snapshot}/>
      <Checks snapshot={snapshot} reviewer={reviewer}/>
    </>}
    {snapshot&&tab==='evidence'&&<section className="panel section">
      <div className="section-heading"><h2>Supporting evidence</h2><p>Documents attached to version {snapshot.version}.</p></div>
      {!snapshot.documents.length&&<Empty title="No evidence attached">Documents appear here after a vendor includes them in a submission.</Empty>}
      <div className="document-list">{snapshot.documents.map(doc=><EvidenceCard key={`${snapshot.version}:${doc.id}:${snapshot.evidence?.find(e=>e.document_id===doc.id)?.id??''}`} doc={doc}
        evidence={snapshot.evidence?.find(e=>e.document_id===doc.id)} editable={reviewer&&onCurrent&&status!=='rejected'} busy={busy} mutate={mutate}/>)}</div>
    </section>}
    {tab==='history'&&<div className="history-grid">
      <section className="panel section"><div className="section-heading"><h2>Version history</h2></div>
        <div className="history-rows">{data.versions.map(v=><button className="version-row" key={v.version} onClick={()=>{setSelected(v.version===data.version?null:v.version);setTab('overview')}}>
          <span><strong>Version {v.version}</strong><small>{date(v.created_at)}</small></span><Badge decision={v.decision}/></button>)}</div>
        <div className="section-heading message-heading"><h2>In-app messages</h2></div>
        <div className="history-rows">{notifications.map(n=><article className="message" key={n.id}><small>{date(n.created_at)}</small><p>{n.message}</p></article>)}</div>
      </section>
      <section className="panel section"><div className="section-heading"><h2>{reviewer?'Audit history':'Case activity'}</h2></div>
        <ol className="timeline">{history.map(event=><li key={event.id}>
          <strong>{capitalize(event.type.replaceAll('_',' '))}</strong><small>{date(event.created_at)} · {event.actor_role}{event.actor_id?` (${event.actor_id})`:''}{event.version?` · v${event.version}`:''}</small>
          <p>{event.summary}</p>
          {!!event.evidence_ids?.length&&<div className="audit-links">{event.evidence_ids.map((doc,i)=><a key={doc} href={`/api/documents/${doc}`}>Evidence {i+1}</a>)}</div>}
        </li>)}</ol>
      </section>
    </div>}
  </>
}

function DecisionSummary({snapshot,reviewer,notification}:{snapshot:VersionDetail,reviewer:boolean,notification?:Notification}) {
  const evaluation = snapshot.evaluation
  if (!evaluation) return <Notice>This version is awaiting evaluation.</Notice>
  return <section className="panel section decision-panel">
    <div className="section-heading"><h2>Decision and next steps</h2><p>{evaluation.next_action}</p></div>
    {snapshot.registry&&<div className="registry"><span className="demo-label"><span/> Demo verification</span><strong>{snapshot.registry.state}</strong><span>{snapshot.registry.legal_name}</span><small>Mock registry · {date(snapshot.registry.observed_at)}</small></div>}
    {!!evaluation.issues.length&&<ul className="issues">{evaluation.issues.map((issue,index)=><li key={`${issue.code}:${index}`}>
      <Ownership owner={issue.owner}/><div><strong>{issue.reason}</strong>{(reviewer||issue.owner==='vendor')&&<p>{issue.required_action}</p>}</div>
    </li>)}</ul>}
    {notification&&<details className="message-preview"><summary>View in-app message</summary><p>{notification.message}</p></details>}
  </section>
}

function Submission({snapshot}:{snapshot:VersionDetail}) {
  return <details className="panel section collapsible"><summary>Submitted details</summary>
    <dl className="snapshot-fields">{Object.entries(fieldLabels).map(([key,label])=><div key={key}>
      <dt>{label.replace(' (optional)','')}</dt><dd>{snapshot.fields[key]||'—'}</dd>
    </div>)}</dl>
  </details>
}

function Checks({snapshot,reviewer}:{snapshot:VersionDetail,reviewer:boolean}) {
  const checks = snapshot.evaluation?.checks
  if (!checks) return null
  const ordered = [...checks].sort((a,b)=>Number(!!b.action_owner)-Number(!!a.action_owner))
  return <details className="panel section collapsible"><summary>Rule results <span className="small-count">{checks.length}</span></summary>
    <ul className="checks">{ordered.map((check,i)=><li key={`${check.rule_code}-${i}`}>
      <div><strong>{capitalize(check.rule_code.toLowerCase().replaceAll('_',' '))}</strong><p>{check.vendor_reason}</p>
        {reviewer&&check.internal_reason!==check.vendor_reason&&<small>{check.internal_reason}</small>}
        {!!check.evidence_ids.length&&<div className="audit-links">{check.evidence_ids.map(id=><a key={id} href={`/api/documents/${id}`}>{kinds[snapshot.documents.find(doc=>doc.id===id)?.kind??'bank_proof']}</a>)}</div>}
      </div><span className={`check-result ${check.result}`}>{capitalize(check.result.replaceAll('_',' '))}</span>
    </li>)}</ul>
  </details>
}

type Mutate = (endpoint:string,body:object)=>Promise<void>
function ReviewActions({snapshot,busy,mutate}:{snapshot:VersionDetail,busy:boolean,mutate:Mutate}) {
  const [choice,setChoice] = useState('')
  const [reason,setReason] = useState('')
  const checks = snapshot.evaluation?.checks??[]
  const has = (code:string) => checks.some(check=>check.reason_code===code)
  const registryMatch = has('REGISTRY_MATCH')
  const rejected = snapshot.evaluation?.decision==='rejected'
  const available:Action[] = ['reject_submission']
  if (has('LINK_REVIEW')) available.push('trading_name')
  if (has('DUPLICATE_REVIEW')&&registryMatch) available.push('duplicate')
  if (has('AUTHORIZATION_REVIEW')) available.push('shared_account')
  if (has('CLOSED_REVIEW')&&registryMatch) available.push('reject_closed')
  return <section className="panel section">
    <div className="section-heading review-heading"><div><h2>Reviewer actions</h2><p>Actions are recorded for version {snapshot.version}.</p></div>
      {!rejected&&<button className="button secondary" disabled={busy} onClick={()=>void mutate('evaluate',{})}>Retry verification</button>}</div>
    {rejected||available.length?<form className="review-action" onSubmit={e=>{
      e.preventDefault()
      void mutate(rejected?'reopen':'review-actions',rejected?{reason}:{type:choice,reason})
    }}>
      {!rejected&&<label>Review action<select value={choice} required onChange={e=>setChoice(e.target.value)}>
        <option value="">Choose an action</option>{available.map(action=><option key={action} value={action}>{actions[action]}</option>)}
      </select></label>}
      <label>{choice==='reject_submission'?'Rejection reason shown to the vendor':'Reason'}<input value={reason} onChange={e=>setReason(e.target.value)} required maxLength={500} placeholder="Enter the evidence and reason"/></label>
      <button className="button primary" disabled={busy||!reason.trim()||(!rejected&&!choice)}>{rejected?'Reopen case':choice==='reject_submission'?'Reject submission':'Record action'}</button>
    </form>:null}
  </section>
}

function EvidenceCard({doc,evidence,editable,busy,mutate}:{doc:DocumentInfo,evidence?:Evidence,editable:boolean,busy:boolean,mutate:Mutate}) {
  const [fields,setFields] = useState<Fields>(()=>Object.fromEntries(Object.entries(evidence?.fields??{}).filter(([key])=>!['account_identifier','routing_identifier'].includes(key))))
  const [state,setState] = useState<'confirmed'|'unreadable'>('confirmed')
  const [reason,setReason] = useState('')
  function save(e:FormEvent) {
    e.preventDefault()
    void mutate('evidence-reviews',{document_id:doc.id,fields,state,reason})
  }
  return <article className="document-card">
    <div className="document-head"><div className="file-icon" aria-hidden="true">▤</div><div className="document-title"><h3>{kinds[doc.kind]}</h3><p>{doc.original_name} · {Math.max(1,Math.round(doc.byte_length/1024))} KB</p></div>
      {evidence&&<span className={`check-result ${evidence.state==='confirmed'?'passed':'unknown'}`}>{capitalize(evidence.state)}</span>}
      <a className="button secondary" href={`/api/documents/${doc.id}?view=1`} target="_blank" rel="noopener noreferrer">View document</a>
      <a className="button secondary" href={`/api/documents/${doc.id}`}>Download</a>
    </div>
    {evidence?.reason&&<p className="review-note">{evidence.source==='automatic'?'Automatic check':'Manual review'} · {evidence.reason}</p>}
    {evidence?.state==='confirmed'&&<details className="existing-evidence"><summary>Recorded evidence fields</summary>
      <dl className="snapshot-fields">{Object.entries(evidence.fields).filter(([,value])=>value).map(([key,value])=><div key={key}><dt>{fieldLabels[key]??capitalize(key)}</dt><dd>{value}</dd></div>)}</dl>
    </details>}
    {editable&&<details className="evidence-editor" open={evidence?.state==='unreviewed'?true:undefined}>
      <summary>{evidence?.state==='unreviewed'?'Enter evidence':'Update evidence review'}</summary>
      <form onSubmit={save}>
        <label>Review outcome<select value={state} onChange={e=>setState(e.target.value as typeof state)}><option value="confirmed">Confirmed</option><option value="unreadable">Unreadable</option></select></label>
        {state==='confirmed'&&<div className="form-grid">{evidenceFields[doc.kind].map(key=><label key={key}>{fieldLabels[key]??capitalize(key)}{key==='expiry'?' (optional)':''}
          <input value={fields[key]??''} type={key==='expiry'?'date':'text'} maxLength={500}
            onChange={e=>setFields({...fields,[key]:e.target.value})}/></label>)}</div>}
        <label>Review reason<textarea required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Describe what you verified or why a replacement is needed"/></label>
        <button className="button primary" disabled={busy}>Save evidence review</button>
      </form>
    </details>}
  </article>
}
