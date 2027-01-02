// Conversion to Investor and the F1 Investor handover (split prompt §5).
// Only the verified people's basic details cross (the contract in services/bridge/contract). History stays here.
import { useDb } from '@/stores/db'
import { PRODUCT_INTEREST } from '@/data/masters'
import { profilePayload } from '@mh/core-ui/clients/baProfile.js'
import { now } from '@/utils/format'
import { transact } from '@/stores/sync'
import { RuleError, clientName, fullName, clearWindows, clockStart, capStart, closeFutureEvents, leaveMeets } from './lifecycle'
import { canActOn } from './access'
import { notify } from './notify'
import { bridge, tp, loadContract } from './bridge'
import { isInvestorMember, workableMembers, raiseException, normalize, TWO_RMS } from './family'
// B2B: no family concept (P2a)
export const familyDoneText = (c) => `Congratulations! ${clientName(c)} (${c.id}) is registered as a Business Associate on the Money Honey Transaction Platform. The record is now in Registered B2B.`

const db = () => useDb()
const PRODUCT_LABEL = Object.fromEntries(PRODUCT_INTEREST.map((p) => [p.key, p.label]))
export const CONVERTIBLE_STAGES = ['Prospect', 'Lead'] // B2B: no family concept (P2a)

// ---------------- Step 1: verify on the Transaction Platform ----------------
/** One row per non-investor member, PAN/CID prefilled from the Data tab. */
export function wizardRows(c) {
  return workableMembers(c).map((m) => ({ key: m.key, name: fullName(m), rel: m.relationship, value: (m.pan || m.extra?.pan || '').toUpperCase(), state: '', tp: null }))
}
/** Calls tp-sim POST /tp/verify for one row. */
export async function verifyRow(row) {
  const v = String(row.value || '').trim().toUpperCase(); row.value = v
  if (!v) { row.state = ''; row.tp = null; return row }
  row.state = 'checking'
  const r = await tp('POST', '/tp/verify', { value: v })
  if (!r.ok) { row.state = 'error'; row.tp = null; return row }
  row.tp = r.data
  row.state = { registered: 'registered', nomatch: 'nomatch', invalid: 'invalid', empty: '' }[r.data.result] ?? 'error'
  return row
}
/**
 * Final state per row: verified · nomatch · invalid · other-advisor (already an investor with another advisor) ·
 * other-family (different family on the platform). Mutates rows.
 * The people converted together must share one platform family (D03 §25.2). That family may differ from the one of
 * this family's earlier investors: they are then converted as a SEPARATE investor group in Investor DMS
 * (product owner, 13 Nov 2026) and r.separate is set.
 */
export function classifyRows(c, rows) {
  const ownerMhf = db().userById(c.assignedTo)?.mhf_id
  // reference platform family: the first registered person in Data-tab order
  let refFamily = null
  for (const r of rows) {
    r.separate = false
    if (!['registered', 'verified', 'other-family', 'other-advisor'].includes(r.state) || !r.tp) continue
    if (r.tp.advisorMhfId && r.tp.advisorMhfId !== ownerMhf) { r.state = 'other-advisor'; continue } // D03 §25.4, from tp-sim data only
    if (!refFamily) refFamily = r.tp.platformFamilyId
    r.state = r.tp.platformFamilyId === refFamily ? 'verified' : 'other-family' // D03 §25.2
    r.separate = r.state === 'verified' && !!c.platformFamilyId && r.tp.platformFamilyId !== c.platformFamilyId
  }
  return rows
}
export const DIFFERENT_FAMILY_MSG = 'These members are registered in different groups on the Transaction Platform. Fix the PAN, or remove a member from this record first, then register the record.' // D03 §25.2
// B2B: no family concept (P2a): the WHOLE record is registered, so every member must be verified
export function blockReason(rows) {
  if (rows.some((r) => r.state === 'other-family')) return DIFFERENT_FAMILY_MSG
  const adv = rows.find((r) => r.state === 'other-advisor')
  if (adv) return `${adv.name} is already a Registered BA with ${adv.tp.advisorName || adv.tp.advisorMhfId}. Registration is blocked.` // D03 §25.4 names the specialist
  if (!rows.length || rows.some((r) => r.state !== 'verified')) return 'Every member must be verified on the Transaction Platform. Fix the PAN, or remove the member from this record first.'
  return null
}

