// Server-state sync client (shared CODE; each website talks only to its OWN /api through its own Vite proxy).
// - load:   GET /api/state on start; if the database is empty, the website writes its fresh seed (first writer wins)
// - save:   debounced PATCH /api/state (only what changed) with an optimistic version; 409 = someone else saved first -> merge
// - poll:   GET /api/state/version every 3 s; when it changed and this tab has no unsaved edits, GET /api/state/changes
//           and apply just those (a full reload only when the server no longer has them)
// Per-tab overlays (signed-in user, active call, ...) are never sent to the server.
// "Unsaved" is decided by comparing with the last copy loaded from / saved to the server, so no change can slip
// through between a reload and the next edit. The copy is built record by record (see tracker below).
import { nextTick, watch, effectScope, toRaw, ref } from 'vue'

const json = async (r) => { try { return await r.json() } catch { return null } }
/** gzip a large save in the browser (native CompressionStream); null where there is none, and the text is sent as it is.
 *  Not in the GitHub Pages demo (window.__DMS_APP__ is set there): its services run in this browser and have no zlib. */
async function gzipText(text) {
  if (typeof CompressionStream === 'undefined' || text.length < 256 * 1024) return null
  if (typeof window !== 'undefined' && window.__DMS_APP__) return null
  try { return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer() } catch { return null }
}
/** PUT the state, gzipped when it is large (tens of MB with the generated B2B seed). */
async function putState(text, method = 'PUT') {
  const packed = await gzipText(text)
  return fetch('/api/state', { method, headers: { 'content-type': 'application/json', ...(packed ? { 'content-encoding': 'gzip' } : {}) }, body: packed || text })
}
/** PATCH: only what changed (see opsBody). */
const patchState = (text) => putState(text, 'PATCH')

/** Goes up by one on every change to the shared data (any record, any list). A page that reads the plain data
 *  for speed (the dashboard) reads this to know when to work its figures out again. */
export const dataVersion = ref(0)

export async function bootState(freshState) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch('/api/state', { cache: 'no-store' })
    if (!r.ok) throw new Error(`The website's server did not answer (${r.status}). Is "npm run dev:all" running?`)
    const { version, state } = await r.json()
    if (state) return { version, state }
    const seed = freshState()
    const put = await fetch('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version, state: seed, savedBy: 'seed' }) })
    if (put.ok) return { version: (await put.json()).version, state: seed }
    // 409: another browser seeded at the same moment - load theirs
  }
  throw new Error('Could not load the database.')
}

/**
 * Change tracking and text for the whole state, record by record (25 Nov 2026, demo data at real volume: one watcher
 * on the whole state re-read all of it, and the whole state was turned into text again, on every edit and poll).
 * - every record (object) in a top-level list has its own watcher; an edit re-reads only that record and drops only
 *   its cached text (synchronously, so a save right after an edit always has it).
 * - lists are re-checked once per tick for records added or removed; other top-level values are watched whole.
 * - text() gives the same JSON as JSON.stringify(state without the local keys), built from the current lists, using
 *   cached text only for records whose watcher exists (a record added a moment ago is always written fresh).
 * - the record watchers are set up in small slices in the background, so the website opens without waiting for tens
 *   of thousands of them. Until all are set up, a check every 2 s compares the data with the last copy, so an edit to
 *   a record not watched yet is still saved.
 */
