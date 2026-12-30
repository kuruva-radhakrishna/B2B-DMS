// Client lifecycle engine - INVESTOR DMS. Source: DMS_02 §5-§6 (INV-*, UN-*), DMS_X05 T-12..T-24, DMS_06 §5
// (Unassigned), §6 (Junk), §7 (IS Mapping); split prompt §7.
// Only people registered on the Transaction Platform live here. Records arrive by the F1 handover, the one-time
// migration seed, or a platform investment for an Unassigned investor that names an employee. There is no path
// back to Prospect DMS: no Release to Pool, no Convert (split prompt §7.2.2).
// B2B: no family concept (P2a): nothing is reported to Prospect DMS any more (the F2 family log is gone); each BA moves alone.
import { useDb } from '@/stores/db'
import { LIMITS } from '@/data/masters'
import { DAY, now, fmtDate, fmtDateTime, addMonths } from '@/utils/format'
import { notify } from './notify'
import { canOwnRecords, isAdmin } from './access'

export class RuleError extends Error {}
const db = () => useDb()

export const primary = (c) => c.members[0]
export const fullName = (m) => [m?.first_name, m?.middle_name, m?.last_name].filter(Boolean).join(' ')
export const clientName = (c) => (c ? fullName(primary(c)) : '')
export const primaryMobile = (c) => primary(c)?.contacts?.[0]?.mobile || ''
export const cityState = (c) => { const a = primary(c)?.addresses?.[0]; return a ? [a.city, a.state].filter(Boolean).join(', ') : '-' }
export const productShort = (c, short) => (primary(c)?.product || []).map((k) => short[k]).filter(Boolean).join(', ')
const daysSince = (t) => (t ? Math.floor((now() - t) / DAY) : 0)
export { addMonths } // calendar months, one calculation for 6 / 12 months (core-ui format.js, OQ-19)

/** Investors held by a specialist (shown where the demo showed the Prospect + Lead count). No 1500 limit here. */
export function plCount(userId) { return db().clients.filter((c) => c.assignedTo === userId && c.stage === 'Investor').length }
export function assertRoom() { /* the 1500 limit counts Prospects + Leads only (PL-003): nothing to check in Registered B2B */ }

/** Rem. Days (INV-002 / INV-004; D02 §5.4) */
export function remDays(c) {
  if (c.stage !== 'Investor') return null
  if (c.invStatus === 'Prospect') return Math.max(0, LIMITS.PROSPECT_INVESTOR_DAYS - daysSince(c.invClockStart))
  const end = c.reassignedUntil || addMonths(c.lastInvDate || c.invClockStart, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS)
  return Math.max(0, Math.ceil((end - now()) / DAY))
}
/** Invested in the last 12 months (kept as a helper; no longer reported to Prospect DMS, P2a). */
export const investedLast18Months = (c) => (c.lastInvDate && c.lastInvDate > addMonths(now(), -LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS) ? 'Yes' : 'No')

function stageChange(c, to, text, system = false) {
  const from = c.stage
  c.stage = to
  db().addActivity(c.id, 'stage', text || `Moved from ${from} to ${to}`, system ? { actor: null } : {}) // system jobs: no person
}

// ---------------- PAN (Data tab) ----------------
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
export function checkPan(value) {
  const v = String(value || '').trim().toUpperCase()
  if (!v) return 'empty'
  if (!PAN_RE.test(v) && !/^BA\d{6}$/.test(v)) return 'invalid'
  return 'ok'
}
/** Everyone in an investor group is already verified on the platform (they arrive only by F1 or migration). */
export function verifyMemberPan(c, memberKey) {
  const m = c.members.find((x) => x.key === memberKey)
  if (!m?.panVerified) throw new RuleError('Members of a Registered BA group arrive verified from the Transaction Platform.')
  return 'ok'
}

// ---------------- One record = one BA (DECISION-20 removed) ----------------
// B2B: no family concept (P2a): each BA moves alone; these keep their names for the callers but return just the record(s) asked for.
export const familyRecords = (c) => [c]
function withFamily(list) { return [...new Map(list.map((c) => [c.id, c])).values()] }
export function familyExtras() { return [] }

