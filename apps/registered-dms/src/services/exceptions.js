// Exceptions page: Admin closes an exception with a note (31 Dec 2026). "Platform status unknown" closes by itself when the
// Transaction Platform answers (services/inbox.js), so it is never closed by hand: it would only be raised again.
import { useDb } from '@/stores/db'
import { resolveException, STATUS_UNKNOWN } from './inbox'
import { RuleError } from './lifecycle'

const db = () => useDb()
const EFFECT = {
  'Duplicate investor': 'The registration stays rejected. Prospect B2B keeps the client.',
  'Possible duplicate': 'The BA stays as they are.',
  'Needs Book Code': 'The BA stays in the Inactive BA Queue until Admin assigns them.',
  'Junked BA transacted': 'The BA stays in Junk unless Admin restores them.',
}
export const closesByItself = (e) => e?.type === STATUS_UNKNOWN
export const solveInfo = (e) => (e ? { effect: EFFECT[e.type] || 'Nothing else changes.' } : {})

export async function solveException(id, { note = '' } = {}) {
  if (db().me?.role !== 'Admin') throw new RuleError('Only Admin can do this.')
  const e = db().exceptions.find((x) => x.id === id && !x.resolved)
  if (!e) throw new RuleError('This exception is already solved. Refresh the list.')
  if (closesByItself(e)) throw new RuleError('This one closes by itself when the Transaction Platform answers.')
  if (!String(note).trim()) throw new RuleError('Write a short note: what was found or done.')
  resolveException(id, String(note).trim())
  return e
}
