import type { ReactNode } from 'react'
import type { CaseSummary, Decision, Owner } from '../shared/model.js'

export const date = (value:string) => new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value))
export const capitalize = (value:string) => value.charAt(0).toUpperCase()+value.slice(1)
export const caseUrl = (id:string) => `#/cases/${id}`
export const expected = (c:Pick<CaseSummary,'version'|'revision'>) => ({expected_version:c.version,expected_revision:c.revision})
export function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true">V</span><span>Vendor<span className="brand-light">Check</span></span></div>
}
export function Badge({decision}:{decision:Decision|null}) {
  return <span className={`badge ${decision??'draft'}`}><i/>{capitalize(decision??'draft')}</span>
}
export function Ownership({owner}:{owner:Owner}) {
  return <span className={`owner owner-${owner}`}>{capitalize(owner)}</span>
}
export function Notice({children,tone='neutral'}:{children:ReactNode,tone?:'neutral'|'error'|'success'}) {
  return <div className={`notice ${tone}`} role={tone==='error'?'alert':'status'}>{children}</div>
}
export function Empty({title,children}:{title:string,children:ReactNode}) {
  return <div className="empty"><div className="empty-icon" aria-hidden="true">▤</div><h3>{title}</h3><p>{children}</p></div>
}
