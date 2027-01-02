// Client lifecycle engine - PROSPECT DMS. Source: DMS_02 (POOL-*, PL-*), DMS_X05 STAGE_TRANSITIONS, DMS_06 §3 (Admin Pool),
// §6 (Junk), §7 (IS Mapping); split prompt §6. Investor clocks and Unassigned Investors live in Investor DMS.
// A Registered record (read-only marker) has no timers, never goes to the Pool and is not junked
// (split prompt §6.4, DECISION-16); its owner never changes. B2B: no family concept (P2a).
import { ref } from 'vue'
import { useDb } from '@/stores/db'
import { screenRecords, numberCheck, POOL_DOWN_MSG } from './numberCheck'
import { LIMITS, FAMILY_STAGES } from '@/data/masters'
import { DAY, now } from '@/utils/format'
import { notify } from './notify'
import { canOwnRecords, isLndRole } from './access'
import { isDnd, raiseException, resolveException, normalize, MATCHES_CLIENT, isInvestorMember, detailsHidden, workableMembers, isRegistrationPending } from './family'

export class RuleError extends Error {}
const db = () => useDb()

export const primary = (c) => c.members[0]
export const fullName = (m) => [m?.first_name, m?.middle_name, m?.last_name].filter(Boolean).join(' ')
export const clientName = (c) => (c ? fullName(primary(c)) : '')
export const primaryMobile = (c) => (detailsHidden(c, primary(c)) ? '' : primary(c)?.contacts?.[0]?.mobile || '')
export const cityState = (c) => { const a = primary(c)?.addresses?.[0]; return a ? [a.city, a.state].filter(Boolean).join(', ') : '-' }
export const productShort = (c, short) => (primary(c)?.product || []).map((k) => short[k]).filter(Boolean).join(', ')
const daysSince = (t) => (t ? Math.floor((now() - t) / DAY) : 0)

/** Prospect + Lead count for a specialist (PL-003). */
export function plCount(userId) { return db().clients.filter((c) => c.assignedTo === userId && ['Prospect', 'Lead'].includes(c.stage)).length }
export function assertRoom(userId, adding = 1) {
  if (plCount(userId) + adding > LIMITS.PL_LIMIT) {
    const u = db().userById(userId)
    // Exact wording not in sources (OPEN_QUESTIONS E7) - placeholder
    throw new RuleError(`${u?.name || 'This RM'} has reached the Prospect and Lead limit of ${LIMITS.PL_LIMIT}. Please free space first.`)
  }
}

/** Start of the 90-day clock: the last real call or the takeover, whichever is later. inactivityFrom / capFrom: the clocks
 *  moved on by the days a reverted registration was pending (OQ-16). */
export const clockStart = (c) => Math.max(c.lastCallAt || 0, c.takeoverDate || 0, c.inactivityFrom || 0)
export const capStart = (c) => Math.max(c.takeoverDate || 0, c.capFrom || 0)
/** Message windows end when the record changes owner (MSG-002). */
export function clearWindows(c) { c.msgWindowUntil = null; c.replyWindowUntil = null; c.replyWindowUntilWa = null; c.replyWindowUntilEmail = null }
const assertAdmin = () => { if (db().me?.role !== 'Admin') throw new RuleError('Only Admin can do this.') }

/** Rem. Days (PL-007; D02 §5.4) */
export function remDays(c) {
  if (['Prospect', 'Lead'].includes(c.stage)) {
    const inactivity = LIMITS.PL_INACTIVITY_DAYS - daysSince(clockStart(c))
    const cap = LIMITS.PL_CAP_DAYS - daysSince(capStart(c))
    return Math.max(0, Math.min(inactivity, cap))
  }
  return null // Registered: no 90 / 730-day timer (split prompt §6.4)
}

function stageChange(c, to, text) {
  const from = c.stage
  c.stage = to
  db().addActivity(c.id, 'stage', text || `Moved from ${from} to ${to}`)
}

// ---------------- Pool (D02 §3) ----------------
function visibleSourceNames() { return db().poolSources.filter((s) => s.visible).map((s) => s.name) }
function refreshInactivePool() {
  // the end of the 30 days is written on the record at the moment it ended, so the History shows each Inactive Pool period
  // with its real length (product owner, 28 Dec 2026)
  for (const c of db().clients) if (c.stage === 'Pool' && c.poolState === 'Inactive' && c.inactiveUntil && c.inactiveUntil < now()) {
    db().addActivity(c.id, 'stage', `${BACK_ACTIVE} ${LIMITS.INACTIVE_POOL_DAYS} days in the Inactive Pool are over`, { at: c.inactiveUntil, actor: null })
    c.poolState = 'Active'; c.inactiveUntil = null
  }
}
/** Why the last draw handed nothing out ('' = it worked); the Pool page shows it. */
export const poolNotice = ref('')
/** What the first draw gave (count, held), for the same messages as NEXT. */
export const firstDraw = ref(null)
const drawing = new Map() // userId -> the draw in progress
const screening = new Set() // record ids being checked, so two draws never pick the same one

