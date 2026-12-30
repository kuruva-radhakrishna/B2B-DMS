// node scripts/check-small-saves.mjs - round-trip check of the small saves (28 Dec 2026): random edits to a state are
// turned into ops by the website code (packages/core-ui/src/sync.js) and applied by the server code
// (services/lib/state-server.mjs) and by another tab's code; all three must end with exactly the edited state.
import { __smallSaves as S } from '../packages/core-ui/src/sync.js'
import { applyStateOps } from '../services/lib/state-server.mjs'

let seed = 7
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
const recId = (r) => (r && typeof r === 'object' && !Array.isArray(r) ? (r.id ?? r.key ?? r.userId ?? null) : null)
// the website's snapshot of a plain state (same shape as the tracker's)
function snap(state) {
  const out = new Map()
  for (const [k, v] of Object.entries(state)) {
    if (Array.isArray(v)) out.set(k, { list: true, texts: v.map((r) => JSON.stringify(r) ?? 'null'), ids: v.map((r) => (r && typeof r === 'object' ? recId(r) : null)) })
    else { const t = JSON.stringify(v); if (t !== undefined) out.set(k, { list: false, text: t }) }
  }
  return out
}
const clone = (x) => JSON.parse(JSON.stringify(x))
let nextId = 1000
function makeState() {
  const mk = (p, n) => Array.from({ length: n }, (_, i) => ({ id: `${p}-${i}`, n: i, tag: 'x', nested: { a: i % 3 } }))
  return { clients: mk('C', 60), calls: mk('K', 40), jobs: Array.from({ length: 10 }, (_, i) => ({ key: `j${i}`, at: i })), seq: 5, settings: { a: 1, b: [1, 2] }, strings: ['a', 'b'], empty: [] }
}
function mutate(s) {
  const lists = ['clients', 'calls', 'jobs']
  const steps = 1 + rnd(6)
  for (let t = 0; t < steps; t++) {
    const k = lists[rnd(3)]; const L = s[k]
    switch (rnd(11)) {
      case 0: if (L.length) L[rnd(L.length)].tag = `e${rnd(99)}`; break // edit
      case 1: L.push({ id: `N-${nextId++}`, n: 0 }); break // append
      case 2: L.unshift({ id: `N-${nextId++}`, n: 1 }); break // prepend
      case 3: L.splice(rnd(L.length + 1), 0, { id: `N-${nextId++}`, n: 2 }); break // insert in the middle
      case 4: if (L.length) L.splice(rnd(L.length), 1); break // remove
      case 5: L.sort(() => (rnd(2) ? 1 : -1)); break // re-sort in place
      case 6: s.seq++; break
      case 7: s.settings = { ...s.settings, c: rnd(9) }; break
      case 8: if (s.added) delete s.added; else s.added = [{ id: 'A1' }]; break // a key added or removed
      case 9: if (L.length) delete L[rnd(L.length)].nested; break // a field removed from a record
      case 10: s.strings.push('z'); break // a list without ids
    }
  }
}
const tabWithEmpty = (base, ops) => { const t = clone(base); S.applyOpsLive(t, ops, []); return t }
let n = 0; let small = 0
for (let round = 0; round < 3000; round++) {
  const base = makeState(); for (let w = rnd(3); w > 0; w--) mutate(base)
  const cur = clone(base); mutate(cur)
  const body = S.opsBody(snap(base), snap(cur))
  if (!body) { if (JSON.stringify(base) !== JSON.stringify(cur)) throw new Error('missed a change'); continue }
  const ops = JSON.parse(`{${body}}`)
  if (!Object.values(ops).some((o) => 'set' in o)) small++
  const server = applyStateOps(clone(base), ops)
  const tab = clone(base); S.applyOpsLive(tab, ops, [])
  // a list removed by another tab stays here, empty (the screens expect it; a full reload does the same)
  for (const [k, o] of Object.entries(ops)) if (o.del && Array.isArray(tab[k]) && !tab[k].length) delete tab[k]
  const want = S.textOf(snap(cur))
  // the catch-up's idea of what the server now holds must equal the tab's data after applying the same patch
  const viaSnap = S.textOf(S.applyOpsSnap(snap(base), ops)); const viaTab = S.textOf(snap(tabWithEmpty(base, ops)))
  if (viaSnap !== viaTab) { console.error('SNAPSHOT MISMATCH\nsnap', viaSnap, '\ntab ', viaTab, '\nops ', body); process.exit(1) }
  for (const [who, got] of [['server', server], ['other tab', tab]]) {
    // key order may differ for added keys: compare key by key
    const a = snap(got); const b = snap(cur)
    if (a.size !== b.size || [...b].some(([k, e]) => S.textOf(new Map([[k, e]])) !== S.textOf(new Map([[k, a.get(k) || { list: false, text: 'MISSING' }]])))) {
      console.error('MISMATCH', who, '\nbase', JSON.stringify(base), '\ncur ', want, '\ngot ', JSON.stringify(got), '\nops ', body)
      process.exit(1)
    }
  }
  n++
}
console.log(`small saves: ${n} random edits round-tripped (${small} without sending a whole list), server and other tab agree`)
