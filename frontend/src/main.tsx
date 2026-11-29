import { useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { CaseSummary, User } from '../shared/model.js'
import { api, ApiError, errorText } from './api.js'
import { CasePage } from './case-page.js'
import { Badge, Brand, capitalize, caseUrl, date, Empty, Notice, Ownership } from './ui.js'
import { TestingGuide } from './testing-guide.js'
import './styles.css'

const showDemoGuide = import.meta.env.MODE !== 'private'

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
      <div className="login-footer">VerifyLane workspace</div>
    </aside>
    <main className="login-main">
      <form className="login-form" onSubmit={submit}>
        {showDemoGuide&&<a href="#/guide">Testing guide</a>}<h2>Sign in</h2><p>Use your vendor or reviewer account.</p>
        {error&&<Notice tone="error">{error}</Notice>}
        <label>Email address<input name="email" type="email" autoComplete="username" placeholder="you@example.test" required/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required/></label>
        <button className="button primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button>
      </form>
    </main>
  </div>
}

function Dashboard({user,category}:{user:User,category:string}) {
  const [cases,setCases] = useState<CaseSummary[]|null>(null)
  const [error,setError] = useState('')
  const [query,setQuery] = useState('')
  const [decision,setDecision] = useState(category==='all'?'':category)
  const [older,setOlder] = useState<{id:string,name:string,version:number}[]>([])
  const [owner,setOwner] = useState(user.role==='reviewer'&&!category?'reviewer':'')
  const [busy,setBusy] = useState(false)
  const reviewer = user.role==='reviewer'
  useEffect(()=>{
    let current = true
    api<CaseSummary[]>('/cases').then(rows=>{if(current)setCases(rows)}).catch(err=>{if(current)setError(errorText(err))})
    return ()=>{current=false}
  },[])
  useEffect(()=>{
    if (!reviewer || !category || category==='all') return
    let current = true
    api<typeof older>(`/review/history/${category}`).then(rows=>{if(current)setOlder(rows)}).catch(err=>{if(current)setError(errorText(err))})
    return ()=>{current=false}
  },[reviewer,category])
  const title = category==='all'?'All vendor cases':category?`${capitalize(category)} cases`:reviewer?'Review queue':'My submissions'
  const previousVersions = older.filter(row=>`${row.name} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()))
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
    {category&&<a className="back-link" href="#/workspace">Review queue</a>}
    <header className="page-heading"><div><h1>{title}</h1>
      <p>{reviewer?'Review vendor cases, verify evidence, and track decisions.':'Track your cases, review requests, and submit corrections.'}</p></div>
      {!reviewer&&<button className="button primary" onClick={create} disabled={busy}><span aria-hidden="true">＋</span> {busy?'Creating…':'New submission'}</button>}
    </header>
    {error&&<Notice tone="error">{error}</Notice>}
    <div className="metrics">{metrics.map(metric=>{
      const Card = reviewer?'a':'div'
      return <Card className="metric" key={metric.label} href={reviewer?`#/review/${metric.color}`:undefined} aria-current={category===metric.color?'page':undefined}>
      <span className={`metric-icon ${metric.color}`} aria-hidden="true">{metric.symbol}</span><span>{metric.label}</span><strong>{metric.value??'–'}</strong>
    </Card>})}</div>
    <section className="panel queue">
      <div className="panel-heading"><div><h2>{category?'Current cases':reviewer?'Review queue':'Your cases'}</h2><p>{active?.length??0} {active?.length===1?'case':'cases'}</p></div></div>
      <div className="filters">
        <label className="search"><span aria-hidden="true">⌕</span><input aria-label="Search cases" placeholder="Search by company or case ID" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        {!category&&<select aria-label="Filter by decision" value={decision} onChange={e=>setDecision(e.target.value)}>
          <option value="">All decisions</option><option>pending</option><option>approved</option><option>rejected</option><option>draft</option>
        </select>}
        {reviewer&&(!category||category==='pending'||category==='all')&&<select aria-label="Filter by pending owner" value={owner} onChange={e=>setOwner(e.target.value)}>
          <option value="">All action owners</option><option value="vendor">Vendor</option><option value="reviewer">Reviewer</option><option value="system">System</option>
        </select>}
      </div>
      {!cases&&!error?<Notice>Loading cases…</Notice>:!active?.length?
        <Empty title={cases?.length?'No matching cases':'No cases yet'}>{cases?.length?'Change the search or filters to see more cases.':reviewer?'Submitted cases will appear here.':'Create a submission to start onboarding.'}</Empty>:
        <div className="table-wrap"><table><thead><tr><th scope="col">Company</th><th scope="col">Version</th><th scope="col">Decision</th><th scope="col">Action owner</th><th scope="col">Last updated</th></tr></thead>
          <tbody>{active.map(c=><tr key={c.id}>
            <td><a className="company-link" href={category?`${caseUrl(c.id)}?from=${category}`:caseUrl(c.id)}>{c.name}</a><small>{c.id}</small></td>
            <td>{c.version?`v${c.version}`:'—'}</td><td><Badge decision={c.decision}/></td>
            <td><div className="owners">{[...new Set(c.issues.map(issue=>issue.owner))].map(o=><Ownership key={o} owner={o}/>)}{!c.issues.length&&'—'}</div></td>
            <td className="time">{date(c.updated_at)}</td>
          </tr>)}</tbody></table></div>}
    </section>
    {!!previousVersions.length&&<section className="panel section"><h2>Earlier submission versions</h2>
      <div className="history-rows">{previousVersions.map(v=><a className="version-row" key={`${v.id}-${v.version}`} href={`${caseUrl(v.id)}?from=${category}&version=${v.version}`}>
        <span><strong>{v.name}</strong><small>{v.id} ? Version {v.version}</small></span></a>)}</div></section>}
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
  if (showDemoGuide && (!hash || hash==='#' || hash==='#/guide')) return <TestingGuide/>
  if (user===undefined) return <main className="boot"><Brand/><p role="status">Loading workspace…</p></main>
  if (!user || hash==='#/login') return <Login onLogin={member=>{setUser(member);setError('');if(hash==='#/login')location.hash='/workspace'}}/>
  const [pathname,search] = hash.split('?')
  const params = new URLSearchParams(search)
  const category = user.role==='reviewer' ? pathname.match(/^#\/review\/(approved|rejected|pending|all)$/)?.[1]??'' : ''
  const from = user.role==='reviewer' && ['approved','rejected','pending','all'].includes(params.get('from')??'') ? params.get('from')! : ''
  const route = pathname.match(/^#\/cases\/([a-zA-Z0-9-]+)(\/edit)?$/)
  const nav = user.role==='reviewer'?'Review queue':'My submissions'
  return <div className="app">
    <aside className="sidebar">
      <a href="#/workspace" aria-label="VerifyLane home"><Brand/></a>
      <nav aria-label="Workspace"><a href="#/workspace" className="nav-active"><span aria-hidden="true">▤</span>{nav}</a></nav>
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
        {route?<CasePage key={hash} from={from} initialVersion={Number(params.get('version'))||null} id={route[1]} edit={!!route[2]} user={user}/>:<Dashboard key={category} user={user} category={category}/>}
      </main>
    </div>
  </div>
}

createRoot(document.getElementById('root')!).render(<App/>)
