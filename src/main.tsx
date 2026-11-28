import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { CaseSummary, User } from '../shared/model.js'
import { api, ApiError, errorText } from './api.js'
import { CasePage } from './case-page.js'
import { Badge, Brand, caseUrl, date, Empty, Notice, Ownership } from './ui.js'
import './styles.css'

function Login({onLogin}:{onLogin:(user:User)=>void}) {
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try { onLogin(await api<User>('/auth/login','POST',data)) }
    catch (err) { setError(errorText(err)) }
    finally { setBusy(false) }
  }
  return <div className="login-layout">
    <aside className="login-aside">
      <Brand/>
      <div className="login-intro">
        <div className="login-status"><span/> Demo verification</div>
        <h1>Vendor onboarding</h1>
        <p>Submit company records, review supporting evidence, and track decisions in one place.</p>
        <div className="login-flow" aria-label="Workflow"><span>Submission</span><b></b><span>Review</span><b></b><span>Decision</span></div>
      </div>
      <div className="login-footer">VendorCheck workspace</div>
    </aside>
    <main className="login-main">
      <form className="login-form" onSubmit={submit}>
        <h2>Sign in</h2><p>Use your vendor or reviewer account.</p>
        {error&&<Notice tone="error">{error}</Notice>}
        <label>Email address<input name="email" type="email" autoComplete="username" placeholder="you@example.test" required/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required/></label>
        <button className="button primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button>
      </form>
    </main>
  </div>
}

function Dashboard({user}:{user:User}) {
  const [cases,setCases] = useState<CaseSummary[]|null>(null)
  const [error,setError] = useState('')
  const [query,setQuery] = useState('')
  const [decision,setDecision] = useState('')
  const [owner,setOwner] = useState('')
  const [busy,setBusy] = useState(false)
  const reviewer = user.role==='reviewer'
  useEffect(()=>{
    let current = true
    api<CaseSummary[]>('/cases').then(rows=>{if(current)setCases(rows)}).catch(err=>{if(current)setError(errorText(err))})
    return ()=>{current=false}
  },[])
  async function create() {
    setBusy(true)
    setError('')
    try {
      const created = await api<{id:string}>('/cases','POST',{})
      location.hash = `${caseUrl(created.id)}/edit`
    } catch (err) {setError(errorText(err))}
    finally {setBusy(false)}
  }
  const active = cases?.filter(c=>(!query||`${c.id} ${c.name}`.toLowerCase().includes(query.trim().toLowerCase()))&&
    (!decision||(c.decision??'draft')===decision)&&(!owner||c.issues.some(issue=>issue.owner===owner)))
  const metrics = [
    {label:'Total cases',value:cases?.length,symbol:'▤',color:'all'},
    {label:'Pending',value:cases?.filter(c=>c.decision==='pending').length,symbol:'◷',color:'pending'},
    {label:'Approved',value:cases?.filter(c=>c.decision==='approved').length,symbol:'✓',color:'approved'},
    {label:'Rejected',value:cases?.filter(c=>c.decision==='rejected').length,symbol:'×',color:'rejected'}
  ]
  return <>
    <header className="page-heading"><div><h1>{reviewer?'Review queue':'My submissions'}</h1>
      <p>{reviewer?'Review vendor cases, verify evidence, and track decisions.':'Track your cases, review requests, and submit corrections.'}</p></div>
      {!reviewer&&<button className="button primary" onClick={create} disabled={busy}><span aria-hidden="true">＋</span> {busy?'Creating…':'New submission'}</button>}
    </header>
    {error&&<Notice tone="error">{error}</Notice>}
    <div className="metrics">{metrics.map(metric=><div className="metric" key={metric.label}>
      <span className={`metric-icon ${metric.color}`} aria-hidden="true">{metric.symbol}</span><span>{metric.label}</span><strong>{metric.value??'–'}</strong>
    </div>)}</div>
    <section className="panel queue">
      <div className="panel-heading"><div><h2>{reviewer?'All vendor cases':'Your cases'}</h2><p>{active?.length??0} {active?.length===1?'case':'cases'}</p></div></div>
      <div className="filters">
        <label className="search"><span aria-hidden="true">⌕</span><input aria-label="Search cases" placeholder="Search by company or case ID" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <select aria-label="Filter by decision" value={decision} onChange={e=>setDecision(e.target.value)}>
          <option value="">All decisions</option><option>pending</option><option>approved</option><option>rejected</option><option>draft</option>
        </select>
        {reviewer&&<select aria-label="Filter by pending owner" value={owner} onChange={e=>setOwner(e.target.value)}>
          <option value="">All action owners</option><option value="vendor">Vendor</option><option value="reviewer">Reviewer</option><option value="system">System</option>
        </select>}
      </div>
      {!cases&&!error?<Notice>Loading cases…</Notice>:!active?.length?
        <Empty title={cases?.length?'No matching cases':'No cases yet'}>{cases?.length?'Change the search or filters to see more cases.':reviewer?'Submitted cases will appear here.':'Create a submission to start onboarding.'}</Empty>:
        <div className="table-wrap"><table><thead><tr><th scope="col">Company</th><th scope="col">Version</th><th scope="col">Decision</th><th scope="col">Action owner</th><th scope="col">Last updated</th></tr></thead>
          <tbody>{active.map(c=><tr key={c.id}>
            <td><a className="company-link" href={caseUrl(c.id)}>{c.name}</a><small>{c.id}</small></td>
            <td>{c.version?`v${c.version}`:'—'}</td><td><Badge decision={c.decision}/></td>
            <td><div className="owners">{[...new Set(c.issues.map(issue=>issue.owner))].map(o=><Ownership key={o} owner={o}/>)}{!c.issues.length&&'—'}</div></td>
            <td className="time">{date(c.updated_at)}</td>
          </tr>)}</tbody></table></div>}
    </section>
  </>
}