function tracker(store, localKeys, onChange) {
  const scope = effectScope(true)
  const isRec = (x) => x !== null && typeof x === 'object'
  const recText = new WeakMap() // plain record -> its JSON text
  const recStop = new Map() // plain record -> stop its watcher
  const members = new Map() // list key -> Set of its plain records
  const keyText = new Map() // top-level non-list key -> JSON text
  const keyStop = new Map() // top-level key -> stop its watcher

  // ---- record watchers, set up in the background
  const pending = [] // { k, raw, i }: a list whose records from position i still need a watcher
  let pumping = false
  let safety = null; let seen = null
  const BIG = 200 // more records than this waiting: keep the 2 s safety check running until they are watched
  // Not in `scope` (31 Dec 2026): Vue takes a stopped watcher out of its scope's list with a search, so with 60,000 records a
  // full reload (every transact: a new meeting, a registration) froze the page for about 50 s. Called from a timer (step),
  // so no other scope is active; each is stopped by its own handle (recStop).
  function watchRecord(r, proxy) { recStop.set(r, watch(proxy, () => { recText.delete(r); onChange() }, { deep: true, flush: 'sync' })) }
  function step() {
    const end = performance.now() + 25
    while (pending.length && performance.now() < end) {
      const job = pending[0]; const list = store.$state[job.k]; const raw = toRaw(list)
      if (raw !== job.raw) { pending.shift(); continue } // the list was replaced; its new contents have their own job
      for (; job.i < raw.length && performance.now() < end; job.i++) { const r = raw[job.i]; if (isRec(r) && !recStop.has(r)) watchRecord(r, list[job.i]) }
      if (job.i >= raw.length) pending.shift()
    }
    if (pending.length) setTimeout(step, 0)
    else { pumping = false; clearInterval(safety); safety = null }
  }
  function queue(k, raw, missing) {
    if (!missing) return
    pending.push({ k, raw, i: 0 })
    if (missing > BIG && !safety) {
      seen = null // set by the next text() (at start: the copy the server holds)
      safety = setInterval(() => { const t = text(); if (t !== seen) { seen = t; onChange() } }, 2000)
    }
    if (!pumping) { pumping = true; setTimeout(step, 0) }
  }

  function reconcile(k) {
    const list = store.$state[k]; const now = new Set(); let missing = 0
    const raw = Array.isArray(list) ? toRaw(list) : null
    if (raw) for (const r of raw) if (isRec(r)) { now.add(r); if (!recStop.has(r)) missing++ }
    const before = members.get(k) || new Set(); members.set(k, now)
    for (const r of before) if (!now.has(r) && ![...members.values()].some((m) => m.has(r))) { recStop.get(r)?.(); recStop.delete(r); recText.delete(r) }
    if (raw) queue(k, raw, missing)
  }
  function unwatchKey(k) { keyStop.get(k)?.(); keyStop.delete(k); keyText.delete(k); if (members.has(k)) { members.set(k, new Set()); reconcile(k); members.delete(k) } }
  function watchKey(k) {
    if (Array.isArray(toRaw(store.$state)[k])) {
      keyStop.set(k, scope.run(() => watch(() => store.$state[k], () => { reconcile(k); onChange() }, { deep: 1 })))
      reconcile(k)
    } else {
      keyStop.set(k, scope.run(() => watch(() => store.$state[k], () => { keyText.delete(k); onChange() }, { deep: true, flush: 'sync' })))
    }
  }
  function syncKeys() {
    const raw = toRaw(store.$state); const keys = Object.keys(raw).filter((k) => !localKeys.includes(k))
    for (const k of [...keyStop.keys()]) if (!keys.includes(k) || members.has(k) !== Array.isArray(raw[k])) unwatchKey(k)
    for (const k of keys) if (!keyStop.has(k)) watchKey(k)
  }
  // top-level keys added, removed, or a list replaced by something else (a reload from the server can do that)
  scope.run(() => watch(() => Object.keys(store.$state).map((k) => `${k}:${Array.isArray(store.$state[k])}`).join(','), () => { syncKeys(); onChange() }))

  /**
   * The state as text, record by record, without joining it: Map key -> { list: true, texts, ids } | { list: false, text }.
   * Cheap (cached record texts are reused), so it is also what "unsaved" and the small saves compare (see opsBody).
   */
  function snapshot() {
    const raw = toRaw(store.$state); const out = new Map()
    for (const k of Object.keys(raw)) {
      if (localKeys.includes(k)) continue
      const v = raw[k]
      if (Array.isArray(v)) {
        const n = v.length; const texts = new Array(n); const ids = new Array(n)
        for (let i = 0; i < n; i++) {
          const r = v[i]
          if (!isRec(r)) { const x = JSON.stringify(r); texts[i] = x === undefined ? 'null' : x; ids[i] = null; continue }
          let x = recText.get(r)
          if (x === undefined) { x = JSON.stringify(r); if (recStop.has(r)) recText.set(r, x) }
          texts[i] = x; ids[i] = recId(r)
        }
        out.set(k, { list: true, texts, ids })
      } else {
        let t = keyText.get(k)
        if (t === undefined) { t = JSON.stringify(v); if (t !== undefined && keyStop.has(k)) keyText.set(k, t) }
        if (t !== undefined) out.set(k, { list: false, text: t })
      }
    }
    return out
  }
  function text() {
    const out = textOf(snapshot())
    if (safety && seen === null) seen = out
    return out
  }
  syncKeys()
  return { text, snapshot }
}

