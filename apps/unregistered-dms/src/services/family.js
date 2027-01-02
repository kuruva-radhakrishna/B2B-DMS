// Records in Prospect DMS (split prompt §5.1, §6.4, §6.5, §6.7). B2B: no family concept (P2a): one record = one BA.
// - Every record carries a permanent Family ID (FAM-xxxxx), an internal key only, shared with Investor DMS.
// - A registered person is tagged INVESTOR: only the name is visible here; nothing can be done with them.
// - A Registered record keeps no numbers or PANs (they are stripped at acceptance).
import { useDb } from '@/stores/db'
import { FAMILY_STAGES } from '@/data/masters'
import { now } from '@/utils/format'
import { notify } from './notify'

const db = () => useDb()
export const MASK = '••••'

export const isInvestorMember = (m) => !!m?.investor
/** The person's details are gone or kept back only once Registered B2B has accepted them; until then the record is read-only but complete. */
export const detailsHidden = (c, m) => isInvestorMember(m) && (c?.stage === 'Registered' || !!m.investor.dataRemoved)
export const investorTag = (m) => (!m?.investor ? '' : m.investor.status === 'Rejected' ? 'Registration failed' : m.investor.status === 'Pending' && !m.investor.dataRemoved ? 'Registration pending' : 'Registered BA')
export const workableMembers = (c) => (c?.members || []).filter((m) => !isInvestorMember(m))
export const investorMembers = (c) => (c?.members || []).filter(isInvestorMember)
// B2B: no family concept (P2a). The whole record is registered in one handover: while it is waiting for Investor DMS
// every member carries the Investor tag (read-only, locked); once accepted the record is the "Registered" marker.
export const isRegistered = (c) => c?.stage === 'Registered'
export const isRegistrationPending = (c) => !isRegistered(c) && (c?.members || []).length > 0 && workableMembers(c).length === 0
/** Read-only: registration pending, or already the Registered marker. */
export const isFullyConverted = (c) => isRegistered(c) || isRegistrationPending(c)
export const isFamilyStage = (c) => isRegistered(c)
/** When Investor DMS accepted the handover (the Registered marker's registeredAt); null before that. */
export function fullyConvertedAt(c) { return isRegistered(c) ? c.registeredAt || null : null }
export const isFamilyComplete = (c) => isRegistered(c)

export function newFamilyId() {
  const s = db()
  s.familySeq = Math.max(s.familySeq || 0, ...s.clients.map((c) => Number(String(c.familyId || '').replace(/\D/g, '')) || 0)) + 1
  return `FAM-${String(s.familySeq).padStart(5, '0')}`
}

/** DECISION-31 (default, confirm): a match is the same PAN, or the same last 10 digits of a mobile. */
export function normalize(v) {
  const t = String(v || '').trim().toUpperCase()
  if (/^[A-Z]{5}\d{4}[A-Z]$/.test(t)) return t
  const d = t.replace(/\D/g, '')
  return d.length >= 10 ? d.slice(-10) : ''
}

/** Value -> record id, for every mobile and PAN held by a record that is waiting to be registered (a Registered marker keeps none). */
// The index is kept for the rest of the current run only (a loop over every record asks for it once per record);
// the next user action or timer tick builds it again, so it never goes stale across changes.
let dndCache = null
export function dndIndex() {
  if (dndCache) return dndCache
  const idx = new Map()
  dndCache = idx; queueMicrotask(() => { dndCache = null })
  for (const c of db().clients) {
    if (!FAMILY_STAGES.includes(c.stage)) continue
    for (const m of c.members) {
      for (const x of m.contacts || []) { const k = normalize(x.mobile); if (k) idx.set(k, c.id) }
      const p = normalize(m.pan || m.extra?.pan); if (p) idx.set(p, c.id)
    }
  }
  return idx
}
/** Is this number / PAN protected ("do not distribute")? A record never blocks itself. */
export function isDnd(value, exceptClientId = null) {
  const k = normalize(value); if (!k) return false
  const owner = dndIndex().get(k)
  return !!owner && owner !== exceptClientId
}

// ---------------- Admin exceptions (Exceptions page; Admin closes them in services/exceptions.js) ----------------
export const TWO_RMS = 'Two RMs on one BA'
export const MATCHES_CLIENT = 'Matches an existing client'
export function raiseException(type, text, refs = {}) {
  const s = db()
  if (!s.exceptions) s.exceptions = []
  // one open exception per type and record
  if (refs.clientId && s.exceptions.some((e) => !e.resolved && e.type === type && e.clientId === refs.clientId && (e.ref || null) === (refs.ref || null))) return null
  const e = { id: s.nextId('EXC'), type, text, at: now(), resolved: false, ...refs }
  s.exceptions.unshift(e)
  notify(s.users.filter((u) => u.role === 'Admin').map((u) => u.id), 'EXC', `${type}: ${text}`, { path: '/exceptions' })
  return e
}
export function resolveException(id, note = '') {
  const e = db().exceptions?.find((x) => x.id === id); if (!e) return
  e.resolved = true; e.resolvedAt = now(); e.resolvedBy = db().sessionUserId; e.note = note
  // two RMs on one BA: the other record may be called again once Admin has solved every one raised on it (DECISION-19)
  if (e.type === TWO_RMS && e.clientId && !db().exceptions.some((x) => !x.resolved && x.type === TWO_RMS && x.clientId === e.clientId)) { const c = db().clientById(e.clientId); if (c) c.callBlocked = null }
}