/** Specialist's batch of 20 (POOL-002). Starts a draw when they hold none; records appear once F3 has cleared them. */
export function myBatch(userId) {
  refreshInactivePool()
  const batch = db().clients.filter((c) => c.stage === 'Pool' && c.batchOf === userId)
  if (!batch.length && !drawing.has(userId)) drawBatch(userId).then((r) => { if (r.count || r.held) firstDraw.value = r }).catch(() => {})
  return batch
}
/** Resolves to { count, held }, { full } or { paused }. replace = NEXT. */
export function drawBatch(userId, { replace = false } = {}) {
  if (plCount(userId) >= LIMITS.PL_LIMIT) return Promise.resolve({ count: 0, full: true }) // POOL-015
  if (!drawing.has(userId)) drawing.set(userId, screenedDraw(userId, replace).finally(() => drawing.delete(userId)))
  return drawing.get(userId)
}
async function screenedDraw(userId, replace) {
  await null // myBatch runs inside a computed: nothing is written until that has finished
  const current = () => db().clients.filter((c) => c.stage === 'Pool' && c.batchOf === userId)
  const sources = visibleSourceNames()
  const free = db().clients.filter((c) => c.stage === 'Pool' && c.poolState === 'Active' && (!c.batchOf || (replace && c.batchOf === userId)) && !c.poolHold && !screening.has(c.id) && sources.includes(c.source) && !holdsFamilyNumber(c)).map((c) => c.id)
  // random pick (POOL-002 fairness)
  for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]] }
  const clear = []; const mine = []; let held = 0
  try {
    // POOL-013, BRG-005: every draw is checked before anything is handed out; a match is replaced by another record
    for (let i = 0; clear.length < LIMITS.POOL_BATCH && i < free.length;) {
      const ids = free.slice(i, i + LIMITS.POOL_BATCH - clear.length); i += ids.length
      for (const id of ids) { screening.add(id); mine.push(id) }
      const r = await screenRecords(ids, userId).catch(() => ({ ok: false }))
      // BRG-005, OQ-42: fail closed - no new batch, and what the RM already holds stays
      if (!r.ok) { poolNotice.value = POOL_DOWN_MSG; return { count: 0, paused: true } }
      clear.push(...r.clear); held += r.held
    }
    if (replace) current().forEach((c) => { c.batchOf = null })
    let count = 0
    for (const id of clear) {
      const c = db().clientById(id)
      if (c && c.stage === 'Pool' && c.poolState === 'Active' && !c.batchOf && !c.poolHold) { c.batchOf = userId; count++ }
    }
    poolNotice.value = ''
    return { count, held }
  } finally { for (const id of mine) screening.delete(id) }
}
/** NEXT releases the current batch and hands a new one (POOL-003). */
export function nextBatch(userId) {
  return drawBatch(userId, { replace: true })
}
/** True when any number or PAN on the record belongs to a record being registered (do not distribute). */
export function holdsFamilyNumber(c) {
  return c.members.some((m) => (m.contacts || []).some((x) => isDnd(x.mobile, c.id)) || (m.pan && isDnd(m.pan, c.id)))
}
/** Pull a Pool record out of distribution into the Admin exception list "Matches an existing client" (§6.7.4). */
export function holdPoolRecord(c, why = 'family') {
  if (c.poolHold) return
  c.poolHold = why; c.batchOf = null
  raiseException(MATCHES_CLIENT, `${clientName(c)} (${c.id}) holds a number or PAN of an existing client. Taken out of the Pool.`, { clientId: c.id })
  db().addActivity(c.id, 'stage', 'Taken out of the Pool: matches an existing client')
}
/** Cancels the person's meet participation and frees the place; nothing is sent to them. The meeting service is told by
 *  cancelReleasedRegistrations (meetings.js). Meets that have ended keep their history. */
export function leaveMeets(c, reason = 'Record returned to Pool') {
  for (const inv of db().meetInvites || []) {
    if (inv.clientId !== c.id || inv.state === 'cancelled') continue
    const meet = (db().meetCache || []).find((m) => m.meetId === inv.meetId)
    if (meet && (meet.status === 'ended' || meet.start + meet.duration * 60000 <= Date.now())) continue
    Object.assign(inv, { servicePending: inv.linkType === 'personal' && !!inv.registrationId, state: 'cancelled', cancelledAt: Date.now(), cancelReason: reason, relinkNeeded: false, tellStatus: null })
  }
}
/** Future events (a Bulk Meet event counts until its meet ends, an all-day event until its day ends) are closed; what has
 *  been held stays as it was. The other people on a meeting are told, and its Google Meet is removed by
 *  cancelClosedMeetings (meetings.js). 2 Jan 2027: before, Junk also cancelled meetings already held. */