// ---------------------------------------------------------------- small saves (28 Dec 2026, speed)
// With the generated B2B seed the state is tens of MB. Sending all of it on every edit (and making every other tab load
// all of it again) made the websites slow, so a save now sends only what changed since the copy the server holds
// (PATCH /api/state, services/lib/state-server.mjs), and other tabs fetch only those changes (GET /api/state/changes).
// Anything the small form cannot describe (a list re-sorted in place, records without an id) goes as that whole list.
/** The JSON text of a snapshot: the same text JSON.stringify gives for the state without the local keys. */
function textOf(snap) {
  const parts = []
  for (const [k, e] of snap) parts.push(`${JSON.stringify(k)}:${e.list ? `[${e.texts.join(',')}]` : e.text}`)
  return `{${parts.join(',')}}`
}
const FULL = 'full'
/** null = the list did not change; FULL = send it whole; else { rm: [ids], ins: [positions in c], up: [positions in c] } */
function listOps(b, c) {
  if (b.texts.length === c.texts.length) {
    let same = true
    for (let i = 0; i < c.texts.length; i++) if (b.texts[i] !== c.texts[i]) { same = false; break }
    if (same) return null
  }
  const at = new Map()
  for (let i = 0; i < b.ids.length; i++) { const id = b.ids[i]; if (id == null || at.has(id)) return FULL; at.set(id, i) }
  const now = new Set()
  for (const id of c.ids) { if (id == null || now.has(id)) return FULL; now.add(id) }
  const rm = b.ids.filter((id) => !now.has(id)); const ins = []; const up = []
  let last = -1
  for (let i = 0; i < c.ids.length; i++) {
    const j = at.get(c.ids[i])
    if (j === undefined) { ins.push(i); continue }
    if (j < last) return FULL // records moved (a sort in place): the small form keeps the order, so send the list whole
    last = j
    if (c.texts[i] !== b.texts[j]) up.push(i)
  }
  if (c.texts.length > 50 && ins.length + up.length > c.texts.length / 2) return FULL
  return { rm, ins, up }
}
/** The "ops" body of a small save from snapshot `base` to snapshot `cur`, as JSON text; '' when nothing changed. */
function opsBody(base, cur) {
  const parts = []
  for (const k of base.keys()) if (!cur.has(k)) parts.push(`${JSON.stringify(k)}:{"del":1}`)
  for (const [k, c] of cur) {
    const b = base.get(k); const K = JSON.stringify(k)
    const whole = () => parts.push(`${K}:{"set":${c.list ? `[${c.texts.join(',')}]` : c.text}}`)
    if (!b || b.list !== c.list) { whole(); continue }
    if (!c.list) { if (b.text !== c.text) whole(); continue }
    const o = listOps(b, c)
    if (o === null) continue
    if (o === FULL) { whole(); continue }
    parts.push(`${K}:{"list":{"len":${c.texts.length},"rm":${JSON.stringify(o.rm)},"up":[${o.up.map((i) => c.texts[i]).join(',')}],"ins":[${o.ins.map((i) => `[${i},${c.texts[i]}]`).join(',')}]}}`)
  }
  return parts.join(',')
}
/** Applies another tab's small saves to this tab's store, in place (open screens keep their record objects). */
function applyOpsLive(s, ops, localKeys) {
  for (const [k, op] of Object.entries(ops || {})) {
    if (localKeys.includes(k)) continue
    if (op.del) { if (Array.isArray(s[k])) s[k] = []; else delete s[k]; continue }
    if ('set' in op) { s[k] = op.set; continue }
    const L = op.list; const list = s[k]
    if (!L || !Array.isArray(list)) throw new Error('PATCH_MISMATCH')
    if (L.rm?.length) {
      const rm = new Set(L.rm); const raw = toRaw(list)
      if (L.rm.length > 50) s[k] = raw.filter((r) => !rm.has(recId(r)))
      else for (let i = raw.length - 1; i >= 0; i--) if (rm.has(recId(raw[i]))) list.splice(i, 1)
    }
    const cur = s[k]
    if (L.up?.length) {
      const raw = toRaw(cur); const at = new Map(raw.map((r, i) => [recId(r), i]))
      for (const r of L.up) {
        const i = at.get(recId(r)); if (i === undefined) throw new Error('PATCH_MISMATCH')
        const o = cur[i]
        if (o && typeof o === 'object' && !Array.isArray(o)) { for (const x of Object.keys(toRaw(o))) if (!(x in r)) delete o[x]; Object.assign(o, r) } else cur[i] = r
      }
    }
    for (const [i, r] of L.ins || []) cur.splice(i, 0, r)
    if (cur.length !== L.len) throw new Error('PATCH_MISMATCH')
  }
}
/** The snapshot the server holds after `ops` (another tab's small save) is applied to snapshot `snap`. */
function applyOpsSnap(snap, ops) {
  const out = new Map(snap)
  const idOf = (r) => (r !== null && typeof r === 'object' ? recId(r) : null)
  const str = (r) => { const x = JSON.stringify(r); return x === undefined ? 'null' : x }
  for (const [k, op] of Object.entries(ops || {})) {
    const e = out.get(k)
    if (op.del) { if (e?.list) out.set(k, { list: true, texts: [], ids: [] }); else out.delete(k); continue } // as applyOpsLive: a list stays, empty
    if ('set' in op) { const v = op.set; out.set(k, Array.isArray(v) ? { list: true, texts: v.map(str), ids: v.map(idOf) } : { list: false, text: JSON.stringify(v) }); continue }
    const L = op.list; if (!L || !e?.list) throw new Error('PATCH_MISMATCH')
    let texts = e.texts.slice(); let ids = e.ids.slice()
    if (L.rm?.length) { const rm = new Set(L.rm); const keep = ids.map((id) => !rm.has(id)); texts = texts.filter((_, i) => keep[i]); ids = ids.filter((_, i) => keep[i]) }
    if (L.up?.length) { const at = new Map(ids.map((id, i) => [id, i])); for (const r of L.up) { const i = at.get(recId(r)); if (i === undefined) throw new Error('PATCH_MISMATCH'); texts[i] = str(r) } }
    for (const [i, r] of L.ins || []) { texts.splice(i, 0, str(r)); ids.splice(i, 0, idOf(r)) }
    if (texts.length !== L.len) throw new Error('PATCH_MISMATCH')
    out.set(k, { list: true, texts, ids })
  }
  return out
}
/** What this tab changed since `base`: Map key -> true (the whole key) | Set of record ids. */
function touched(base, cur) {
  const out = new Map()
  for (const k of base.keys()) if (!cur.has(k)) out.set(k, true)
  for (const [k, c] of cur) {
    const b = base.get(k)
    if (!b || b.list !== c.list || !c.list) { if (!b || b.list !== c.list || b.text !== c.text) out.set(k, true); continue }
    const o = listOps(b, c)
    if (o === null) continue
    if (o === FULL) { out.set(k, true); continue }
    out.set(k, new Set([...o.rm, ...o.ins.map((i) => c.ids[i]), ...o.up.map((i) => c.ids[i])]))
  }
  return out
}
/** true when another tab's patches touch something this tab changed too */
function clashes(mine, patches) {
  for (const ops of patches) for (const [k, op] of Object.entries(ops || {})) {
    const m = mine.get(k); if (!m) continue
    if (m === true || !op.list) return true
    for (const id of [...(op.list.rm || []), ...(op.list.up || []).map(recId), ...(op.list.ins || []).map(([, r]) => recId(r))]) if (m.has(id)) return true
  }
  return false
}
/** for the round-trip check (scripts/check-small-saves.mjs) */
export const __smallSaves = { opsBody, textOf, applyOpsLive, applyOpsSnap }
/**
 * A snapshot (same shape as the tracker's) of a plain state object, before the store touches it. main.js takes it from
 * the server copy, so whatever the store changes while it starts (defaults it adds, old data it cleans up) counts as
 * unsaved and goes out with the first save (29 Dec 2026: a removed "no meet invitations" tick came back after a reload).
 */