/** MSG-002: the message window and both reply windows (WhatsApp, email) end when the owner changes. */
export function clearWindows(c) { c.msgWindowUntil = null; c.replyWindowUntil = null; c.replyWindowUntilWa = null; c.replyWindowUntilEmail = null }
/** A new owner starts with no message windows and does not inherit the previous Call Status. */
export function ownerChanged(c) { clearWindows(c); c.callStatus = null }
function setOwner(c, userId, dataCode, why, system = false) {
  if (c.assignedTo !== userId) ownerChanged(c)
  c.assignedTo = userId; c.restoreTo = null
  c.ownershipHistory = [...(c.ownershipHistory || []).map((h) => ({ ...h, to: h.to || now() })), { userId, dataCode: dataCode ?? c.dataCode, from: now(), to: null }]
  db().addActivity(c.id, 'owner', why, system ? { actor: null } : {})
}

// ---------------- Admin bulk Assign to (X04 BULK_ACTIONS). No Release to Pool in Investor DMS. ----------------
/** Records may be owned by RM ranks only: never L&D or Admin (ROLE-004, X04). */
function assertAdmin() { if (!isAdmin()) throw new RuleError('Only Admin can do this.') }
function assertOwner(userId) {
  if (db().userById(userId)?.active === false) throw new RuleError('Records can only be given to an active user.')
  if (!canOwnRecords(db().userById(userId))) throw new RuleError('Records can only be given to an RM, TL, VP or President.')
}
/** Investor: the Data Code stays on the investor and the new specialist handles it as a delegated book (D02 §5.11). */
export function adminAssign(ids, userId) {
  assertAdmin()
  assertOwner(userId) // ROLE-004
  const list = withFamily(ids.map((id) => db().clientById(id)))
  if (list.some((c) => c.stage !== 'Investor')) throw new RuleError('Only Registered BAs can be assigned here.')
  for (const c of list) setOwner(c, userId, c.dataCode, `Admin assigned to ${db().userById(userId).name}`)
  return list.length
}

// ---------------- Junk: only from Unassigned (split prompt §7.2.2) ----------------
export const allNumbers = (c) => c.members.flatMap((m) => (m.contacts || []).filter((x) => x.mobile && !x.pendingAdd).map((x) => x.mobile))
export function reportNumber(c, mobile) { c.numberReports = c.numberReports || {}; c.numberReports[mobile] = (c.numberReports[mobile] || 0) + 1 }
function junkLogEntry(c, action, from, comment = '', by = null) {
  const me = db().me
  db().junkLog.push({ at: now(), action, by: by || (me ? `${me.name} (${me.mhf_id})` : 'Admin'), clientId: c.id, name: clientName(c), from, comment, record: JSON.stringify(c) })
}
/** CSV of the Junk log, newest first. Readable columns come from the record as it was at that moment (the saved copy),
 *  so an entry still shows the investor's value and advisor after the record changes. The full copy stays as the last
 *  column (GEN-010: enough to rebuild the record). Amounts are plain numbers so they add up in Excel. */
