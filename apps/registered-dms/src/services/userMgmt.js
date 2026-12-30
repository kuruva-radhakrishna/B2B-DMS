// User Management for the Registered BA website (B2B_09). The rules and the shared user list are in
// @mh/core-ui/users (one copy for both websites); this file connects them to this website's own records:
// what a person holds here (BAs by Book Code, tasks, tracks) and how a handover moves them.
// A Book Code moves whole, with all its BAs and unchanged BA clocks (MAP-003).
import { useDb } from '@/stores/db'
import { now } from '@/utils/format'
import { createUserMgmt, UserError } from '@mh/core-ui/users/service.js'
import { bridge } from './bridge'
import { notify } from './notify'
import { approvalChain } from './access'
import { ownerChanged } from './lifecycle'
import { LIMITS } from '@/data/masters'

const db = () => useDb()

/** What each person holds on THIS website, in one pass over the records. ids = list of people, or null for everyone. */
function holdings(ids) {
  const s = db(); const want = ids ? new Set(ids) : null
  const out = {}; const codeRows = {}
  const g = (id) => out[id] || (out[id] = { prospects: 0, leads: 0, pl: 0, poolBatch: 0, pendingReg: 0, tasks: 0, approvals: 0, codes: [], tracks: [], hosted: [], queue: 0 })
  for (const u of s.users) if (!want || want.has(u.id)) { g(u.id); codeRows[u.id] = {}; for (const code of u.dataCodes || []) codeRows[u.id][code] = { code, bas: 0, new: 0, active: 0, inactive: 0 } }
  for (const c of s.clients) {
    if (c.stage !== 'Investor' || !out[c.assignedTo]) continue
    const code = c.dataCode || '-'
    const row = (codeRows[c.assignedTo][code] ||= { code, bas: 0, new: 0, active: 0, inactive: 0 })
    row.bas++; row[c.invStatus === 'Prospect' ? 'new' : c.invStatus === 'Active' ? 'active' : 'inactive']++
  }
  for (const [id, rows] of Object.entries(codeRows)) out[id].codes = Object.values(rows).filter((r) => r.code !== '-')
  for (const t of s.tasks || []) if (out[t.assignedTo] && ['To-Do', 'In Progress'].includes(t.status)) out[t.assignedTo].tasks++
  for (const a of s.approvals || []) if (a.status === 'Pending') for (const id of approvalChain(a.requestedBy)) if (out[id]) out[id].approvals++
  for (const t of s.lndTracks || []) if (out[t.owner] && t.status !== 'Archived') out[t.owner].tracks.push({ id: t.id, title: t.title })
  return out
}

/**
 * Moves this website's part of a handover (B2B_09 §13.6) and returns a function that puts everything back.
 * plan = { codes: { code: userId }, tracks: { id: userId }, expect: { codes: { code: bas } } }
 * Throws UserError, with nothing moved, when anything no longer fits.
 */
function applyPart(plan, ctx) {
  const s = db(); const from = ctx.fromId; const src = s.userById(from)
  const cur = holdings([from])[from]
  const now0 = Object.fromEntries(cur.codes.map((c) => [c.code, c.bas]))
  const exp = plan.expect?.codes || {}
  const was = [...new Set([...Object.keys(now0), ...Object.keys(exp)])].filter((k) => (now0[k] || 0) !== (exp[k] || 0)).map((k) => `${k} ${now0[k] || 0} BAs (was ${exp[k] || 0})`)
  if (was.length) throw new UserError(`Holdings changed: ${was.join(', ')}.`)
  for (const uid of Object.values(plan.codes || {})) { const u = s.userById(uid); if (!u || !u.active) throw new UserError('A receiver is no longer Active.') }
  for (const uid of Object.values(plan.tracks || {})) { const u = s.userById(uid); if (!u || !u.active) throw new UserError('A new track owner is no longer Active.') }

  const snap = new Map(); const keep = (c) => { if (!snap.has(c)) snap.set(c, JSON.stringify(c)) }
  const codesBefore = new Map(); const keepCodes = (u) => { if (!codesBefore.has(u)) codesBefore.set(u, [...(u.dataCodes || [])]) }
  const trackBefore = new Map(); const summary = {}
  const actBefore = s.activities.length
  let tr = null; let added = null
  try {
    for (const [code, uid] of Object.entries(plan.codes || {})) {
      const to = s.userById(uid)
      const list = s.clients.filter((c) => c.assignedTo === from && c.stage === 'Investor' && c.dataCode === code)
      for (const c of list) {
        keep(c)
        c.assignedTo = uid; c.restoreTo = null
        ownerChanged(c)
        c.ownershipHistory = [...(c.ownershipHistory || []).map((h) => ({ ...h, to: h.to || now() })), { userId: uid, dataCode: code, from: now(), to: null }]
        s.addActivity(c.id, 'owner', `Book Code ${code} handed over from ${src.name} to ${to.name} (${ctx.kind || 'handover'} ${ctx.handoverId})`)
      }
      if ((src.dataCodes || []).includes(code)) { keepCodes(src); keepCodes(to); src.dataCodes = src.dataCodes.filter((x) => x !== code); if (!(to.dataCodes ||= []).includes(code)) to.dataCodes.push(code) }
      summary[uid] = summary[uid] || { userId: uid, investors: 0, codes: [] }; summary[uid].investors += list.length; summary[uid].codes.push(code)
    }
    for (const [tid, uid] of Object.entries(plan.tracks || {})) { const t = (s.lndTracks || []).find((x) => x.id === tid); if (t) { trackBefore.set(t, t.owner); t.owner = uid } }
  } catch (e) { rollback(); throw e instanceof UserError ? e : new UserError(String(e?.message || e)) }
  tr = { id: s.nextId('TR'), at: now(), from, to: Object.values(summary), movedBy: ctx.byId, kind: ctx.kind, handoverId: ctx.handoverId }
  if (tr.to.length) s.transfers.unshift(tr)
  added = new Set(s.activities.slice(actBefore).map((a) => a.id))
  return rollback
  function rollback() {
    for (const [c, json] of snap) { const o = JSON.parse(json); for (const k of Object.keys(c)) if (!(k in o)) delete c[k]; Object.assign(c, o) }
    for (const [u, codes] of codesBefore) u.dataCodes = codes
    for (const [t, owner] of trackBefore) t.owner = owner
    const ids = added || new Set(s.activities.slice(actBefore).map((a) => a.id))
    for (let i = s.activities.length - 1; i >= 0; i--) if (ids.has(s.activities[i].id)) s.activities.splice(i, 1)
    if (tr) { const i = s.transfers.indexOf(tr); if (i >= 0) s.transfers.splice(i, 1) }
  }
}

export const um = createUserMgmt({
  db, site: 'Registered', bridge, notify, now, limit: LIMITS.PL_LIMIT, holdings, apply: applyPart,
})
export { UserError }