export function snapshotOf(state, localKeys = []) {
  const out = new Map()
  for (const k of Object.keys(state || {})) {
    if (localKeys.includes(k)) continue
    const v = state[k]
    if (Array.isArray(v)) {
      out.set(k, { list: true, texts: v.map((r) => { const x = JSON.stringify(r); return x === undefined ? 'null' : x }), ids: v.map((r) => (r !== null && typeof r === 'object' ? recId(r) : null)) })
    } else { const t = JSON.stringify(v); if (t !== undefined) out.set(k, { list: false, text: t }) }
  }
  return out
}
/** true when the two snapshots hold different data */
function differs(a, b) {
  if (a.size !== b.size) return true
  for (const [k, x] of a) {
    const y = b.get(k); if (!y || x.list !== y.list) return true
    if (!x.list) { if (x.text !== y.text) return true; continue }
    if (x.texts.length !== y.texts.length) return true
    for (let i = 0; i < x.texts.length; i++) if (x.texts[i] !== y.texts[i]) return true
  }
  return false
}

// ---------------------------------------------------------------- merging a save that lost the race (V3 QA, risk R5)
// Two tabs (or two users) that save at nearly the same moment: the second gets 409. Before, it reloaded and its own
// change was dropped (a meeting, a registration, a draft). Now it merges: every record this tab changed, added or
// removed since its last save is applied onto the newer server copy, record by record (top-level lists are matched by
// id); everything else comes from the server. New records that took the same id on both sides (one shared counter)
// get a new id in this tab, and every reference to the old id in this tab's data follows.
const recId = (r) => (r && typeof r === 'object' && !Array.isArray(r) ? (r.id ?? r.key ?? r.userId ?? null) : null)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const listable = (...ls) => ls.every((l) => Array.isArray(l) && l.every((r) => recId(r) != null))
function renumber(mine, base, theirs) {
  const baseIds = new Set(); const theirAdded = new Set(); const map = new Map()
  for (const [k, v] of Object.entries(base || {})) if (Array.isArray(v)) for (const r of v) { const i = recId(r); if (i != null) baseIds.add(`${k}|${i}`) }
  for (const [k, v] of Object.entries(theirs || {})) if (Array.isArray(v)) for (const r of v) { const i = recId(r); if (i != null && !baseIds.has(`${k}|${i}`)) theirAdded.add(`${k}|${i}`) }
  let seq = Math.max(Number(mine.seq) || 0, Number(theirs.seq) || 0)
  for (const [k, v] of Object.entries(mine)) if (Array.isArray(v)) for (const r of v) {
    const i = r && typeof r === 'object' ? r.id : null
    if (typeof i !== 'string' || baseIds.has(`${k}|${i}`) || !theirAdded.has(`${k}|${i}`)) continue
    const m = /^(.*?)(\d+)$/.exec(i); if (!m) continue
    seq++; map.set(i, `${m[1]}${String(seq).padStart(m[2].length, '0')}`) // EV-1004, PBA101004
  }
  if (!map.size) return { state: mine, seq }
  const walk = (x) => (typeof x === 'string' ? (map.get(x) ?? x) : Array.isArray(x) ? x.map(walk) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([a, b]) => [a, walk(b)])) : x)
  return { state: walk(mine), seq }
}
/**
 * Background jobs run in every open tab and write a "done" mark (meetJobsDone) or a notification / an automatic message
 * once. When both sides did the same job, merging would do it twice (two notifications, two WhatsApp messages to a client):
 * such a save is not merged; the tab reloads as before and the job's work stays done once.
 */