export function junkLogCsv() {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Date & Time', 'Action', 'Done By', 'BA Code', 'Name', 'Mobile No.', 'City & State', 'AUM (₹)', 'Last Transaction Date',
    'Last Transaction Product', 'Last Transaction Amount (₹)', 'Previous RM', 'Book Code', 'Reason / Comment', 'Full Record (JSON)']
  const rows = [...db().junkLog].sort((a, b) => b.at - a.at).map((e) => {
    let c = {}; try { c = JSON.parse(e.record || '{}') } catch { /* keep the readable columns empty */ }
    const code = c.dataCode || c.prevDataCode // the advisor is the owner of the Data Code the investor sat under
    const adv = db().users.find((u) => code && u.dataCodes?.includes(code)) || db().userById(c.sourceIs || c.assignedTo)
    return [fmtDateTime(e.at), e.action, e.by, c.cid || '', e.name || clientName(c), c.members ? primaryMobile(c) : '', c.members ? cityState(c) : '',
      c.aum || 0, c.lastInvDate ? fmtDate(c.lastInvDate) : 'No transaction', c.lastInvProduct || '', c.lastInvAmount || '',
      adv ? `${adv.name} (${adv.mhf_id})` : '', c.dataCode || c.prevDataCode || '', e.comment || '', e.record]
  })
  return '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n') // BOM: Excel shows ₹ correctly
}
export function moveToJunk(c, by = 'Admin', from = null, comment = '', rule = null) {
  if (c.stage !== 'Unassigned') throw new RuleError('Only Inactive BA Queue can be moved to Junk.')
  // GEN-010: every move to Junk is logged, by Admin or by the system with its rule (product owner, 26 Dec 2026)
  junkLogEntry(c, 'Moved to Junk', from || c.stage, comment || (rule ? `Junk rule ${rule}` : ''), by === 'Admin' ? null : `System${rule ? ` (rule ${rule})` : ''}`)
  c.movedFrom = 'Unassigned'; c.movedOn = now(); c.movedBy = by; c.junkComment = comment; c.junkRule = rule
  c.assignedTo = null; c.callLockBy = null; clearWindows(c)
  db().events.filter((e) => e.clientId === c.id && !e.cancelled).forEach((e) => { e.cancelled = true })
  db().approvals.filter((a) => a.clientId === c.id && a.status === 'Pending').forEach((a) => { a.status = 'Cancelled'; notify(a.requestedBy, 'APR-CANCEL', `Your pending change request on ${clientName(c)} was cancelled because the record was moved to Junk.`) })
  stageChange(c, 'Junk', `Moved to Junk by Admin${comment ? ` – “${comment}”` : ''}`)
}
export function adminJunk(ids, comment = '') {
  assertAdmin()
  for (const id of ids) if (db().clientById(id).stage !== 'Unassigned') throw new RuleError("Registered BAs held by a specialist can't be junked. Junk is only for Inactive BA Queue.")
  for (const id of ids) moveToJunk(db().clientById(id), 'Admin', null, comment)
}
/** Restore returns to Unassigned Investors (split prompt §7.2.2). */
export function restoreFromJunk(ids) {
  assertAdmin()
  const keysOf = (c) => c.members.flatMap((m) => [m.pan && `P${String(m.pan).toUpperCase()}`, m.extra?.arn && `A${String(m.extra.arn).toUpperCase()}`, ...(m.contacts || []).filter((x) => x.mobile).map((x) => `M${String(x.mobile).slice(-10)}`)]).filter(Boolean)
  const held = new Set(db().clients.filter((c) => c.stage !== 'Junk').flatMap(keysOf))
  for (const id of ids) { // all checked before any is restored
    const c = db().clientById(id)
    if (c?.stage !== 'Junk') throw new RuleError('Only records in Junk can be restored.')
    if (keysOf(c).some((k) => held.has(k))) throw new RuleError(`Restore blocked: the mobile, PAN or ARN of ${clientName(c)} now matches another record.`) // JUNK-008
  }
  for (const id of ids) {
    const c = db().clientById(id)
    junkLogEntry(c, 'Restored to Inactive BA Queue', c.movedFrom || '-')
    c.junkRule = null; c.numberReports = {}; c.unassignedSince = now()
    stageChange(c, 'Unassigned', 'Restored from Junk to Inactive BA Queue')
  }
}

// ---------------- Unassigned (D02 §6, UN-*, INV-009) ----------------
export function assignUnassigned(ids, userId, dataCode, why = null, system = false) {
  if (!system) assertAdmin()
  assertOwner(userId) // ROLE-004
  const list = withFamily(ids.map((id) => db().clientById(id)))
  if (list.some((c) => c?.stage !== 'Unassigned')) throw new RuleError('Only Inactive BA Queue records can be assigned here.')
  for (const c of list) {
    c.prevDataCode = c.dataCode || c.prevDataCode
    c.dataCode = dataCode; c.unassignedSince = null
    if (c.invStatus === 'Prospect') c.invClockStart = now() // fresh 90 days
    else if (!(c.lastInvDate && now() <= addMonths(c.lastInvDate, LIMITS.ACTIVE_MONTHS))) { c.invStatus = 'Inactive'; c.reassignedUntil = addMonths(now(), LIMITS.REASSIGNED_INACTIVE_MONTHS) } // fresh 6 months
    c.stage = 'Investor'
    setOwner(c, userId, dataCode, why || `Assigned from Inactive BA Queue to ${db().userById(userId)?.name} (${dataCode})`, system)
  }
  const n = list.length
  notify(userId, 'N-14', n === 1 ? 'You have been assigned 1 new Bonus Registered BA. Click to view.' : `You have been assigned ${n} new Bonus Registered BAs. Click to view.`, { path: '/investors' }, list.map((c) => c.id))
}

