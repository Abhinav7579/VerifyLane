import { useState, type FormEvent } from 'react'
import { groups, kinds, type CaseDetail, type DocumentInfo, type Fields, type Kind } from '../shared/model.js'
import { api } from './api.js'
import { expected, Notice } from './ui.js'

export function Editor({data,perform,busy,onChange,onSubmit}:{data:CaseDetail,perform:(work:()=>Promise<void>)=>Promise<void>,busy:boolean,onChange:(data:CaseDetail)=>void,onSubmit:(data:CaseDetail)=>Promise<void>}) {
  const [changes,setChanges] = useState<Fields>({})
  const [ids,setIds] = useState(data.draft.document_ids)
  const [kind,setKind] = useState<Kind>('company_registration')
  const [file,setFile] = useState<File>()
  const [uploadCount,setUploadCount] = useState(0)
  const [saved,setSaved] = useState(false)
  const display = {...data.draft.fields,...changes}
  const banking = ['account_identifier','routing_identifier']
  const patch = () => api<CaseDetail>(`/cases/${data.id}/draft`,'PATCH',{...expected(data),fields:changes,document_ids:ids})
  function save(submit:boolean) {
    void perform(async()=>{
      const updated = await patch()
      setChanges({})
      onChange(updated)
      setSaved(!submit)
      if (submit) await onSubmit(await api<CaseDetail>(`/cases/${data.id}/submit`,'POST',expected(updated)))
    })
  }
  function upload() {
    if (!file) return
    void perform(async()=>{
      const body = new FormData()
      body.append('kind',kind)
      body.append('expected_version',String(data.version))
      body.append('expected_revision',String(data.revision))
      body.append('file',file)
      const result = await api<{document:DocumentInfo,revision:number}>(`/cases/${data.id}/documents`,'POST',body)
      const nextIds = [result.document.id,...ids.filter(id=>data.documents.find(doc=>doc.id===id)?.kind!==kind)]
      setIds(nextIds.length<=10?nextIds:ids)
      onChange({...data,revision:result.revision,documents:[result.document,...data.documents]})
      setSaved(false)
      setFile(undefined)
      setUploadCount(uploadCount+1)
    })
  }
  function handleSubmit(event:FormEvent) {event.preventDefault();save(true)}
  return <form className="submission-form" onSubmit={handleSubmit} noValidate>
    {data.issues.some(issue=>issue.owner==='vendor')&&<section className="panel section">
      <div className="section-heading"><h2>Requested corrections</h2></div>
      <ul className="correction-list">{data.issues.filter(issue=>issue.owner==='vendor').map(issue=><li key={issue.required_action}>{issue.required_action}</li>)}</ul>
    </section>}
    {Object.entries(groups).map(([group,fields])=><section className="panel section" key={group}>
      <div className="section-heading"><h2>{group}</h2>{group==='Banking'&&<p>Existing account and routing identifiers are masked. Enter a replacement to update either value.</p>}</div>
      <div className="form-grid">{Object.entries(fields).map(([key,label])=>{
        const placeholder:Record<string,string> = {entity_type:'registered_company',registration_country:'DEMO',tax_country:'DEMO',bank_country:'DEMO',
          registration_number:'REG-000000',tax_type:'DEMO_TAX',tax_number:'TAX-00000000',account_identifier:'ACCT-0000000000',routing_identifier:'ROUTE-0000'}
        const sensitive = banking.includes(key)
        return <label key={key}>{label}<input name={key} type={key==='contact_email'?'email':'text'} autoComplete="off"
          placeholder={sensitive?(data.draft.fields[key]||placeholder[key]):placeholder[key]}
          value={sensitive?(changes[key]??''):(display[key]??'')}
          maxLength={key==='contact_email'?254:['contact_name','bank_name'].includes(key)?120:200}
          onChange={e=>{setChanges({...changes,[key]:e.target.value});setSaved(false)}}/></label>
      })}</div>
    </section>)}
    <section className="panel section"><div className="section-heading"><h2>Supporting documents</h2>
      <p>PDF, PNG or JPEG, up to 10 MiB per file. Attach up to 10 documents.</p></div>
      <div className="upload-row">
        <label>Document type<select value={kind} onChange={e=>setKind(e.target.value as Kind)}>{Object.entries(kinds).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label>File<input key={uploadCount} type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={e=>setFile(e.target.files?.[0])}/></label>
        <button type="button" className="button secondary" onClick={upload} disabled={busy||!file}>Upload document</button>
      </div>
      {!!data.documents.length&&<div className="attachments">{data.documents.map(doc=><div className="attachment" key={doc.id}>
        <label><input type="checkbox" checked={ids.includes(doc.id)} disabled={busy||(!ids.includes(doc.id)&&ids.length>=10)}
          onChange={e=>{setIds(e.target.checked?[...ids,doc.id]:ids.filter(id=>id!==doc.id));setSaved(false)}}/>
          <span><strong>{kinds[doc.kind]}</strong><small>{doc.original_name}</small></span></label><a href={`/api/documents/${doc.id}`}>Download</a>
      </div>)}</div>}
    </section>
    {saved&&<Notice tone="success">Draft saved.</Notice>}
    <div className="form-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>save(false)}>Save draft</button>
      <button className="button primary" disabled={busy}>{busy?'Working…':data.version?'Resubmit for review':'Submit for review'}</button></div>
  </form>
}