export function closeFutureEvents(c, closedReason = 'Closed – record returned to Pool', why = 'the client went back to the Pool') {
  const endsAt = (e) => (e.bulkMeetId ? e.end || e.start : e.allDay ? new Date(e.end || e.start).setHours(23, 59, 59, 999) : e.start)
  for (const e of db().events) {
    if (e.clientId !== c.id || e.cancelled || endsAt(e) <= now()) continue
    Object.assign(e, { cancelled: true, closedReason, closedAt: now() })
    if (e.bulkMeetId || !(e.meeting?.providerId || e.type === 'In-Person Meeting')) continue
    if (e.meeting?.providerId) e.meeting = { ...e.meeting, servicePending: true }
    notify((e.attendees || []).filter((id) => id !== db().sessionUserId), 'MEET-CANCELLED', `The meeting with ${clientName(c)} on ${new Date(e.start).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} was cancelled: ${why}.`, null, null, { tab: 'Events' })
  }
}
/** Requests still waiting on a record that leaves its RM are cancelled, with the new numbers and emails they were for. */
function cancelRequests(c, why) {
  const open = db().approvals.filter((a) => a.clientId === c.id && a.status === 'Pending')
  for (const a of open) {
    a.status = 'Cancelled'
    notify(a.requestedBy, 'APR-CANCEL', `Your pending change request on ${clientName(c)} was cancelled because ${why}.`)
  }
  for (const m of c.members) for (const k of ['contacts', 'emails']) if (m[k]?.some((x) => x.pendingAdd)) m[k] = m[k].filter((x) => !x.pendingAdd)
}
// What each Pool call does to the record is written on it (product owner, 28 Dec 2026): before, a not-connected Pool call
// moved the record to the Inactive Pool silently, and a connected one said "Released to Pool" although it never left it.
const BACK_ACTIVE = 'Back in the Active Pool:'
export const inactiveText = (why) => `${why}: moved to the Inactive Pool for ${LIMITS.INACTIVE_POOL_DAYS} days`
function toInactivePool(c) {
  c.stage = 'Pool'; c.poolState = 'Inactive'; c.inactiveUntil = now() + LIMITS.INACTIVE_POOL_DAYS * DAY; c.batchOf = null
}

export const ADMIN_NO_BOOK = 'An Admin has no clients of their own. Tick the client in the Pool list, choose Convert, and pick the RM.'
export const HELD_MSG = 'This record matches an existing client and cannot be given out.'
/** A Pool record may become this person's Prospect or Lead: never an Admin's or L&D's, and never one held out of the Pool. */
export function assertMayTakeFromPool(c, ownerId) {
  if (!canOwnRecords(db().userById(ownerId))) throw new RuleError(ADMIN_NO_BOOK)
  if (c.poolHold) throw new RuleError(HELD_MSG)
  assertRoom(ownerId)
}
/** Pool -> Prospect / Lead (T-02, T-03; D02 §3.6.4). */
export function convertFromPool(c, to, ownerId) {
  assertMayTakeFromPool(c, ownerId)
  c.everConverted = true // A4 applies only to records never converted (D06 §6.2.2)
  c.assignedTo = ownerId; c.takeoverDate = now(); c.batchOf = null; c.poolState = null; delete c.convertDueBy
  // no lastCallAt without a call: an older one can't expire the record, the clock runs from the takeover (clockStart)
  stageChange(c, to, `moved it from Pool to ${to}`)
}

