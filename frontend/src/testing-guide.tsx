import { business, required } from '../shared/demo.js'
import { groups, kinds } from '../shared/model.js'
import { Brand } from './ui.js'

const files = import.meta.glob<string>('../demo-fixtures/{clearfield,meadow}-{company_registration,tax_certificate,bank_proof}.pdf', {
  eager:true, query:'?url', import:'default'
})
const accounts = [
  ['Vendor','vendor@example.test','VendorDemo!2026'],
  ['Second vendor','vendor-b@example.test','SecondVendor!2026'],
  ['Reviewer','reviewer@example.test','ReviewerDemo!2026']
]
const scenarios = [
  {key:'clearfield',label:'Correct submission',outcome:'On a first submission, all three documents match and the case is approved automatically.'},
  {key:'meadow',label:'Incorrect submission',outcome:'The tax certificate belongs to Cedar Office Limited (REG-000999). The case stays pending for reviewer investigation.'}
] as const

export function TestingGuide() {
  return <main className="guide">
    <header className="guide-header"><Brand/></header>
    <div className="guide-body">
      <header className="page-heading"><div><h1>Test VerifyLane</h1>
        <p>Sign in as a vendor to submit one of the examples below. Use the reviewer account to inspect its documents and decision.</p></div>
        <a href="#/login" className="button primary">Continue to sign in</a>
      </header>
      <section className="panel section"><h2>Demo accounts</h2>
        {import.meta.env.MODE==='private'&&<p>These credentials work in the local demo. On this site, sign in with your assigned vendor or reviewer account.</p>}
        <div className="guide-accounts">{accounts.map(([role,email,password])=><div key={email}>
          <h3>{role}</h3><dl><dt>Email</dt><dd>{email}</dd><dt>Password</dt><dd><code>{password}</code></dd></dl>
        </div>)}</div>
      </section>
      <div className="guide-scenarios">{scenarios.map(({key,label,outcome})=>{
        const fields = business(key)
        return <section className="panel section" key={key}><div className="section-heading">
          <h2>{label}</h2><h3>{fields.legal_name}</h3><p>{outcome}</p></div>
          <h3>Sample documents</h3>
          <ul>{required.map(kind=><li key={kind}><a download={`${key}-${kind}.pdf`} href={files[`../demo-fixtures/${key}-${kind}.pdf`]}>{kinds[kind]} (PDF)</a></li>)}</ul>
          <details><summary>Form values</summary>{Object.entries(groups).map(([group,labels])=><div key={group}>
            <h3>{group}</h3><dl className="guide-fields">{Object.entries(labels).map(([field,title])=><div key={field}>
              <dt>{title}</dt><dd>{fields[field]||'Leave blank'}</dd></div>)}</dl></div>)}</details>
        </section>
      })}</div>
    </div>
  </main>
}
