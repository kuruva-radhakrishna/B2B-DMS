// F1 Investor handover, received by Investor DMS (split prompt §5.5), and platform investments (tp-sim).
import { useDb } from '@/stores/db'
import { PRODUCT_INTEREST, LIMITS } from '@/data/masters'
import { now, fmtDate } from '@/utils/format'
import { transact } from '@/stores/sync'
import { notify } from './notify'
import { bridge, tp, loadContract, flowOn } from './bridge'
import { clientName, assignUnassigned, addMonths } from './lifecycle'
import { canOwnRecords } from './access'

const db = () => useDb()
const PRODUCT_KEY = Object.fromEntries(PRODUCT_INTEREST.map((p) => [p.label, p.key]))
const admins = () => db().users.filter((u) => u.role === 'Admin').map((u) => u.id)

export function raiseException(type, text, refs = {}) {
  const s = db()
  if (refs.ref && s.exceptions.some((e) => !e.resolved && e.type === type && e.ref === refs.ref)) return null
  const e = { id: s.nextId('EXC'), type, text, at: now(), resolved: false, ...refs }
  s.exceptions.unshift(e)
  notify(admins(), 'EXC', `${type}: ${text}`, { path: '/exceptions' })
  return e
}
export function resolveException(id, note = '') {
  const e = db().exceptions.find((x) => x.id === id); if (!e) return
  e.resolved = true; e.resolvedAt = now(); e.resolvedBy = db().sessionUserId; e.note = note
}

/** Check against the contract: anything not allowed is dropped and logged (split prompt §5.5 step 2). */
function checkContract(h, contract) {
  const dropped = []
  const allowTop = [...(contract?.meta || []), ...(contract?.group || []), '_hash', '_attempts']
  for (const k of Object.keys(h)) if (!allowTop.includes(k)) { dropped.push(k); delete h[k] }
  for (const [i, m] of (h.members || []).entries()) {
    for (const k of Object.keys(m)) if (!(contract?.person || []).includes(k)) { dropped.push(`members[${i}].${k}`); delete m[k] }
    for (const [list, fields] of Object.entries(contract?.personLists || {})) for (const row of m[list] || []) for (const k of Object.keys(row)) if (!fields.includes(k)) { dropped.push(`members[${i}].${list}.${k}`); delete row[k] }
  }
  return dropped
}

let seq = 0
function toMember(p, key) {
  seq++
  return {
    key, first_name: p.firstName, middle_name: p.middleName || '', last_name: p.lastName, gender: p.gender || '', language: p.language || '',
    relationship: key === 'p' ? 'Primary' : p.relationship || '', pan: p.pan, date_of_birth: p.dateOfBirth || '', panVerified: true, cid: p.cid,
    contacts: (p.mobiles || []).map((x, i) => ({ id: `c${Date.now()}${seq}${i}`, type: x.type || 'Residence', mobile: x.mobile, is_whatsapp: !!x.isWhatsapp })),
    emails: (p.emails || []).map((x, i) => ({ id: `e${Date.now()}${seq}${i}`, email: x.email })),
    addresses: (p.addresses || []).map((a, i) => ({ id: `a${Date.now()}${seq}${i}`, ...a })),
    product: [...new Set((p.productInterest || []).map((l) => (/^Others: /.test(l) ? 'pi_others' : PRODUCT_KEY[l])).filter(Boolean))],
    ...((p.productInterest || []).find((l) => /^Others: /.test(l)) ? { productOther: (p.productInterest || []).find((l) => /^Others: /.test(l)).slice(8) } : {}),
    ...(p.whatsappOptOut ? { waOptOut: { at: p.whatsappOptOut.at || now(), source: p.whatsappOptOut.source || 'Prospect B2B', by: null } } : {}), // contract 1.5.0
    // BRG-002 / REG-003 (contract 1.3.0): EUIN, Entity Type and Firm / Trade Name cross with the ARN
    extra: { pan: p.pan, nationality: p.nationality || '', arn: p.arn || '', date_of_birth: p.dateOfBirth || '', euin: p.euin || '', entity_type: p.entityType || '', firm_name: p.firmName || '' },
  }
}