function App() {
  const [user,setUser] = useState<User|null|undefined>()
  const [hash,setHash] = useState(location.hash)
  const [error,setError] = useState('')
  useEffect(()=>{
    api<User>('/me').then(setUser).catch(err=>{
      setUser(null)
      if (!(err instanceof ApiError&&err.status===401)) setError(errorText(err))
    })
    const navigate = () => {setHash(location.hash);window.scrollTo(0,0)}
    window.addEventListener('hashchange',navigate)
    return ()=>window.removeEventListener('hashchange',navigate)
  },[])
  async function logout() {
    try {await api('/auth/logout','POST',{});location.hash='';setUser(null)}
    catch (err) {setError(errorText(err))}
  }
  if (user===undefined) return <main className="boot"><Brand/><p role="status">Loading workspace…</p></main>
  if (!user) return <Login onLogin={member=>{setUser(member);setError('')}}/>
  const route = hash.match(/^#\/cases\/([a-zA-Z0-9-]+)(\/edit)?$/)
  const nav = user.role==='reviewer'?'Review queue':'My submissions'
  return <div className="app">
    <aside className="sidebar">
      <a href="#" aria-label="VendorCheck home"><Brand/></a>
      <nav aria-label="Workspace"><a href="#" className="nav-active"><span aria-hidden="true">▤</span>{nav}</a></nav>
      <div className="sidebar-bottom"><span className="sidebar-dot"/> Local demo workspace</div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="topbar-path">Workspace <span>/</span> {nav}</div><div className="account">
        <span className="demo-label"><span/> Demo verification</span>
        <span className="avatar" title={user.email} aria-label={user.email}>{user.role==='reviewer'?'R':'V'}</span>
        <button className="button subtle" onClick={logout}>Sign out</button>
      </div></header>
      <main className="content">
        {error&&<Notice tone="error">{error}</Notice>}
        {route?<CasePage key={route[1]} id={route[1]} edit={!!route[2]} user={user}/>:<Dashboard user={user}/>}
      </main>
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