// ---------------- Step 2 and Confirm ----------------
/** DECISION-11 (default, confirm): if the family primary isn't verified, the first verified person in Data-tab order is preselected. */
export function defaultInvestorPrimary(c, rows) {
  const verified = rows.filter((r) => r.state === 'verified')
  return verified.find((r) => r.key === c.members[0].key)?.key || verified[0]?.key || null
}

function istIso(t = now()) {
  const d = new Date(t + 5.5 * 3600000)
  return d.toISOString().replace('Z', '+05:30')
}
function nextHandoverId() {
  const s = db(); s.handoverSeq = (s.handoverSeq || 0) + 1
  const d = new Date(); const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  return `HND-${ymd}-${String(s.handoverSeq).padStart(4, '0')}`
}
const val = (m, k) => m[k] ?? m.extra?.[k] ?? null

/** The F1 content: contract fields only, verified people only (split prompt §5.4). */
export function buildPayload(c, verifiedRows, investorPrimaryKey, handoverId, contractVersion) {
  const owner = db().userById(c.assignedTo); const me = db().me
  const famPrimaryIsInvestorPrimary = investorPrimaryKey === c.members[0].key
  const ref = (key) => 'P' + (c.members.findIndex((m) => m.key === key) + 1)
  const members = verifiedRows.map((r) => {
    const m = c.members.find((x) => x.key === r.key)
    // DECISION-27 (default, confirm): relationship is recorded against the family primary; when someone else becomes the
    // investor primary it is not known, so "[to be confirmed]" is sent and Investor DMS completes it
    // the family primary is already an investor: this person joins (or sits beside) that group, so the relationship to the
    // family primary is known and is sent as it is (a daughter stays Daughter, not Primary)
    const relationship = c.members[0].investor ? m.relationship || '' : r.key === investorPrimaryKey ? 'Primary' : famPrimaryIsInvestorPrimary ? m.relationship : '[to be confirmed]'
    return {
      personRef: ref(r.key), firstName: m.first_name, middleName: m.middle_name || '', lastName: m.last_name,
      // BRG-002 / REG-003: the business identity fields cross with the ARN
      arn: val(m, 'arn') || null, euin: val(m, 'euin') || null, entityType: val(m, 'entity_type') || null, firmName: val(m, 'firm_name') || null, gender: m.gender || null, dateOfBirth: val(m, 'date_of_birth'), language: m.language || null, nationality: val(m, 'nationality'),
      relationship, pan: r.tp.pan, cid: r.tp.cid, platformFamilyId: r.tp.platformFamilyId,
      mobiles: (m.contacts || []).filter((x) => x.mobile && !x.pendingAdd).map((x) => ({ type: x.type, mobile: x.mobile, isWhatsapp: !!x.is_whatsapp })),
      emails: (m.emails || []).filter((e) => !e.pendingAdd).map((e) => ({ email: e.email })),
      // contract 1.5.0: a client who stopped WhatsApp messages stays stopped after registration
      whatsappOptOut: m.waOptOut ? { at: m.waOptOut.at || null, source: m.waOptOut.source || null } : null,
      addresses: (m.addresses || []).map((a) => ({ type: a.type, address: a.address, city: a.city, pin: a.pin, state: a.state, country: a.country })),
      productInterest: (m.product || []).map((k) => (k === 'pi_others' && m.productOther ? `Others: ${m.productOther}` : PRODUCT_LABEL[k] || k)), // Others carries its text (29 Dec 2026)
    }
  })
  return {
    handoverId, idempotencyKey: handoverId, contractVersion, createdAt: istIso(), familyId: c.familyId,
    convertingAdvisorMhfId: owner?.mhf_id || null, convertingAdvisorName: owner?.name || null,
    // contract 1.1.0: where the record came from (its import source, or Manual), for Admin's Sources view in Investor DMS
    sourceName: c.source || 'Manual',
    actedByMhfId: me && me.id !== c.assignedTo ? me.mhf_id : null, convertedFromStage: c.stage,
    investorPrimary: ref(investorPrimaryKey), members,
    // contract 1.4.0: the record's Profile section (profiles, baProfile, rating), only what is filled in
    ...profilePayload(c),
  }
}

