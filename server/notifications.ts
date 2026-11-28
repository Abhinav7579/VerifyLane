import type { Decision, Issue } from '../shared/model.js'

export function notificationMessage(version:number, decision:Decision, issues:Issue[], next:string) {
  const requests = issues.filter(issue=>issue.owner==='vendor').map(issue=>issue.required_action)
  const prefix = `Version ${version}: ${decision[0].toUpperCase()}${decision.slice(1)}.`
  return [prefix,...requests,next].join(' ')
}
