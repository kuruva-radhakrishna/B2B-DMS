// F3 Number check (split prompt §4, §6.7). Prospect DMS asks; Investor DMS and the Transaction Platform answer
// Yes/No per mobile or PAN, nothing else. Used by Data Import, manual Prospect creation and Pool batches.
import { useDb } from '@/stores/db'
import { now } from '@/utils/format'
import { RuleError, holdPoolRecord } from './lifecycle'
import { bridge, flowOn } from './bridge'
import { normalize, isDnd } from './family'

const db = () => useDb()
export const FAMILY_BLOCK_MSG = 'This number belongs to an existing client. Contact your senior.'
// DECISION-22 (default, confirm): when the check can't be answered (bridge, Investor DMS or platform down), fail closed.
export const CHECK_DOWN_MSG = 'The number check is not available right now. Nothing was created or imported. Try again later.'

/** Ask F3. Returns { ok, yes:Set<normalized>, off } - off = Admin switched F3 off (only the internal check applies). */
export async function numberCheck(values, context) {
  const items = [...new Set(values.map(normalize).filter(Boolean))]
  const log = { id: db().nextId('F3'), at: now(), context, count: items.length, yes: 0, result: '', by: db().sessionUserId }
  if (!db().numberChecks) db().numberChecks = []
  db().numberChecks.unshift(log)
  if (db().numberChecks.length > 500) db().numberChecks.length = 500
  if (!items.length) { log.result = 'nothing to check'; return { ok: true, yes: new Set() } }
  if (!flowOn('F3')) { log.result = 'F3 switched off – internal check only'; return { ok: true, off: true, yes: new Set() } }
  const r = await bridge('POST', '/number-check', { items })
  if (!r.ok) { log.result = r.data?.flowOff ? 'F3 switched off – internal check only' : 'not answered'; return r.data?.flowOff ? { ok: true, off: true, yes: new Set() } : { ok: false, yes: new Set() } }
  const yes = new Set(r.data.answers.filter((a) => a.exists === 'Yes').map((a) => normalize(a.item)))
  log.yes = yes.size; log.result = `answered (${yes.size} Yes)`
  return { ok: true, yes }
}

export const DUPLICATE_MSG = 'This mobile, PAN, email or ARN is already on a record here (Pool, Prospects, Leads or Junk). Contact your senior.'
const lower = (v) => String(v || '').trim().toLowerCase()
/** Every number, PAN, email and ARN of these people, in one comparable form. */
const keysOf = (members) => members.flatMap((m) => [
  ...(m.contacts || []).map((x) => normalize(x.mobile)), normalize(m.pan || m.extra?.pan),
  ...(m.emails || []).map((x) => (x.email ? `e:${lower(x.email)}` : '')), m.arn || m.extra?.arn ? `a:${lower(m.arn || m.extra?.arn)}` : '',
]).filter(Boolean)

/** This website's own records (and Prospects still waiting for approval) must not already hold any of them. */
export function assertNoDuplicate(members, exceptClientId = null, { pending = true } = {}) {
  const mine = new Set(keysOf(members)); if (!mine.size) return
  const hit = (list) => keysOf(list || []).some((k) => mine.has(k))
  if (db().clients.some((c) => c.id !== exceptClientId && hit(c.members))) throw new RuleError(DUPLICATE_MSG)
  if (pending && db().approvals.some((a) => a.status === 'Pending' && a.category === 'New Prospect' && hit(a.payload?.client?.members))) throw new RuleError(DUPLICATE_MSG)
}

const screened = new Map() // number / PAN -> when assertCreatable last cleared it
const f3Values = (members) => members.flatMap((m) => [...(m.contacts || []).map((x) => x.mobile), m.pan || m.extra?.pan]).filter(Boolean)
export const recentlyScreened = (members) => f3Values(members).every((v) => now() - (screened.get(normalize(v)) || 0) < 10 * 60000)