// ---------------- IS Mapping transfer: Investors and Data Codes only (D06 §7, MAP-*; split prompt §7.2.9) ----------------
export function holdings(userId) {
  const cs = db().clients.filter((c) => c.assignedTo === userId && c.stage === 'Investor')
  return { prospects: 0, leads: 0, investors: cs.length, codes: [...new Set(cs.filter((c) => c.dataCode).map((c) => c.dataCode))] }
}
export function validateTransfer() { /* no 1500 limit for investors */ }
/** plan: { codes: { [code]: userId } } - a whole Data Code moves (MAP-007). */
export function executeTransfer(fromId, plan) {
  assertAdmin()
  Object.values(plan.codes || {}).filter(Boolean).forEach(assertOwner) // ROLE-004: all receivers checked before anything moves
  const summary = {}
  const bump = (u, n, code) => { summary[u] = summary[u] || { prospects: 0, leads: 0, investors: 0, codes: [] }; summary[u].investors += n; if (code) summary[u].codes.push(code) }
  for (const [code, userId] of Object.entries(plan.codes || {})) {
    if (!userId) continue
    const direct = db().clients.filter((c) => c.assignedTo === fromId && c.stage === 'Investor' && c.dataCode === code)
    const list = withFamily(direct) // B2B: no family concept (P2a): each BA moves alone
    const to = db().userById(userId)
    list.forEach((c) => setOwner(c, userId, c.dataCode, `Book Code ${code} transferred via RM Mapping to ${to.name}`))
    const from = db().userById(fromId)
    from.dataCodes = from.dataCodes.filter((d) => d !== code); if (!to.dataCodes.includes(code)) to.dataCodes.push(code)
    bump(userId, list.length, code)
  }
  db().transfers.unshift({ id: db().nextId('TR'), at: now(), from: fromId, to: Object.entries(summary).map(([userId, s]) => ({ userId, ...s })), movedBy: db().sessionUserId })
  const src = db().userById(fromId).name
  for (const [u, s] of Object.entries(summary)) notify(u, 'N-27', `You have received ${s.investors} Registered BAs from ${src}. Click to view.`, { path: '/investors' }) // N-27, Investors only
  return summary
}

// ---------------- Clocks (system jobs) ----------------
/** DECISION-29 (default, confirm): moves to Unassigned happen in the nightly job ("Run daily jobs" in the demo), not on
 *  every page load. On every start: status refresh and expiries. With daily=true ("Run daily jobs" / the nightly job) investors whose
 *  clock ran out move to Unassigned Investors (T-19 / T-20). */
// PFI-002: AUM is not worked out here. It comes only from the platform feed (services/portfolio.js refreshValues).
export function runClocks(daily = false) {
  const moved = []
  for (const c of db().clients) {
    if (c.stage !== 'Investor') continue
    if (c.invStatus === 'Active' && c.lastInvDate && now() > addMonths(c.lastInvDate, LIMITS.ACTIVE_MONTHS)) c.invStatus = 'Inactive' // T-17
    if (daily && c.invStatus !== 'Active' && remDays(c) <= 0) {
      const old = c.assignedTo
      c.prevDataCode = c.dataCode; c.prevOwner = old; c.assignedTo = null; c.unassignedSince = now()
      clearWindows(c)
      stageChange(c, 'Unassigned', 'Moved to Unassigned Investors (system)', true)
      moved.push(c.id)
    }
  }
  for (const d of db().deals) if (d.status === 'Scheduled' && d.end < now()) d.status = 'Expired' // DEAL-009
  for (const t of db().tasks) if (['To-Do', 'In Progress'].includes(t.status) && t.due && t.due < now()) t.status = 'Expired' // TASK-005
  return moved
}

/** 7-day warnings for investors (N-19 / N-20): once per BA per clock cycle (the deadline warned about is kept on the record). */
export function generateWarnings(userId) {
  const mine = db().clients.filter((c) => c.assignedTo === userId && c.stage === 'Investor')
  const groups = [
    ['N-19', mine.filter((c) => c.invStatus === 'Inactive' && remDays(c) <= LIMITS.WARNING_DAYS), (c) => c.reassignedUntil || addMonths(c.lastInvDate || c.invClockStart, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS), (n) => `You have ${n} Inactive Registered BAs close to moving to Inactive BA Queue. Click to view.`],
    ['N-20', mine.filter((c) => c.invStatus === 'Prospect' && remDays(c) <= LIMITS.WARNING_DAYS), (c) => c.invClockStart + LIMITS.PROSPECT_INVESTOR_DAYS * DAY, (n) => `You have ${n} New BAs with no investment in the last ${LIMITS.PROSPECT_INVESTOR_DAYS - LIMITS.WARNING_DAYS} days. Click to view.`],
  ]
  for (const [code, all, end, text] of groups) {
    const key = (c) => `${userId}:${end(c)}`
    const list = all.filter((c) => c.warned?.[code] !== key(c))
    if (!list.length) continue
    for (const c of list) c.warned = { ...c.warned, [code]: key(c) }
    notify(userId, code, text(list.length), { path: '/investors' }, list.map((c) => c.id))
  }
}