function sameJobOnBothSides(base, mine, theirs) {
  const added = (side, k, sig) => { const b = new Set((base?.[k] || []).map(recId)); return new Set((side?.[k] || []).filter((r) => !b.has(recId(r))).map(sig).filter(Boolean)) }
  const both = (k, sig) => { const m = added(mine, k, sig); if (!m.size) return false; for (const x of added(theirs, k, sig)) if (m.has(x)) return true; return false }
  return both('meetJobsDone', (r) => r.key) || both('notifications', (r) => `${r.to}|${r.code}|${r.text}`)
    || both('wa', (r) => (r.auto ? `${r.meetInviteId}|${r.template}` : null)) || both('emails', (r) => (r.auto ? `${r.meetInviteId}|${r.template}` : null))
}
export function mergeStates(base, mineIn, theirs) {
  if (sameJobOnBothSides(base, mineIn, theirs)) throw new Error('SAME_JOB')
  const { state: mine, seq } = renumber(mineIn, base, theirs)
  const out = {}
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const b = base?.[k], m = mine[k], t = theirs[k]
    if (k === 'seq') { out[k] = Math.max(seq, Number(t) || 0); continue }
    if (!(k in mine)) { if (!(k in (base || {}))) out[k] = t; continue } // removed here (it was there before): stays removed
    if (!(k in theirs)) { if (!same(m, b)) out[k] = m; else if (Array.isArray(m)) out[k] = []; continue } // removed there, and not changed here (a list stays, empty: the website expects it)
    if (listable(m, t) && (b === undefined || listable(b))) {
      const bm = new Map((b || []).map((r) => [recId(r), r])); const mm = new Map(m.map((r) => [recId(r), r])); const tm = new Set(t.map(recId))
      const list = []
      for (const r of t) {
        const i = recId(r)
        const changedHere = mm.has(i) && (!bm.has(i) || !same(mm.get(i), bm.get(i)))
        const changedThere = bm.has(i) && !same(r, bm.get(i))
        if (changedHere && changedThere && !same(mm.get(i), r)) throw new Error('CONFLICT') // the same record changed on both sides: never overwrite silently (TS-22)
        if (mm.has(i)) list.push(changedHere ? mm.get(i) : r)
        else if (!bm.has(i) || changedThere) list.push(r) // new there, or changed there after this tab removed it
      }
      for (const r of m) {
        const i = recId(r)
        if (tm.has(i)) continue
        if (!bm.has(i)) list.push(r) // added here
        else if (!same(r, bm.get(i))) throw new Error('CONFLICT') // changed here, removed there
      }
      out[k] = list
    } else {
      if (!same(m, b) && !same(t, b) && !same(m, t)) throw new Error('CONFLICT') // the same setting changed on both sides
      out[k] = same(m, b) ? t : m
    }
  }
  return out
}
/** Puts a merged state into the store without replacing records that stay: open screens keep their objects. */
function patchInPlace(s, state, localKeys) {
  for (const k of Object.keys(s)) if (!localKeys.includes(k) && !(k in state)) { if (Array.isArray(s[k])) s[k] = []; else delete s[k] }
  for (const [k, v] of Object.entries(state)) {
    if (localKeys.includes(k)) continue
    const cur = s[k]
    if (Array.isArray(cur) && listable(v) && listable(cur)) {
      const byId = new Map(cur.map((r) => [recId(r), r]))
      const next = v.map((r) => { const o = byId.get(recId(r)); if (!o) return r; for (const x of Object.keys(o)) if (!(x in r)) delete o[x]; Object.assign(o, r); return o })
      cur.splice(0, cur.length, ...next)
    } else s[k] = v
  }
}