/** Release to Pool from any stage (T-05, T-11; PL-009, PL-012). Returns 'Junk' if A5 fires. */
export function releaseToPool(c, reason = 'Release to Pool') {
  const was = c.stage
  if (FAMILY_STAGES.includes(was) || isRegistrationPending(c)) throw new RuleError('A Registered BA never goes to the Pool.') // split prompt §6.4; B2B: no family concept (P2a)
  if (was === 'Pool') {
    delete c.convertDueBy
    // The record stays in the Pool, so the system Junk rules apply "in place of the Inactive Pool" (D06 §6.2.3)
    const rule = poolJunkRule(c)
    if (rule) { moveToJunk(c, 'System', 'Pool', '', rule); return 'Junk' }
    toInactivePool(c); db().addActivity(c.id, 'stage', inactiveText(`Kept in the Pool after the call${c.callStatus ? ` (${c.callStatus})` : ''}`)); return 'Inactive'
  }
  const recentCall = c.lastCallAt && now() - c.lastCallAt < LIMITS.RECENT_CALL_DAYS * DAY
  const prevOwner = c.assignedTo
  c.everConverted = true // it was a Prospect / Lead / Investor
  c.assignedTo = null; c.takeoverDate = null; clearWindows(c)
  c.callStatus = null // the previous owner's outcome does not follow the record
  if (reason === 'Release to Pool' || reason === 'Admin release') c.counters.releases++ // JUNK-005: an Admin bulk release counts toward A5 too (product owner, 26 Dec 2026)
  stageChange(c, 'Pool', `${reason} from ${was}`) // seen by Admin only (fresh view below)
  // OQ-53 (decided 24 Dec 2026): meet participation cancelled, place freed, no message
  leaveMeets(c)
  // OQ-15: future events are closed
  closeFutureEvents(c)
  cancelRequests(c, 'the client went back to the Pool')
  // POOL-016 fresh view: the next specialist starts from a clean history. Everything up to and including the
  // release is hidden from non-Admin users; they see one neutral "Returned to the Pool" entry.
  c.freshViewAfter = now() + 1
  db().activities.push({ id: db().nextId('A'), clientId: c.id, at: c.freshViewAfter, actor: null, type: 'stage', text: 'Returned to the Pool' })
  if (c.counters.releases >= LIMITS.JUNK_RELEASES) { moveToJunk(c, 'System', 'Pool', '', 'A5'); return 'Junk' } // D06 §6.2.2 A5: returns to the Pool, then the Pool rule junks it
  if (recentCall) toInactivePool(c); else { c.poolState = 'Active'; c.inactiveUntil = null }
  c.prevOwner = prevOwner
  return c.poolState
}

const PENDING_MSG = 'A registration is waiting for this client. Nothing can be changed until it is done.'
/** L&D never change record data or stage (ROLE-004, X04). */
function assertNotLnd() { if (isLndRole(db().me?.role)) throw new RuleError('L&D users see records read-only.') }
export function moveToLead(c) { // T-09 (clocks unchanged, PL-008)
  assertNotLnd()
  if (c.stage !== 'Prospect') throw new RuleError('Only a Prospect can be moved to Lead.')
  if (isRegistrationPending(c)) throw new RuleError(PENDING_MSG)
  stageChange(c, 'Lead', 'moved it from Prospect to Lead')
}
/** Admin, several at once: all of them or none (2 Jan 2027). */
export function moveManyToLead(ids) {
  assertAdmin()
  const list = ids.map((id) => db().clientById(id)).filter(Boolean)
  if (list.some((c) => c.stage !== 'Prospect')) throw new RuleError('Only Prospects can be moved to Lead. Refresh the list.')
  if (list.some(isRegistrationPending)) throw new RuleError(PENDING_MSG)
  for (const c of list) moveToLead(c)
  return list.length
}
/** Lead -> Prospect only. A registered BA never comes back as a Prospect (BRG-004, product owner, 26 Dec 2026). */
export function moveToProspect(c) {
  assertNotLnd()
  if (c.stage !== 'Lead') throw new RuleError(c.stage === 'Registered' ? 'A registered BA cannot be moved back to Prospect.' : 'Only a Lead can be moved to Prospect.')
  if (isRegistrationPending(c)) throw new RuleError(PENDING_MSG)
  stageChange(c, 'Prospect', 'moved it from Lead to Prospect')
}

// Prospect/Lead -> Investor: replaced by the conversion wizard and the F1 handover (services/handover.js).

// ---------------- PAN verification (simulated Transaction Platform; D02 §5.2, INV-001) ----------------
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
/** 'empty' | 'invalid' | 'nomatch' | 'ok'. Demo rule: any valid PAN verifies (a BA Code only in Register as BA); a PAN starting with "X" has no match. */
export function checkPan(value) {
  const v = String(value || '').trim().toUpperCase()
  if (!v) return 'empty'
  if (!PAN_RE.test(v)) return 'invalid'
  return v.startsWith('X') ? 'nomatch' : 'ok'
}
/** Verify one person's PAN from the Data tab, at any stage (product-owner decision 06 Nov 2026).
 */
export function verifyMemberPan(c, memberKey, value) {
  assertNotLnd() // ROLE-004
  const m = c.members.find((x) => x.key === memberKey)
  const state = checkPan(value)
  if (state === 'empty') throw new RuleError('Enter the PAN first, then click Verify.')
  if (state === 'invalid') throw new RuleError('PAN format must be AAAAA9999A.')
  if (state === 'nomatch') { m.panVerified = false; db().addActivity(c.id, 'data', `PAN verification for ${fullName(m)}: no match found`); return 'nomatch' }
  const v = String(value).trim().toUpperCase()
  m.pan = v; m.extra = { ...(m.extra || {}), pan: v }; m.panVerified = true; m.panVerifiedAt = now()
  db().addActivity(c.id, 'data', `PAN format checked for ${fullName(m)}. Platform registration is checked in Register as BA.`)
  return 'ok'
}