/** Inv Status from the platform (D02 §5.2.4): Prospect Investor if no investment, else Active / Inactive by date.
 *  null = the platform could not be read, so the status is not known. */
async function platformStatus(cids) {
  let last = null; let aum = 0; let total = 0 // total: the lifetime amount invested on the platform
  for (const cid of cids) {
    const r = await tp('GET', `/tp/profile/${encodeURIComponent(cid)}`)
    if (r.status === 404) continue // the platform answered: it has nothing under this Client ID
    if (!r.ok) return null // REG-006: a failed read is never taken as "no transaction"
    aum += r.data.aum || 0
    total += (r.data.investments || []).reduce((t, i) => t + (i.amount || 0), 0)
    if (r.data.lastInvestment && (!last || r.data.lastInvestment.date > last.date)) last = r.data.lastInvestment
  }
  if (!last) return { invStatus: 'Prospect', invClockStart: now(), lastInvDate: null, lastInvProduct: null, lastInvAmount: null, aum, totalInvested: total || null, invested: aum ? Math.min(total || aum, aum) : null }
  const active = now() <= addMonths(last.date, LIMITS.ACTIVE_MONTHS)
  // OQ-18: already past month 12 at registration -> Inactive with a fresh 6 months, never straight into the queue
  const lapsed = addMonths(last.date, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS) <= now()
  return { invStatus: active ? 'Active' : 'Inactive', invClockStart: last.date, lastInvDate: last.date, lastInvProduct: last.product, lastInvAmount: last.amount, aum, totalInvested: total || null, invested: aum ? Math.min(total || aum, aum) : null, ...(lapsed ? { reassignedUntil: addMonths(now(), LIMITS.REASSIGNED_INACTIVE_MONTHS) } : {}) }
}

export const STATUS_UNKNOWN = 'Platform status unknown'
const statusHeld = (handoverId) => db().exceptions.filter((e) => !e.resolved && e.type === STATUS_UNKNOWN && e.ref === handoverId)

function blankGroup(id, familyId, platformFamilyId) {
  return {
    id, cid: id, familyId, platformFamilyId, stage: 'Investor', members: [], verifiedKeys: [],
    poolState: null, inactiveUntil: null, batchOf: null, assignedTo: null, sourceIs: null, dataCode: null, prevDataCode: null,
    takeoverDate: now(), lastCallAt: null, callStatus: null, unassignedSince: null, totalCalls: 0, source: 'Prospect B2B', importDate: now(),
    movedFrom: null, movedOn: null, movedBy: null, msgWindowUntil: null, replyWindowUntil: null,
    counters: { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 }, ownershipHistory: [], documents: [], createdAt: now(), handoverIds: [],
  }
}

