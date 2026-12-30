// User Management for the Prospect B2B website (B2B_09). The rules and the shared user list are in
// @mh/core-ui/users (one copy for both websites); this file connects them to this website's own records:
// what a person holds here (Prospects, Leads, Pool batch, tasks, tracks) and how a handover moves them.
import { useDb } from '@/stores/db'
import { LIMITS } from '@/data/masters'
import { now } from '@/utils/format'
import { createUserMgmt, UserError } from '@mh/core-ui/users/service.js'
import { bridge } from './bridge'
import { notify } from './notify'
import { approvalChain } from './access'
import { releaseToPool, clearWindows } from './lifecycle'
import { isRegistrationPending } from './family'

const db = () => useDb()

/** What each person holds on THIS website, in one pass over the records. ids = list of people, or null for everyone. */
function holdings(ids) {
  const s = db(); const want = ids ? new Set(ids) : null
  const out = {}
  const g = (id) => out[id] || (out[id] = { prospects: 0, leads: 0, pl: 0, poolBatch: 0, pendingReg: 0, tasks: 0, approvals: 0, codes: [], tracks: [], hosted: [], queue: 0 })
  for (const u of s.users) if (!want || want.has(u.id)) g(u.id)
  for (const c of s.clients) {
    if (c.assignedTo && out[c.assignedTo] && (c.stage === 'Prospect' || c.stage === 'Lead')) {
      const h = out[c.assignedTo]; if (c.stage === 'Prospect') h.prospects++; else h.leads++; h.pl++
      if (isRegistrationPending(c)) h.pendingReg++
    } else if (c.stage === 'Pool' && c.batchOf && out[c.batchOf]) out[c.batchOf].poolBatch++
  }
  for (const t of s.tasks || []) if (out[t.assignedTo] && ['To-Do', 'In Progress'].includes(t.status)) out[t.assignedTo].tasks++
  for (const a of s.approvals || []) if (a.status === 'Pending') for (const id of approvalChain(a.requestedBy)) if (out[id]) out[id].approvals++
  for (const t of s.lndTracks || []) if (out[t.owner] && t.status !== 'Archived') out[t.owner].tracks.push({ id: t.id, title: t.title })
  return out
}

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

/**
 * Moves this website's part of a handover (B2B_09 §13.6) and returns a function that puts everything back.
 * plan = { prospects:[{userId|null,count}], leads:[...], releaseBatch, tracks:{id:userId}, expect:{prospects,leads,poolBatch} }
 * Throws UserError, with nothing moved, when anything no longer fits.
 */
function applyPart(plan, ctx) {
  const s = db(); const from = ctx.fromId
  const cur = holdings([from])[from]
  const was = []
  if (plan.expect) {
    if (cur.prospects !== plan.expect.prospects) was.push(`Prospects ${cur.prospects} (was ${plan.expect.prospects})`)
    if (cur.leads !== plan.expect.leads) was.push(`Leads ${cur.leads} (was ${plan.expect.leads})`)
  }
  if (was.length) throw new UserError(`Holdings changed: ${was.join(', ')}.`)
  if (cur.pendingReg) throw new UserError(`${cur.pendingReg} records are awaiting registration.`)
  // receivers must still be able to take them, and nobody may go above the limit (PL-003)
  const add = {}
  for (const k of ['prospects', 'leads']) for (const r of plan[k] || []) if (r.userId) {
    const u = s.userById(r.userId); if (!u || !u.active) throw new UserError('A receiver is no longer Active.')
    add[r.userId] = (add[r.userId] || 0) + r.count
  }
  for (const [uid, n] of Object.entries(add)) { const have = holdings([uid])[uid].pl; if (have + n > LIMITS.PL_LIMIT) throw new UserError(`${s.userById(uid).name} would exceed the ${LIMITS.PL_LIMIT} Prospect and Lead limit.`) }
  for (const [tid, uid] of Object.entries(plan.tracks || {})) { const u = s.userById(uid); if (!u || !u.active) throw new UserError('A new track owner is no longer Active.') }

  const snap = new Map() // record -> its JSON before the move
  const keep = (c) => { if (!snap.has(c)) snap.set(c, JSON.stringify(c)) }
  const actBefore = s.activities.length
  const trackBefore = new Map(); const summary = {}
  let tr = null; let added = null
  const bump = (u, k, n = 1) => { summary[u] = summary[u] || { userId: u, prospects: 0, leads: 0 }; summary[u][k] += n }
  try {
    for (const [k, stage] of [['prospects', 'Prospect'], ['leads', 'Lead']]) {
      const pool = shuffle(s.clients.filter((c) => c.assignedTo === from && c.stage === stage)) // picked at random, as in RM Mapping (MAP-002)
      for (const r of plan[k] || []) for (let i = 0; i < r.count; i++) {
        const c = pool.pop(); if (!c) throw new UserError('Holdings changed while moving.')
        keep(c)
        if (r.userId) { c.assignedTo = r.userId; c.takeoverDate = now(); clearWindows(c); s.addActivity(c.id, 'owner', `Handed over from ${s.userById(from).name} to ${s.userById(r.userId).name} (${ctx.kind || 'handover'} ${ctx.handoverId})`); bump(r.userId, k) }
        else releaseToPool(c, 'Deactivation handover') // PL-009: owner cleared, fresh view; not counted as a release for A5
      }
    }
    if (plan.releaseBatch) for (const c of s.clients) if (c.stage === 'Pool' && c.batchOf === from) { keep(c); c.batchOf = null }
    for (const [tid, uid] of Object.entries(plan.tracks || {})) { const t = (s.lndTracks || []).find((x) => x.id === tid); if (t) { trackBefore.set(t, t.owner); t.owner = uid } }
  } catch (e) { rollback(); throw e instanceof UserError ? e : new UserError(String(e?.message || e)) }
  tr = { id: s.nextId('TR'), at: now(), from, to: Object.values(summary), movedBy: ctx.byId, kind: ctx.kind, handoverId: ctx.handoverId }
  if (tr.to.length) s.transfers.unshift(tr)
  added = new Set(s.activities.slice(actBefore).map((a) => a.id))
  return rollback
  function rollback() {
    for (const [c, json] of snap) { const o = JSON.parse(json); for (const k of Object.keys(c)) if (!(k in o)) delete c[k]; Object.assign(c, o) }
    for (const [t, owner] of trackBefore) t.owner = owner
    const ids = added || new Set(s.activities.slice(actBefore).map((a) => a.id))
    for (let i = s.activities.length - 1; i >= 0; i--) if (ids.has(s.activities[i].id)) s.activities.splice(i, 1)
    if (tr) { const i = s.transfers.indexOf(tr); if (i >= 0) s.transfers.splice(i, 1) }
  }
}

export const um = createUserMgmt({
  db, site: 'Unregistered', bridge, notify, now, limit: LIMITS.PL_LIMIT, holdings, apply: applyPart,
})
export { UserError }