/** Re-checks at the moment of Confirm (split prompt §5.3 step 1), on the data as it is now. */
function recheckRecord(clientId, verifiedRows) {
  const c = db().clientById(clientId)
  if (!c || !CONVERTIBLE_STAGES.includes(c.stage)) throw new RuleError('This record is no longer a Prospect or Lead. Nothing was registered.')
  // B2B: no family concept (P2a): every member crosses together, none is left behind
  if (verifiedRows.some((r) => c.members.find((m) => m.key === r.key)?.investor || !c.members.some((m) => m.key === r.key)) || c.members.some((m) => !verifiedRows.some((r) => r.key === m.key))) throw new RuleError('This record changed while registering, or a member is not verified. Nothing was registered.')
  // DECISION-12 (default, confirm): block while an approval request is pending on the record
  if (db().approvals.some((a) => a.clientId === c.id && a.status === 'Pending')) throw new RuleError('Resolve the pending approval request before converting.')
  if (c.callLockBy || db().activeCall?.clientId === c.id) throw new RuleError('A call is in progress on this record. Register after the call.')
  return c
}
async function recheckPlatform(verifiedRows) {
  for (const r of verifiedRows) {
    const fresh = await tp('POST', '/tp/verify', { value: r.value })
    if (!fresh.ok) throw new RuleError('The Transaction Platform is not reachable. Nothing was converted. Try again.')
    if (fresh.data.result !== 'registered' || fresh.data.cid !== r.tp.cid || fresh.data.platformFamilyId !== r.tp.platformFamilyId) throw new RuleError(`Platform details for ${r.name} changed. Verify again.`)
  }
}

/**
 * Confirm conversion (split prompt §5.3). All or nothing in Prospect DMS; the handover is written to the outbox
 * and saved on the server BEFORE it is sent, so a bridge outage never loses it.
 */
export async function confirmConversion(clientId, rows, investorPrimaryKey) {
  const verifiedRows = rows.filter((r) => r.state === 'verified')
  if (!verifiedRows.length) throw new RuleError('Every member must be verified on the Transaction Platform to continue.')
  const contract = await loadContract()
  recheckRecord(clientId, verifiedRows)
  await recheckPlatform(verifiedRows)
  // all or nothing, on the latest data; re-applied if someone else saved meanwhile (stores/sync.js transact)
  const handoverId = await transact(() => applyConversion(clientId, verifiedRows, investorPrimaryKey, contract))
  sendHandover(handoverId) // fire and forget; the outbox job retries
  return handoverId
}