/** Process one delivered handover (synchronous: runs inside a transaction on the latest data). */
function applyHandover(h, contract, status) {
  const dropped = checkContract(h, contract)
  const s = db()
  // 3. PAN, ARN or mobile already exists here (any stage, Junk included) -> reject, Admin exception (GEN-016)
  const up = (v) => String(v || '').toUpperCase(); const ten = (v) => String(v || '').replace(/\D/g, '').slice(-10); const low = (v) => String(v || '').trim().toLowerCase()
  const held = s.clients.flatMap((c) => c.members)
  const set = (list) => new Set(list.filter(Boolean))
  const pans = set(held.map((m) => up(m.pan))); const arns = set(held.map((m) => up(m.extra?.arn))); const mobiles = set(held.flatMap((m) => (m.contacts || []).map((x) => ten(x.mobile)))); const emails = set(held.flatMap((m) => (m.emails || []).map((x) => low(x.email))))
  const matchOf = (p) => (pans.has(up(p.pan)) ? 'PAN' : arns.has(up(p.arn)) ? 'ARN' : (p.mobiles || []).some((x) => mobiles.has(ten(x.mobile))) ? 'mobile number' : null)
  const dup = h.members.find(matchOf)
  if (dup) {
    raiseException('Duplicate investor', `Handover ${h.handoverId}: ${matchOf(dup)} of ${dup.firstName} ${dup.lastName} already exists in Registered B2B. Rejected.`, { ref: h.handoverId })
    return { status: 'Rejected', reasonCode: 'DUPLICATE_INVESTOR', dropped }
  }
  const advisor = s.users.find((u) => u.mhf_id === h.convertingAdvisorMhfId && u.active)
  const actedBy = h.actedByMhfId ? s.users.find((u) => u.mhf_id === h.actedByMhfId) : null
  // 4. B2B: no family concept (P2a): every accepted handover creates a NEW BA record (a PAN already present is rejected above)
  const pf = h.members[0]?.platformFamilyId
  const primaryRef = h.investorPrimary
  const ordered = [...h.members].sort((a, b) => (a.personRef === primaryRef ? -1 : b.personRef === primaryRef ? 1 : 0))
  const c = blankGroup(ordered[0].cid, h.familyId, pf)
  c.members = ordered.map((p, i) => toMember(p, i === 0 ? 'p' : 'm' + i))
  Object.assign(c, status)
  for (const k of ['profiles', 'baProfile', 'rating']) if (h[k]) c[k] = JSON.parse(JSON.stringify(h[k])) // Profile section (contract 1.4.0)
  // 5. Assigned To = converting advisor; Source IS = converting advisor; Data Code = that advisor's own code
  // OQ-17: an RM who is not active here or has no Book Code does not keep the BA: Inactive BA Queue, as New
  // ROLE-004: only an RM rank keeps the BA (an Admin or L&D user who registered it does not own it)
  const code = advisor?.dataCodes?.[0] || null
  const owner = code && canOwnRecords(advisor) ? advisor : null
  c.assignedTo = owner?.id || null; c.sourceIs = advisor?.id || null; c.dataCode = code
  c.originalSource = h.sourceName || null // contract 1.1.0; older handovers and migrated investors have none
  if (!owner) Object.assign(c, { stage: 'Unassigned', unassignedSince: now(), invStatus: 'Prospect', invClockStart: now(), reassignedUntil: null })
  c.ownershipHistory = owner ? [{ userId: owner.id, dataCode: code, from: now(), to: null }] : []
  s.clients.unshift(c)
  c.verifiedKeys = c.members.map((m) => m.key)
  c.handoverIds = [...(c.handoverIds || []), h.handoverId]
  // an email alone may be shared (family, office): the BA is accepted and Admin is told
  if (h.members.some((p) => (p.emails || []).some((x) => emails.has(low(x.email))))) raiseException('Possible duplicate', `Handover ${h.handoverId}: an email address of ${clientName(c)} is already on another BA.`, { ref: h.handoverId, clientId: c.id })
  // 7. Activity starts with one line only; every other tab starts empty (decision 8)
  const conv = s.users.find((u) => u.mhf_id === h.convertingAdvisorMhfId)
  const d = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  s.activities.push({ id: s.nextId('A'), clientId: c.id, at: now(), actor: null, type: 'stage', text: `Received from Prospect B2B on ${d}. Registered by ${conv?.name || h.convertingAdvisorName} (${h.convertingAdvisorMhfId})${actedBy ? `, acted by ${actedBy.name} (${actedBy.mhf_id})` : ''}.` })
  // OQ-17: "Needs Book Code": nothing is lost, Admin is told
  if (!owner) raiseException('Needs Book Code', `Handover ${h.handoverId}: ${!advisor ? `RM ${h.convertingAdvisorMhfId} is not an active user of Registered B2B` : !canOwnRecords(advisor) ? `${advisor.name} (${advisor.mhf_id}) is not an RM, TL, VP or President, so cannot own BAs` : `${advisor.name} (${advisor.mhf_id}) has no Book Code`}. ${clientName(c)} is in the Inactive BA Queue as New.`, { ref: h.handoverId, clientId: c.id })
  // 8. notify the advisor (Investor list with a silent filter)
  if (owner) for (const m of h.members) notify(owner.id, 'INV-REG', `${m.firstName} ${m.lastName} has been registered as a Registered BA and added to your Registered BA list. Click to view.`, { path: '/investors' }, [c.id])
  return { status: 'Accepted', reasonCode: dropped.length ? 'FIELDS_DROPPED' : null, clientId: c.id, dropped }
}