/** Manual Prospect creation (split prompt §6.7.3): blocked when any number or PAN is a family's or exists elsewhere. */
export async function assertCreatable(members, exceptClientId = null) {
  const values = f3Values(members)
  if (values.some((v) => isDnd(v, exceptClientId))) throw new RuleError(FAMILY_BLOCK_MSG)
  assertNoDuplicate(members, exceptClientId)
  const res = await numberCheck(values, exceptClientId ? 'group member added' : 'manual Prospect creation')
  if (!res.ok) throw new RuleError(CHECK_DOWN_MSG)
  if (values.some((v) => res.yes.has(normalize(v)))) throw new RuleError(FAMILY_BLOCK_MSG)
  for (const v of values) screened.set(normalize(v), now())
}

/** The same numbers and PANs on both? */
export const sameValues = (a, b) => JSON.stringify(f3Values(a).map(normalize).sort()) === JSON.stringify(f3Values(b).map(normalize).sort())
/** An approver corrected a new Prospect's number or PAN: the same checks as when it was sent, without its own request. */
export async function assertApprovable(members) {
  const values = f3Values(members)
  if (values.some((v) => isDnd(v))) throw new RuleError(FAMILY_BLOCK_MSG)
  assertNoDuplicate(members, null, { pending: false })
  const res = await numberCheck(values, 'new Prospect corrected by the approver')
  if (!res.ok) throw new RuleError('The number check is not available right now. Nothing was approved. Try again later.')
  if (values.some((v) => res.yes.has(normalize(v)))) throw new RuleError(FAMILY_BLOCK_MSG)
  for (const v of values) screened.set(normalize(v), now())
}

/** OS-22 (B2B_X07): shown when a Pool batch can't be checked. */
export const POOL_DOWN_MSG = 'The Pool is temporarily unavailable. Please work your Prospects and Leads.'
const valuesOf = (c) => c.members.flatMap((m) => [...(m.contacts || []).map((x) => x.mobile), m.pan || m.extra?.pan]).filter(Boolean)

/**
 * F3 screening of Pool records (POOL-013, BRG-005). Matches leave the Pool for the Admin exception list.
 * Returns { ok, clear: ids that may be handed out, held }. ok = false (check down or switched off) clears nothing.
 */
export async function screenRecords(ids, userId) {
  const closed = { ok: false, clear: [], held: 0 }
  // OQ-42: F3 switched off pauses new batches
  if (!flowOn('F3')) return closed
  const records = ids.map((id) => db().clientById(id)).filter(Boolean)
  const res = await numberCheck(records.flatMap(valuesOf), `Pool batch of ${db().userById(userId)?.name || userId}`)
  // BRG-005: fail closed - an unanswered check is never read as "No"
  if (!res.ok || res.off) return closed
  const clear = []; let held = 0
  for (const id of ids) {
    const c = db().clientById(id); if (!c || c.stage !== 'Pool' || c.poolHold) continue
    if (valuesOf(c).some((v) => res.yes.has(normalize(v)))) { holdPoolRecord(c, 'F3'); held++; continue }
    c.f3CheckedAt = now()
    clear.push(id)
  }
  return { ok: true, clear, held }
}

/**
 * Re-checks the batch an RM already holds; returns how many were taken out. While F3 can't answer they stay workable
 * (B2B_06 §11: only new batches pause).
 */
export async function screenBatch(userId) {
  // POOL-013: an earlier check never exempts a record - the person may have registered since
  const ids = db().clients.filter((c) => c.stage === 'Pool' && c.batchOf === userId).map((c) => c.id)
  if (!ids.length) return 0
  return (await screenRecords(ids, userId)).held
}

/** Data Import rows: returns the set of normalized values that must be skipped as "Existing client or family". */
export async function screenImport(values) {
  const internal = new Set(values.filter((v) => isDnd(v)).map(normalize))
  const res = await numberCheck(values, 'Data Import')
  if (!res.ok || res.off) // switched off = not checked: nothing goes in, as with new batches
    throw new RuleError(CHECK_DOWN_MSG)
  return new Set([...internal, ...res.yes])
}