/**
 * @param store      Pinia store holding the whole website state
 * @param opts       { version, localKeys, actor: () => string, isBusy: () => bool, onConflict, onReloaded, onOffline }
 */
export function installServerSync(store, opts) {
  let version = opts.version
  let timer = null, inflight = null, offline = false
  let edits = 0 // goes up on every change; tells a catch-up that the tab was edited while it waited
  // any change: save a moment later (several quick edits become one save)
  const T = tracker(store, opts.localKeys, () => {
    edits++
    dataVersion.value++
    clearTimeout(timer)
    timer = setTimeout(() => { timer = null; flush() }, 400)
  })
  let saved = T.snapshot() // what the server holds for this version (snapshot: see tracker)
  // Lists the store adds on start (broadcast templates, L&D tracks, ... on a fresh database) are not on the server yet:
  // without this they looked saved, never reached the server, and the next full reload emptied them (QA broadcast,
  // 29 Dec 2026: "Pick an approved broadcast template" - the seeded templates were gone). opts.serverKeys: the top-level
  // keys the server copy had before the store started; any other key goes out with the first save.
  // opts.serverSnap (snapshotOf the server copy, taken before the store started) goes further: any change the store
  // made on start - a key it added or old data it cleaned up - is unsaved and goes out with the first save.
  if (opts.serverSnap instanceof Map) {
    if (differs(saved, opts.serverSnap)) { saved = opts.serverSnap; timer = setTimeout(() => { timer = null; flush() }, 400) }
  } else if (Array.isArray(opts.serverKeys)) {
    const missing = [...saved.keys()].filter((k) => !opts.serverKeys.includes(k))
    if (missing.length) { for (const k of missing) saved.delete(k); timer = setTimeout(() => { timer = null; flush() }, 400) }
  }
  const current = () => T.text()
  const savedText = () => textOf(saved)
  const unsaved = () => differs(T.snapshot(), saved)

  /**
   * Edits made in this tab after `since` was taken (while a save, merge or reload was waiting for the server) are not
   * in the server copy just put into the store: put them back on top of it (V3-15: they were silently lost). They
   * are then unsaved and go out with the next save. Returns false when they clash with the server copy (the same
   * record changed there too, or the same background job done on both sides): they are dropped, as before.
   */
  function keepLateEdits(since, latest, serverState) {
    if (latest === since) return true
    try {
      const kept = mergeStates(JSON.parse(since), JSON.parse(latest), serverState)
      store.$patch((s) => patchInPlace(s, kept, opts.localKeys))
    } catch { return false }
    clearTimeout(timer); timer = setTimeout(() => { timer = null; flush() }, 400)
    return true
  }

  async function apply(state, v, since) {
    const latest = since === undefined ? since : current() // taken just before the server copy replaces it
    const keep = Object.fromEntries(opts.localKeys.map((k) => [k, store.$state[k]]))
    store.$patch((s) => {
      for (const k of Object.keys(s)) if (!opts.localKeys.includes(k) && !(k in state)) { if (Array.isArray(s[k])) s[k] = []; else delete s[k] } // a list the server copy lacks (saved by an older writer) stays, empty
      Object.assign(s, state, keep)
    })
    version = v
    saved = T.snapshot()
    const kept = since === undefined || keepLateEdits(since, latest, state)
    await nextTick()
    return kept
  }

  /**
   * Load the server copy. Edits made in this tab after `since` (default: now) are kept on top of it; `quiet` leaves
   * telling the user to the caller. A save that lost the race passes its own text as `since`, so its changes are
   * dropped (the caller says so) but anything typed while it waited is not.
   */
  async function reload(since = current(), quiet = false) {
    const r = await fetch('/api/state', { cache: 'no-store' })
    if (!r.ok) return false
    const { version: v, state } = await r.json()
    if (!state) { location.reload(); return true } // database was reset: start again from the seed
    if (!(await apply(state, v, since)) && !quiet) opts.onConflict?.()
    return true
  }

  async function doFlush() {
    const cur = T.snapshot()
    const ops = opsBody(saved, cur)
    if (!ops) return true
    const who = JSON.stringify(opts.actor?.() || null)
    try {
      let r = await patchState(`{"version":${version},"savedBy":${who},"ops":{${ops}}}`)
      // 422: the server could not apply the small save (it should not happen): send everything, as before
      if (r.status === 422) r = await putState(`{"version":${version},"savedBy":${who},"state":${textOf(cur)}}`)
      if (r.ok) { version = (await json(r)).version; saved = cur; if (offline) { offline = false; opts.onOffline?.(false) } return true }
      if (r.status === 409) { const body = textOf(cur); if (await mergeAndSave(body)) return true; await reload(body, true); opts.onConflict?.(); return false }
      throw new Error(String(r.status))
    } catch (e) {
      if (!offline) { offline = true; opts.onOffline?.(true) }
      clearTimeout(timer); timer = setTimeout(() => { timer = null; flush() }, 3000)
      return false
    }
  }
  /** Someone saved first (409): merge this tab's changes onto their copy and save that (up to 3 tries). */
  async function mergeAndSave(body) {
    try {
      const base = JSON.parse(savedText()); const mine = JSON.parse(body)
      for (let i = 0; i < 3; i++) {
        const r = await fetch('/api/state', { cache: 'no-store' }); if (!r.ok) return false
        const { version: v, state: theirs } = await r.json(); if (!theirs) return false
        const merged = mergeStates(base, mine, theirs)
        const put = await putState(JSON.stringify({ version: v, savedBy: opts.actor?.() || null, state: merged }))
        if (put.ok) {
          const nv = (await json(put)).version
          const latest = current() // edits made while this merge waited for the server are not in `merged`
          store.$patch((s) => patchInPlace(s, merged, opts.localKeys))
          version = nv; saved = T.snapshot() // the store now holds what the server holds
          if (!keepLateEdits(body, latest, merged)) opts.onConflict?.()
          await nextTick()
          opts.onMerged?.()
          return true
        }
        if (put.status !== 409) return false
      }
    } catch { /* anything unexpected: fall back to reloading */ }
    return false
  }
  /** One save at a time; a save requested while another runs waits for it, then saves whatever is new. */
  async function flush() {
    while (inflight) await inflight
    inflight = doFlush()
    try { return await inflight } finally { inflight = null }
  }

  /**
   * Another tab saved: fetch only its changes and apply them in place. 'skip' when this tab was edited meanwhile (its
   * own save then meets the newer version and merges, as before); false when the changes are not available (the
   * server restarted, a full save or a reset happened): load everything then.
   */
  async function catchUp() {
    const from = version
    const r = await fetch(`/api/state/changes?since=${from}`, { cache: 'no-store' })
    if (!r.ok) return false
    const { version: v, patches } = await r.json()
    if (inflight || version !== from) return 'skip' // a save of this tab is on its way: it merges if it meets the newer version
    // Edits made here and not saved yet stay on top, unless they touch what the other tab changed: then this tab's own
    // save meets the newer version and merges with the conflict checks (mergeStates), as before.
    const mine = touched(saved, T.snapshot())
    if (mine.size && clashes(mine, patches)) return 'skip'
    let base
    try { base = saved; for (const ops of patches) base = applyOpsSnap(base, ops) } catch { return false }
    try { store.$patch((s) => { for (const ops of patches) applyOpsLive(s, ops, opts.localKeys) }) } catch { return false }
    version = v
    saved = base // what the server holds now; this tab's unsaved edits are the difference and go out with the next save
    await nextTick()
    return true
  }

  // Polls every 3 s now that a catch-up is small (it was 10 s when every change meant loading everything again).
  const poll = setInterval(async () => {
    if (inflight || opts.isBusy?.()) return
    try {
      const r = await fetch('/api/state/version', { cache: 'no-store' })
      if (!r.ok) return
      const { version: v } = await r.json()
      if (v !== version && !inflight) {
        const done = await catchUp().catch(() => false)
        if (done === 'skip') return
        if (!done) { if (inflight || timer || unsaved()) return; await reload() } // a full reload only with nothing unsaved (as before)
        opts.onReloaded?.()
      }
    } catch { /* server unreachable: try again next tick */ }
  }, 3000)

  return {
    /** Save now and wait; true when the server holds this tab's data. */
    async flushNow() { clearTimeout(timer); timer = null; return flush() },
    reload,
    hasUnsaved: () => !!inflight || !!timer || unsaved(),
    version: () => version,
    stop: () => clearInterval(poll),
  }
}