/** Pull the inbox (every 10 s, on login, and when the Data Boundary page opens; split prompt §5.5 step 1). */
export async function processInbox() {
  if (!flowOn('F1')) return { off: true }
  const r = await bridge('GET', '/handover/inbox')
  if (!r.ok) return { error: r.status }
  const contract = await loadContract()
  let n = 0
  for (const h of r.data.items) {
    const done = db().inbox.find((x) => x.handoverId === h.handoverId && x.attempt === h._attempts)
    if (done) { queueAck(done); continue } // processed already (maybe by another tab): only the ack is missing
    const hash = h._hash; const attempt = h._attempts
    const status = await platformStatus(h.members.map((m) => m.cid)) // platform lookups first, outside the transaction
    // REG-006: status unknown -> nothing is created and nothing is acked: the handover stays in the inbox and is
    // looked up again on the next pull; Admin is told once
    if (!status) {
      if (!statusHeld(h.handoverId).length) await transact(() => raiseException(STATUS_UNKNOWN, `Handover ${h.handoverId}: the Transaction Platform could not be read, so the BA's starting status is not known. The registration is held and tried again automatically.`, { ref: h.handoverId }))
      continue
    }
    // record + inbox entry + queued ack are saved together on the latest data; the ack is sent only after that save
    const created = await transact(() => {
      if (db().inbox.some((x) => x.handoverId === h.handoverId && x.attempt === attempt)) return false // another tab was faster
      const res = applyHandover(JSON.parse(JSON.stringify(h)), contract, status)
      db().inbox.unshift({ handoverId: h.handoverId, attempt, receivedAt: now(), familyId: h.familyId, clientId: res.clientId || null, members: h.members.length, advisorMhfId: h.convertingAdvisorMhfId, status: res.status, reasonCode: res.reasonCode, hash, dropped: res.dropped, contractVersion: h.contractVersion })
      queueAck(db().inbox[0])
      for (const e of statusHeld(h.handoverId)) resolveException(e.id, 'Platform read; registration processed.') // REG-006
      return true
    })
    if (created) n++
  }
  await sendAcks()
  return { processed: n }
}
function queueAck(entry) {
  const s = db()
  if (s.ackOutbox.some((a) => a.handoverId === entry.handoverId && a.attempt === entry.attempt)) return
  s.ackOutbox.push({ handoverId: entry.handoverId, attempt: entry.attempt, status: entry.status, reasonCode: entry.reasonCode, at: new Date().toISOString() })
}
/** F1-ack: {handoverId, status, reasonCode, at} only. Kept until the bridge takes it. */
export async function sendAcks() {
  if (!flowOn('F1_ACK')) return
  for (const a of db().ackOutbox.slice()) {
    const r = await bridge('POST', `/handover/${encodeURIComponent(a.handoverId)}/ack`, { status: a.status, reasonCode: a.reasonCode, at: a.at })
    if (r.ok) { db().ackOutbox = db().ackOutbox.filter((x) => x !== a); const e = db().inbox.find((x) => x.handoverId === a.handoverId && x.attempt === a.attempt); if (e) e.ackedAt = now() }
  }
}

/** An Unassigned record flagged for its converting specialist goes back to them with a new investment. */
function restoreToConverter(c, u, why) {
  assignUnassigned([c.id], u.id, u.dataCodes[0], `Back to ${u.name}'s Registered BAs: a record registered by ${u.name} ${why}.`, true)
  c.restoreTo = null // assignUnassigned already notifies the specialist (N-14, with a filter to the group)
}

/** OQ-40: the RM who held a queued BA, when a late-reported transaction shows the BA should never have left them:
 *  dated on or before the queue move, and recent enough to have kept the BA with them then. */