function applyConversion(clientId, verifiedRows, investorPrimaryKey, contract) {
  const c = recheckRecord(clientId, verifiedRows)
  if (!canActOn(c)) throw new RuleError('You cannot register this client.') // the RM, their seniors and Admin; never L&D
  const handoverId = nextHandoverId()
  const payload = buildPayload(c, verifiedRows, investorPrimaryKey, handoverId, contract?.contractVersion || '1.0.0')
  const at = now(); const fromStage = c.stage
  const keys = verifiedRows.map((r) => r.key)
  const names = verifiedRows.map((r) => r.name)
  // 2. outbox
  db().handovers.unshift({
    id: handoverId, clientId: c.id, familyId: c.familyId, memberKeys: keys, memberCount: keys.length, status: 'Pending', delivery: 'outbox',
    createdAt: at, sentAt: null, ackAt: null, reasonCode: null, attempts: 0, nextTryAt: at, lastError: null, hash: null,
    contractVersion: payload.contractVersion, convertedFromStage: fromStage, advisorId: c.assignedTo, actedBy: db().sessionUserId, payload,
  })
  // 3. B2B: no family concept (P2a): the record keeps its stage but is locked (every member tagged) until Investor DMS accepts;
  //    only then it becomes the read-only "Registered" marker (applyAck)
  c.convertedFromStage = fromStage
  const separate = !!c.platformFamilyId && verifiedRows[0].tp.platformFamilyId !== c.platformFamilyId // not the earlier investors' platform family
  c.platformFamilyId = c.platformFamilyId || verifiedRows[0].tp.platformFamilyId
  // 4. tag the verified people INVESTOR
  for (const r of verifiedRows) { const m = c.members.find((x) => x.key === r.key); m.investor = { handoverId, convertedAt: at, status: 'Pending', cid: r.tp.cid, platformFamilyId: r.tp.platformFamilyId, separateFamily: separate, dataRemoved: false }; m.pan = r.tp.pan }
  // 5. future events are closed and the place in bulk meets is freed (2 Jan 2027: as on a release; before, the meet
  //    registration stayed). Registered B2B can invite the BA again.
  leaveMeets(c, 'Client registered as a BA')
  closeFutureEvents(c, 'Closed – client registered', 'the client is being registered as a BA')
  // 6. messaging windows: investors' numbers leave the selectors (calls.js); the record window stays for the other members
  // 7. not counted toward 1500 any more (plCount counts Prospect + Lead only; DECISION-14)
  // DECISION-19 (default, confirm): a verified person's number on another advisor's Prospect/Lead -> Admin exception + calls blocked there
  const nums = new Set(verifiedRows.flatMap((r) => (c.members.find((m) => m.key === r.key).contacts || []).map((x) => normalize(x.mobile))).filter(Boolean))
  for (const o of db().clients) {
    if (o.id === c.id || !['Prospect', 'Lead'].includes(o.stage) || o.assignedTo === c.assignedTo) continue
    if (o.members.some((m) => (m.contacts || []).some((x) => nums.has(normalize(x.mobile))))) {
      const e = raiseException(TWO_RMS, `${clientName(o)} (${o.id}) holds a number of a person just registered from record ${c.id}. Calls to this client are blocked until Admin marks this as solved.`, { clientId: o.id, ref: c.familyId })
      o.callBlocked = { reason: TWO_RMS, exceptionId: e?.id || null }
    }
  }
  // 8. Activity
  db().addActivity(c.id, 'stage', separate
    ? `registered ${names.join(', ')} as a BA. Registered in a different group on the Transaction Platform, so a separate group in Registered B2B.`
    : `registered the record (${keys.length} member(s)) as a BA. Waiting for Registered B2B to accept.`)
  return handoverId
}

// ---------------- Outbox: send, retry with backoff, read the acknowledgement ----------------
const findH = (id) => db().handovers.find((h) => h.id === id)
const backoff = (n) => Math.min(60000, 2000 * 2 ** Math.max(0, n - 1))

