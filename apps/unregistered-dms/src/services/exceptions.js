// Exceptions page: Admin closes an exception with a note (31 Dec 2026; before, an exception could never be closed, so the
// calls it blocked stayed blocked and a client it took out of the Pool never came back).
//   Two RMs on one BA           -> calls to the other client open again and their RM is told
//   Matches an existing client  -> Admin decides: back to the Pool (the number check runs again first) or kept out for good
import { useDb } from '@/stores/db'
import { normalize, resolveException, TWO_RMS, MATCHES_CLIENT } from './family'
import { RuleError, clientName, holdsFamilyNumber } from './lifecycle'
import { numberCheck } from './numberCheck'
import { notify } from './notify'

const db = () => useDb()
const STILL_MATCHES = 'This client still has a number or PAN of an existing client. Correct it in the Data tab first, or keep the client out of the Pool.'
const CHECK_DOWN = 'The number check is not available right now, so the client stays out of the Pool. Try again later.'

/** What closing this exception does, for the dialog: { effect, choices }. */
export function solveInfo(e) {
  if (!e) return {}
  const c = e.clientId && db().clientById(e.clientId)
  if (e.type === TWO_RMS && c?.callBlocked) return { effect: `Calls to ${clientName(c)} open again. If this is the same person as the BA, move the client to Junk instead.` }
  if (e.type === MATCHES_CLIENT && c?.stage === 'Pool' && c.poolHold) return { choices: [
    { value: 'return', label: 'Return the client to the Pool', hint: 'The number check runs again first. It must find no match.' },
    { value: 'keep', label: 'Keep the client out of the Pool', hint: 'The same person: nobody is given this client to call.' },
  ] }
  return { effect: 'Nothing else changes.' }
}

export async function solveException(id, { note = '', choice = '' } = {}) {
  const find = () => db().exceptions.find((x) => x.id === id && !x.resolved)
  if (db().me?.role !== 'Admin') throw new RuleError('Only Admin can do this.')
  let e = find(); if (!e) throw new RuleError('This exception is already solved. Refresh the list.')
  if (!String(note).trim()) throw new RuleError('Write a short note: what was found or done.')
  const c = e.clientId && db().clientById(e.clientId)
  if (e.type === MATCHES_CLIENT && c?.stage === 'Pool' && c.poolHold) {
    if (!['return', 'keep'].includes(choice)) throw new RuleError('Choose what happens to this client.')
    if (choice === 'return') {
      // the same two checks as every Pool batch (POOL-013): this website's own BAs, then Registered B2B and the platform
      if (holdsFamilyNumber(c)) throw new RuleError(STILL_MATCHES)
      const values = c.members.flatMap((m) => [...(m.contacts || []).map((x) => x.mobile), m.pan || m.extra?.pan]).filter(Boolean)
      const res = await numberCheck(values, 'Exception: back to the Pool')
      if (!res.ok || res.off) throw new RuleError(CHECK_DOWN)
      if (values.some((v) => res.yes.has(normalize(v)))) throw new RuleError(STILL_MATCHES)
      e = find(); if (!e) throw new RuleError('This exception is already solved. Refresh the list.')
      c.poolHold = null
      if (!c.poolState) c.poolState = 'Active'
      db().addActivity(c.id, 'stage', 'Returned to the Pool: no longer matches an existing client')
    } else db().addActivity(c.id, 'stage', 'Kept out of the Pool: matches an existing client')
  }
  const wasBlocked = e.type === TWO_RMS && c?.callBlocked
  resolveException(id, String(note).trim())
  if (wasBlocked && !c.callBlocked) {
    db().addActivity(c.id, 'stage', 'Calls opened again by Admin')
    if (c.assignedTo) notify(c.assignedTo, 'EXC-CALLS', `Calls to ${clientName(c)} are open again.`, { path: `/record/${c.id}` })
  }
  return e
}