function lateReturnTo(c, inv) {
  if (c.stage !== 'Unassigned' || !c.unassignedSince || inv.date > c.unassignedSince) return null
  if (addMonths(inv.date, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS) <= c.unassignedSince) return null
  const id = c.prevOwner || (c.ownershipHistory || []).at(-1)?.userId
  return db().users.find((u) => u.id === id && u.active && canOwnRecords(u)) || null // ROLE-004
}
/** OQ-40 / QUE-RETURN: back to that RM under the same Book Code; not a Bonus assignment, so no fresh period. */
function returnToPrevious(c, u, txDate) {
  const s = db()
  const code = c.prevDataCode || c.dataCode || u.dataCodes?.[0] || null
  const active = now() <= addMonths(c.lastInvDate, LIMITS.ACTIVE_MONTHS)
  Object.assign(c, { stage: 'Investor', assignedTo: u.id, dataCode: code, unassignedSince: null, restoreTo: null, reassignedUntil: null, invStatus: active ? 'Active' : 'Inactive', invClockStart: c.lastInvDate })
  c.ownershipHistory = [...(c.ownershipHistory || []).map((h) => ({ ...h, to: h.to || now() })), { userId: u.id, dataCode: code, from: now(), to: null }]
  s.addActivity(c.id, 'owner', `Returned from the Inactive BA Queue to ${u.name}: a transaction was reported late, so the BA never qualified for the queue.`, { actor: null })
  notify(u.id, 'QUE-RETURN', `${clientName(c)} has been returned to your BAs: a transaction dated ${fmtDate(txDate)} was reported late, so the BA never qualified for the Inactive BA Queue.`, { path: `/record/${c.id}` }, [c.id])
}

// ---------------- Platform investments (tp-sim) ----------------
/** New investments update Inv Status; an Unassigned investor whose platform record names an employee is assigned
 *  to that employee (D06 §5.2). */
export async function pullInvestments() {
  const s = db()
  const r = await tp('GET', `/tp/investments?since=${s.tpInvCursor || 0}`)
  if (!r.ok) return
  if (s.tpInvCursor == null || r.data.last < s.tpInvCursor) { s.tpInvCursor = r.data.last; return } // start watching from now
  for (const inv of r.data.items.sort((a, b) => a.seq - b.seq)) {
    if (inv.seq <= s.tpInvCursor) continue
    s.tpInvCursor = inv.seq
    const c = s.clients.find((x) => x.members.some((m) => m.cid === inv.cid) && ['Investor', 'Unassigned', 'Junk'].includes(x.stage))
    if (!c) continue
    if (!c.lastInvDate || inv.date >= c.lastInvDate) Object.assign(c, { lastInvDate: inv.date, lastInvProduct: inv.product, lastInvAmount: inv.amount, invClockStart: inv.date, reassignedUntil: null })
    c.aum = (c.aum || 0) + inv.amount
    c.totalInvested = (c.totalInvested || 0) + inv.amount
    c.invested = (c.invested || 0) + inv.amount // a new investment adds to both: what was put in and what it is worth
    if (now() <= addMonths(inv.date, LIMITS.ACTIVE_MONTHS)) c.invStatus = 'Active'
    s.activities.push({ id: s.nextId('A'), clientId: c.id, at: now(), actor: null, type: 'stage', text: `Transaction on the Transaction Platform: ${inv.product}, ₹${Number(inv.amount).toLocaleString('en-IN')}.` })
    // OQ-41: a junked BA stays in Junk; Admin is flagged
    if (c.stage === 'Junk') { raiseException('Junked BA transacted', `${clientName(c)} (${c.id}) is in Junk and has a transaction on the Transaction Platform dated ${fmtDate(inv.date)}. Review and restore if needed.`, { ref: c.id, clientId: c.id }); continue }
    // OQ-40: a late report returns the BA to the RM who held it, before any other routing
    const prev = lateReturnTo(c, inv)
    if (prev) { returnToPrevious(c, prev, inv.date); continue }
    const back = c.stage === 'Unassigned' && c.restoreTo && s.users.find((x) => x.id === c.restoreTo && x.active)
    if (back && back.dataCodes?.length && canOwnRecords(back)) restoreToConverter(c, back, 'a new transaction came in') // ROLE-004
    else if (c.stage === 'Unassigned') {
      const p = await tp('GET', `/tp/profile/${encodeURIComponent(inv.cid)}`)
      const u = p.ok && s.users.find((x) => x.mhf_id === p.data.advisorMhfId && x.active)
      // ROLE-004: never to Admin or L&D
      if (u && u.dataCodes?.length && canOwnRecords(u)) assignUnassigned([c.id], u.id, u.dataCodes[0], `Assigned to ${u.name} by a platform transaction naming this employee (D06 §5.2)`, true)
    }
  }
}