const sending = new Set() // handovers on their way to the bridge now: not revertable
export async function sendHandover(id) {
  let h = findH(id)
  if (!h || h.status !== 'Pending' || h.delivery !== 'outbox' || !h.payload) return
  let r
  sending.add(id)
  try { r = await bridge('POST', '/handover', h.payload, h.retry ? { 'x-retry': '1' } : {}) } finally { sending.delete(id) }
  h = findH(id); if (!h || h.status !== 'Pending') return
  if (r.ok) {
    h.delivery = 'at-bridge'; h.sentAt = now(); h.hash = r.data.hash || h.hash; h.stripped = r.data.stripped || []; h.retry = false; h.lastError = null
    if (r.data.duplicate && ['Accepted', 'Rejected'].includes(r.data.status)) applyAck(h, r.data.status, r.data.reasonCode)
  } else {
    h.attempts++; h.nextTryAt = now() + backoff(h.attempts)
    h.lastError = r.data?.flowOff ? 'F1 switched off by Admin' : r.status === 0 || r.down ? 'Bridge not reachable' : r.data?.error || `Error ${r.status}`
  }
}
export async function pollHandover(id) {
  const h = findH(id); if (!h || h.status !== 'Pending' || h.delivery !== 'at-bridge') return
  const r = await bridge('GET', `/handover/${encodeURIComponent(id)}/status`)
  if (r.ok && ['Accepted', 'Rejected'].includes(r.data.status)) applyAck(findH(id), r.data.status, r.data.reasonCode)
}
/** One pass of the outbox job (jobs.js runs it every few seconds). */
export async function processOutbox() {
  for (const h of db().handovers.filter((x) => x.status === 'Pending' && x.delivery === 'outbox' && x.nextTryAt <= now())) await sendHandover(h.id)
  for (const h of db().handovers.filter((x) => x.status === 'Pending' && x.delivery === 'at-bridge')) await pollHandover(h.id)
}

/** Remove everything except name, Investor tag, handover ID and conversion date (DECISION-13, mode "remove"). */
/** Mark the messages of an investor-to-be with their member key, so their chat stays visible after their numbers go. */
function linkMessages(c, m) {
  const nums = new Set((m.contacts || []).map((x) => normalize(x.mobile)).filter(Boolean))
  const mails = new Set((m.emails || []).map((e) => String(e.email || '').toLowerCase()).filter(Boolean))
  for (const w of db().wa) if (w.clientId === c.id && !w.memberKey && nums.has(normalize(w.mobile))) w.memberKey = m.key
  for (const e of db().emails) if (e.clientId === c.id && !e.memberKey && mails.has(String(e.email || '').toLowerCase())) e.memberKey = m.key
}
function stripInvestorData(m) {
  const keep = { key: m.key, first_name: m.first_name, middle_name: m.middle_name || '', last_name: m.last_name, relationship: m.key === 'p' ? 'Primary' : '', investor: { ...m.investor, dataRemoved: true } }
  for (const k of Object.keys(m)) delete m[k]
  Object.assign(m, keep, { contacts: [], emails: [], addresses: [], product: [], extra: {} })
}

const REASON_WORDS = { DUPLICATE_INVESTOR: 'this person is already in Registered B2B' }
const reasonWords = (code) => (code ? `: ${REASON_WORDS[code] || code}` : '')
export function applyAck(h, status, reasonCode = null) {
  if (!h || h.status !== 'Pending') return
  const c = db().clientById(h.clientId)
  h.ackAt = now(); h.reasonCode = reasonCode || null
  if (status === 'Accepted') {
    h.status = 'Delivered'
    if (c) for (const m of c.members.filter((x) => x.investor?.handoverId === h.id)) {
      m.investor.status = 'Accepted'
      linkMessages(c, m)
      stripInvestorData(m) // B2B: no family concept (P2a): every member is reduced to a dataRemoved stub
    }
    if (c) { delete c.profiles; delete c.baProfile; delete c.rating } // the Profile went with them
    h.payload = null // the local copy of the sent personal data is not kept after acceptance
    // B2B: no family concept (P2a): the record becomes the read-only "Registered" marker (frozen owner, no timers, no events)
    if (c && c.stage !== 'Registered') {
      const fromStage = c.stage
      c.stage = 'Registered'; c.registeredAt = h.ackAt; c.registeredBy = h.advisorId || c.assignedTo
      c.registeredFromStage = h.convertedFromStage || fromStage; c.registeredHandoverId = h.id
      c.convertedAt = c.registeredAt; c.completedAt = c.registeredAt
      c.callLockBy = null; c.callBlocked = null; c.batchOf = null; clearWindows(c)
      for (const e of db().events.filter((x) => x.clientId === c.id && !x.cancelled && x.start > h.ackAt)) { e.cancelled = true; e.closedReason = 'Closed – client registered'; e.closedAt = h.ackAt }
      db().addActivity(c.id, 'stage', 'Registered: confirmed by Registered B2B. The record is now a read-only Registered BA.')
      notify(h.actedBy || h.advisorId, 'FAM-DONE', familyDoneText(c), { path: `/record/${c.id}` })
    }
  } else {
    h.status = 'Failed'
    if (c) for (const m of c.members.filter((x) => x.investor?.handoverId === h.id)) m.investor.status = 'Rejected'
    if (c) db().addActivity(c.id, 'stage', `Conversion not accepted by Registered B2B${reasonWords(reasonCode)}.`)
    notify(db().users.filter((u) => u.role === 'Admin').map((u) => u.id), 'HND-FAIL', `Conversion of ${c ? clientName(c) : 'a client'} to Registered BA failed${reasonWords(reasonCode)}.`, c ? { path: `/record/${c.id}` } : null)
  }
}