// ---------------- Admin bulk (D06 §3, X04 BULK_ACTIONS) ----------------
/** All-or-nothing 1500 check (D02 §3.11). */
/** Records may be owned by RM ranks only: never L&D or Admin (ROLE-004, X04). */
function assertOwner(userId) {
  if (!canOwnRecords(db().userById(userId))) throw new RuleError('Records can only be given to an RM, TL, VP or President.')
}
/** Admin's Convert on the Pool and Junk lists: the same check for existing clients as every RM's batch runs first
 *  (POOL-013). No answer = nothing is given out. */
export async function adminConvertChecked(ids, to, advisorId) {
  assertAdmin()
  const list = ids.map((id) => db().clientById(id)).filter(Boolean)
  const valuesOf = (c) => c.members.flatMap((m) => [...(m.contacts || []).map((x) => x.mobile), m.pan || m.extra?.pan]).filter(Boolean)
  const res = await numberCheck(list.flatMap(valuesOf), 'Admin convert')
  if (!res.ok || res.off) throw new RuleError('The number check is not available right now. Nothing was given out. Try again later.')
  const hits = list.filter((c) => valuesOf(c).some((v) => res.yes.has(normalize(v))))
  if (hits.length) {
    for (const c of hits) if (c.stage === 'Pool') holdPoolRecord(c, 'F3')
    throw new RuleError('A selected record matches an existing client and cannot be given out.')
  }
  return adminConvert(ids, to, advisorId)
}
export function adminConvert(ids, to, advisorId) {
  assertAdmin()
  assertOwner(advisorId) // ROLE-004
  if (!['Prospect', 'Lead'].includes(to)) throw new RuleError('Convert to Prospect or Lead.')
  const list = ids.map((id) => db().clientById(id))
  if (list.some((c) => !['Pool', 'Junk'].includes(c.stage))) throw new RuleError('Only Pool or Junk records can be converted here. Refresh the list.')
  if (list.some((c) => c.stage === 'Pool' && c.poolHold)) throw new RuleError('A selected record matches an existing client and cannot be given out.') // §6.7.4
  assertRoom(advisorId, list.length)
  // leaving Junk goes through the same checks as Restore (JUNK-008)
  const junked = list.filter((c) => c.stage === 'Junk')
  if (junked.length) restoreFromJunk(junked.map((c) => c.id))
  for (const c of list) {
    if (c.batchOf && c.batchOf !== advisorId) c.takenByAdminFrom = c.batchOf // D02 §3.12
    // Junk counters are for the life of the record; only Restore resets them (D06 §6.2.3)
    c.assignedTo = advisorId; c.takeoverDate = now(); c.batchOf = null; c.poolState = null; c.everConverted = true // clocks start fresh from the takeover (D02 §3.6.4)
    c.inactiveUntil = null; delete c.convertDueBy; clearWindows(c)
    stageChange(c, to, `Admin converted to ${to} for ${db().userById(advisorId)?.name}`)
  }
  notify(advisorId, 'POOL-CONV', `Admin has assigned you ${list.length} new ${to === 'Lead' ? 'Leads' : 'Prospects'}. Click to view.`, { path: to === 'Lead' ? '/leads' : '/prospects' }, ids)
}
// ---------------- Junk (D06 §6) ----------------
const RULE_TEXT = {
  A1: '20 Pool calls did not connect', A2: '20 connected Pool calls were Not Interested', A3: 'every number on the record is dead',
  A4: '30 Pool calls without a conversion', A5: 'released to Pool five times',
}
/** Every mobile on the record (all persons). */
export const allNumbers = (c) => workableMembers(c).flatMap((m) => (m.contacts || []).filter((x) => x.mobile && !x.pendingAdd).map((x) => x.mobile))
/** A number reported as Invalid Number (phone system) or Wrong Number (specialist) counts toward A3 (D06 §6.2.2). */
export function reportNumber(c, mobile) {
  c.numberReports = c.numberReports || {}
  c.numberReports[mobile] = (c.numberReports[mobile] || 0) + 1
}
function junkLogEntry(c, action, from, comment = '', by = null) {
  const me = db().me
  db().junkLog.push({ at: now(), action, by: by || (me ? `${me.name} (${me.mhf_id})` : 'Admin'), clientId: c.id, name: clientName(c), from, comment, record: JSON.stringify(c) })
}
/** CSV text of the Junk log (D01 §375: every move to Junk and every restore). */
export function junkLogCsv() {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Date Time', 'Action', 'By', 'Record ID', 'Name', 'Moved From', 'Comment', 'Full Record (JSON)']
  const rows = db().junkLog.map((e) => [new Date(e.at).toISOString(), e.action, e.by, e.clientId, e.name, e.from, e.comment, e.record])
  return [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')
}
/** System Junk rules A1-A4 for a Pool record that would stay in the Pool; any one is enough (D06 §6.2.2-6.2.3).
 *  Returns the rule id or null. A5 is checked on release (releaseToPool). */
export function poolJunkRule(c) {
  const k = c.counters || {}
  if ((k.notConnected || 0) >= LIMITS.JUNK_NOT_CONNECTED) return 'A1'
  if ((k.notInterested || 0) >= LIMITS.JUNK_NOT_INTERESTED) return 'A2'
  const nums = allNumbers(c); const rep = c.numberReports || {}
  if (nums.length && nums.every((n) => (rep[n] || 0) >= LIMITS.DEAD_NUMBER_REPORTS)) return 'A3'
  if ((k.poolCalls || 0) >= LIMITS.JUNK_POOL_CALLS && !c.everConverted) return 'A4'
  return null
}
/** Move one record to Junk (Admin or System). D06 §6.3: leaves any batch, stops counting toward 1500, events leave the
 *  Calendar, pending approvals are cancelled and the requester is told [CONFIRM in D06], Activity records who did it. */
export function moveToJunk(c, by = 'Admin', from = null, comment = '', rule = null) {
  const wasOwner = c.assignedTo
  if (FAMILY_STAGES.includes(c.stage) || isRegistrationPending(c)) throw new RuleError('A Registered BA cannot be moved to Junk.') // B2B: no family concept (P2a)
  // GEN-010 / D02 §3.11: the full record is written to the CSV log first, with the time and who moved it: Admin, or the
  // system with the rule that fired (both are logged, product owner, 26 Dec 2026)
  junkLogEntry(c, 'Moved to Junk', from || c.stage, comment || (rule ? `Junk rule ${rule}` : ''), by === 'Admin' ? null : `System${rule ? ` (rule ${rule})` : ''}`)
  c.movedFrom = from || c.stage; c.movedOn = now(); c.movedBy = by; c.junkComment = comment; c.junkRule = rule
  clearWindows(c); delete c.convertDueBy
  c.batchOf = null; c.assignedTo = null; c.poolState = null; c.inactiveUntil = null; c.callLockBy = null
  // OQ-53: a junked person leaves every meet too (before the events go, no message)
  leaveMeets(c, 'Record moved to Junk')
  closeFutureEvents(c, 'Closed – record moved to Junk', 'the client was moved to Junk')
  cancelRequests(c, 'the record was moved to Junk')
  if (wasOwner) c.prevOwner = wasOwner // the seniors' "Lost" figure counts it for the RM who had it
  stageChange(c, 'Junk', by === 'System' ? `Moved to Junk by the system (${rule}: ${RULE_TEXT[rule] || ''})` : `Moved to Junk by Admin${comment ? ` – “${comment}”` : ''}`)
  return wasOwner
}
/** Admin bulk Junk from Pool, Prospects, Leads, Unassigned (DMS_06 §6.2.1). Investors held by a specialist can't be junked (D02 §5.10). */
export function adminJunk(ids, comment = '') {
  assertAdmin()
  if (ids.some((id) => db().clientById(id).stage === 'Junk')) throw new RuleError('A selected record is already in Junk. Refresh the list.')
  const owners = {}
  for (const id of ids) {
    const c = db().clientById(id)
    // B2B: no family concept (P2a): a Registered BA (or one waiting for Investor DMS) cannot be junked
    if (FAMILY_STAGES.includes(c.stage) || isRegistrationPending(c)) throw new RuleError(`${clientName(c)}: a Registered BA cannot be moved to Junk.`)
  }
  for (const id of ids) { const c = db().clientById(id); const o = moveToJunk(c, 'Admin', null, comment); if (o) owners[o] = (owners[o] || 0) + 1 }
  for (const [u, n] of Object.entries(owners)) notify(u, 'JUNK', `Admin moved ${n} of your records to Junk.`) // D06 §6.3
}
/** Restore to Pool (D06 §6.5). Blocked if a number or PAN now matches an owned record. Bulk is all-or-nothing,
 *  like the other Admin bulk actions (how a partial block behaves is not specified: OPEN_QUESTIONS F7). */
export function restoreBlockers(ids) {
  const owned = db().clients.filter((o) => (o.assignedTo || FAMILY_STAGES.includes(o.stage)) && !ids.includes(o.id))
  // (a Registered marker keeps no numbers or PANs, so it adds nothing here; Pool import checks go through F3)
  const ownedNums = new Set(owned.flatMap(allNumbers))
  const ownedPans = new Set(owned.flatMap((o) => o.members.map((m) => m.pan).filter(Boolean)))
  const arnOf = (m) => String(m.arn || m.extra?.arn || '').trim().toUpperCase()
  const ownedArns = new Set(owned.flatMap((o) => o.members.map(arnOf).filter(Boolean)))
  return ids.map((id) => db().clientById(id)).filter((c) => allNumbers(c).some((n) => ownedNums.has(n)) || c.members.some((m) => (m.pan && ownedPans.has(m.pan)) || (arnOf(m) && ownedArns.has(arnOf(m)))))
}
export function restoreFromJunk(ids) {
  assertAdmin()
  if (ids.some((id) => db().clientById(id)?.stage !== 'Junk')) throw new RuleError('Only records in Junk can be restored. Refresh the list.')
  const blocked = restoreBlockers(ids)
  if (blocked.length) throw new RuleError(`Restore is blocked: ${blocked.map(clientName).join(', ')} now match${blocked.length === 1 ? 'es' : ''} a record owned by an RM (number, PAN or ARN). Nothing was restored.`)
  for (const id of ids) {
    const c = db().clientById(id)
    junkLogEntry(c, 'Restored', c.movedFrom || '-')
    c.junkRule = null; c.numberReports = {}; c.callStatus = null
    // a record held out of the Pool comes back free: the number check runs again before anyone is given it
    if (c.poolHold) {
      c.poolHold = null
      for (const e of (db().exceptions || []).filter((x) => !x.resolved && x.type === MATCHES_CLIENT && x.clientId === c.id)) resolveException(e.id, 'Restored from Junk. The number check runs again before the client is given out.')
    }
    const back = 'Pool'
    c.counters = { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 }
    c.poolState = 'Active'; c.inactiveUntil = null
    stageChange(c, back, 'Restored from Junk to Pool')
  }
}

/** Admin bulk "Assign to" on Prospect / Lead lists: record stays at the same stage (X04 BULK_ACTIONS).
 *  New takeover date, clocks restart, 1500 all-or-nothing (D02 §4.12). */
export function adminAssign(ids, userId) {
  assertAdmin()
  assertOwner(userId) // ROLE-004
  const list = ids.map((id) => db().clientById(id))
  if (list.some((c) => FAMILY_STAGES.includes(c.stage) || isRegistrationPending(c))) throw new RuleError('A Registered BA cannot be assigned.') // split prompt §6.4; B2B: no family concept (P2a)
  if (list.some((c) => !['Prospect', 'Lead'].includes(c.stage))) throw new RuleError('Only Prospects and Leads can be assigned. Refresh the list.')
  assertRoom(userId, list.filter((c) => c.assignedTo !== userId).length)
  for (const c of list) {
    if (c.assignedTo === userId) continue // already theirs: the clocks go on
    clearWindows(c)
    c.assignedTo = userId
    c.takeoverDate = now()
    db().addActivity(c.id, 'owner', `Admin assigned to ${db().userById(userId).name}`)
  }
}
/** Admin bulk Release to Pool (X04 BULK_ACTIONS: Prospect, Lead). */
export function adminRelease(ids) {
  assertAdmin()
  if (ids.some((id) => !['Prospect', 'Lead'].includes(db().clientById(id)?.stage))) throw new RuleError('Only Prospects and Leads can be released. Refresh the list.')
  const waiting = ids.map((id) => db().clientById(id)).find(isRegistrationPending) // all or nothing
  if (waiting) throw new RuleError(`${clientName(waiting)} is waiting to be registered and cannot be released. Nothing was released.`)
  for (const id of ids) {
    const c = db().clientById(id)
    releaseToPool(c, 'Admin release')
  }
}

// ---------------- IS Mapping transfer (D06 §7, MAP-*) ----------------
export function holdings(userId) {
  const cs = db().clients.filter((c) => c.assignedTo === userId && !isRegistrationPending(c)) // one waiting to be registered stays with its RM
  return {
    prospects: cs.filter((c) => c.stage === 'Prospect').length,
    leads: cs.filter((c) => c.stage === 'Lead').length,
    // Registered BAs never change owner; IS Mapping never moves them (split prompt §6.8)
  }
}
/** plan: { prospects:[{userId,count}], leads:[{userId,count}] } */
export function validateTransfer(fromId, plan) {
  const add = {}
  for (const k of ['prospects', 'leads']) for (const a of plan[k]) if (a.userId && a.count) add[a.userId] = (add[a.userId] || 0) + Number(a.count)
  for (const [u, n] of Object.entries(add)) if (plCount(u) + n > LIMITS.PL_LIMIT) throw new RuleError(`${db().userById(u).name} would exceed the ${LIMITS.PL_LIMIT} Prospect and Lead limit (MAP-009).`)
}
export function executeTransfer(fromId, plan) {
  assertAdmin()
  for (const k of ['prospects', 'leads']) for (const a of plan[k]) if (a.userId && a.count) assertOwner(a.userId) // ROLE-004
  validateTransfer(fromId, plan)
  const summary = {}
  const bump = (u, k, n = 1) => { summary[u] = summary[u] || { prospects: 0, leads: 0 }; summary[u][k] += n }
  for (const [k, stage] of [['prospects', 'Prospect'], ['leads', 'Lead']]) {
    const pool = db().clients.filter((c) => c.assignedTo === fromId && c.stage === stage && !isRegistrationPending(c)).sort(() => Math.random() - 0.5) // random (MAP-006)
    for (const a of plan[k]) {
      for (let i = 0; i < Number(a.count || 0) && pool.length; i++) {
        const c = pool.pop(); c.assignedTo = a.userId; c.takeoverDate = now(); clearWindows(c) // clocks restart from the takeover (PL-006)
        db().addActivity(c.id, 'owner', `Transferred via IS Mapping to ${db().userById(a.userId).name}`)
        bump(a.userId, k)
      }
    }
  }
  db().transfers.unshift({ id: db().nextId('TR'), at: now(), from: fromId, to: Object.entries(summary).map(([userId, s]) => ({ userId, ...s })), movedBy: db().sessionUserId })
  const src = db().userById(fromId).name
  // N-27 without Investors (split prompt §6.8)
  for (const [u, s] of Object.entries(summary)) notify(u, 'N-27', `You have received ${s.prospects} Prospects and ${s.leads} Leads from ${src}. Click to view.`, { path: '/prospects' })
  return summary
}

// ---------------- Clocks (system jobs, run on app start) ----------------
export function runClocks() {
  for (const c of db().clients) {
    if (['Prospect', 'Lead'].includes(c.stage) && !isRegistrationPending(c) && remDays(c) <= 0) releaseToPool(c, 'Timer expiry') // PL-004 / PL-005
    if (c.stage === 'Pool' && !c.poolHold && holdsFamilyNumber(c)) holdPoolRecord(c) // §6.7.4
  }
  for (const t of db().tasks) if (['To-Do', 'In Progress'].includes(t.status) && t.due && t.due < now()) { // TASK-005
    t.status = 'Expired'
    if (t.createdBy && t.createdBy !== t.assignedTo && !t.lnd) notify(t.createdBy, 'N-06', `${t.title} expired. ${db().userById(t.assignedTo)?.name || 'The person it was assigned to'} did not finish it in time.`, { path: '/tasks' })
  }
  refreshInactivePool()
}

/** 7-day warnings (N-15..N-20) for a user, generated once per session. */
export function generateWarnings(userId) {
  const mine = db().clients.filter((c) => c.assignedTo === userId && !isRegistrationPending(c)) // the clocks never move those
  const near = (stage, f) => mine.filter((c) => c.stage === stage && f(c))
  const inact = (c) => LIMITS.PL_INACTIVITY_DAYS - daysSince(clockStart(c)) <= LIMITS.WARNING_DAYS
  const cap = (c) => LIMITS.PL_CAP_DAYS - daysSince(capStart(c)) <= LIMITS.WARNING_DAYS
  // one warning per record, code and deadline: a restarted clock warns again
  const deadline = (code, c) => Math.floor((code === 'N-15' || code === 'N-17' ? clockStart(c) + LIMITS.PL_INACTIVITY_DAYS * DAY : capStart(c) + LIMITS.PL_CAP_DAYS * DAY) / DAY)
  const quiet = LIMITS.PL_INACTIVITY_DAYS - LIMITS.WARNING_DAYS
  const groups = [
    ['N-15', near('Prospect', inact), (n) => `You have ${n} Prospects with no call in the last ${quiet} days. They will move to Pool in ${LIMITS.WARNING_DAYS} days if no call is made. Click to view.`, '/prospects'],
    ['N-16', near('Prospect', cap), (n) => `You have ${n} Prospects approaching their ${LIMITS.PL_CAP_DAYS}-day limit. They will move to Pool in ${LIMITS.WARNING_DAYS} days. Click to view.`, '/prospects'],
    ['N-17', near('Lead', inact), (n) => `You have ${n} Leads with no call in the last ${quiet} days. They will move to Pool in ${LIMITS.WARNING_DAYS} days if no call is made. Click to view.`, '/leads'],
    ['N-18', near('Lead', cap), (n) => `You have ${n} Leads approaching their ${LIMITS.PL_CAP_DAYS}-day limit. They will move to Pool in ${LIMITS.WARNING_DAYS} days. Click to view.`, '/leads'],
  ]
  for (const [code, list, text, path] of groups) {
    const due = list.filter((c) => c.warned?.[code] !== deadline(code, c))
    if (!due.length) continue
    for (const c of due) c.warned = { ...c.warned, [code]: deadline(code, c) }
    notify(userId, code, text(due.length), { path }, due.map((c) => c.id))
  }
  // B2B: no family concept (P2a): the 12-month family reminder (DECISION-18) is removed
}