/** Admin: send again with the same idempotency key (split prompt §5.6). */
const assertAdmin = () => { if (db().me?.role !== 'Admin') throw new RuleError('Only Admin can do this.') }
export async function retryHandover(id) {
  assertAdmin()
  await transact(() => markRetry(id))
  await sendHandover(id)
}
function markRetry(id) {
  assertAdmin()
  const h = findH(id); if (!h || h.status !== 'Failed') throw new RuleError('Only a failed handover can be retried.')
  if (!h.payload) throw new RuleError('The handover content is no longer held. Revert and convert again.')
  h.status = 'Pending'; h.delivery = 'outbox'; h.retry = true; h.attempts = 0; h.nextTryAt = now(); h.reasonCode = null
  const c = db().clientById(h.clientId)
  if (c) for (const m of c.members.filter((x) => x.investor?.handoverId === id)) m.investor.status = 'Pending'
  if (c) db().addActivity(c.id, 'stage', 'Admin retried the conversion.')
}
/** Admin, DECISION-15 (default, confirm): remove the Investor tag and return the record to the stage it was converted from. */
export function revertHandover(id) { return transact(() => applyRevert(id)) }
function applyRevert(id) {
  assertAdmin()
  const h = findH(id); if (!h || !['Failed', 'Pending'].includes(h.status)) throw new RuleError('Only a failed or pending handover can be reverted.')
  // once it is at the bridge, Registered B2B may accept it: reverting would leave the BA on both sides
  if (h.status === 'Pending' && (h.delivery === 'at-bridge' || sending.has(id))) throw new RuleError('This registration has already been sent. Wait for Registered B2B to accept or reject it.')
  const c = db().clientById(h.clientId)
  h.status = 'Reverted'; h.revertedAt = now(); h.revertedBy = db().sessionUserId; h.payload = null
  if (!c) return
  for (const m of c.members.filter((x) => x.investor?.handoverId === id)) delete m.investor // data is still there: it is removed only after acceptance
  if (!c.members.some(isInvestorMember)) { c.convertedAt = null; c.platformFamilyId = null } // B2B (P2a): the stage was never changed, the tags were the only lock
  // OQ-16: the 90 / 730-day clocks were paused while the registration was open and resume from there
  const paused = now() - h.createdAt
  if (!c.members.some(isInvestorMember) && c.takeoverDate && paused > 0) { c.inactivityFrom = clockStart(c) + paused; c.capFrom = capStart(c) + paused }
  db().addActivity(c.id, 'stage', `Admin reverted the conversion. Record returned to ${c.stage}.`)
}
export const handoversOf = (c) => db().handovers.filter((h) => h.clientId === c.id)
export const pendingHandover = (c) => handoversOf(c).find((h) => h.status === 'Pending')
export const failedHandover = (c) => handoversOf(c).find((h) => h.status === 'Failed')
