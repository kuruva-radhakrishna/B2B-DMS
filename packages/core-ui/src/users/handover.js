// Deactivation handover: allocation planning and checks (B2B_09 §13). Pure functions.
// totals = { prospects: n, leads: n, codes: [{ code, bas, new, active, inactive }] }
// plan   = { prospects: [{ userId|null, count }], leads: [...], codes: { [code]: userId } }   (userId null = back to the Pool)

export const MODES = [
  { key: 'one', label: 'All to one' },
  { key: 'split', label: 'Split evenly' },
  { key: 'type', label: 'By record type' },
  { key: 'custom', label: 'Custom' },
]
export const POOL = null

const rows = (list) => list.filter((r) => Number(r.count) > 0).map((r) => ({ userId: r.userId === undefined ? '' : r.userId, count: Number(r.count) })) // null = Return to Pool; '' = not chosen yet

/** Splits n as evenly as possible; the remainder goes one by one in the order listed. */
export function splitEvenly(n, receivers) {
  if (!receivers.length) return []
  const base = Math.floor(n / receivers.length); let rest = n - base * receivers.length
  return receivers.map((userId) => ({ userId, count: base + (rest-- > 0 ? 1 : 0) }))
}
/** Book Codes go whole, largest first, each to the receiver with the fewest BAs so far (`have` = BAs each already holds). */
export function splitCodes(codes, receivers, have = {}) {
  const so = Object.fromEntries(receivers.map((r) => [r, Number(have[r] || 0)])); const out = {}
  for (const c of [...codes].sort((a, b) => b.bas - a.bas || a.code.localeCompare(b.code))) {
    const to = receivers.reduce((best, r) => (so[r] < so[best] ? r : best), receivers[0])
    out[c.code] = to; so[to] += c.bas
  }
  return out
}

/** Builds the plan for a mode. `o`: { one, receivers, type: { prospects, leads, codes: {code: id} }, custom: { prospects: [...], leads: [...], codes: {...} }, have } */
export function buildPlan(mode, totals, o = {}) {
  const codeIds = totals.codes.map((c) => c.code)
  if (mode === 'one') {
    return { prospects: rows([{ userId: o.one, count: totals.prospects }]), leads: rows([{ userId: o.one, count: totals.leads }]), codes: Object.fromEntries(codeIds.map((c) => [c, o.one])) }
  }
  if (mode === 'split') {
    const r = o.receivers || []
    return { prospects: rows(splitEvenly(totals.prospects, r)), leads: rows(splitEvenly(totals.leads, r)), codes: r.length ? splitCodes(totals.codes, r, o.have) : {} }
  }
  if (mode === 'type') {
    const t = o.type || {}
    return { prospects: rows([{ userId: t.prospects, count: totals.prospects }]), leads: rows([{ userId: t.leads, count: totals.leads }]), codes: { ...(t.codes || {}) } }
  }
  const c = o.custom || {}
  return { prospects: rows(c.prospects || []), leads: rows(c.leads || []), codes: { ...(c.codes || {}) } }
}

/** '' when everything is allocated exactly (nothing may stay with the person), else the reason. A row with no receiver and
 *  not "Return to Pool" counts as unallocated: those rows carry userId undefined, so they are refused here. */
export function planError(totals, plan, fromId) {
  for (const [k, name] of [['prospects', 'Prospects'], ['leads', 'Leads']]) {
    const bad = plan[k].find((r) => r.userId === undefined || r.userId === '' || r.userId === fromId)
    if (bad) return `Choose a receiver for every ${name} row.`
    const sum = plan[k].reduce((s, r) => s + r.count, 0)
    if (sum !== totals[k]) return `${name}: ${sum} allocated of ${totals[k]}. Everything must be allocated.`
  }
  for (const c of totals.codes) if (!plan.codes[c.code] || plan.codes[c.code] === fromId) return `Choose a receiver for Book Code ${c.code}.`
  return ''
}
/** Receivers that would go above the limit, with before and after: [{ userId, before, after }] (PL-003). */
export function overLimit(plan, plCountOf, limit) {
  const add = {}
  for (const k of ['prospects', 'leads']) for (const r of plan[k]) if (r.userId) add[r.userId] = (add[r.userId] || 0) + r.count
  return Object.entries(add).map(([userId, n]) => ({ userId, before: plCountOf(userId), after: plCountOf(userId) + n })).filter((x) => x.after > limit)
}
/** Per receiver, what they get: { userId: { prospects, leads, bas, codes: [] } }. */
export function impact(totals, plan) {
  const m = {}; const g = (u) => (m[u] ||= { prospects: 0, leads: 0, bas: 0, codes: [] })
  for (const r of plan.prospects) if (r.userId) g(r.userId).prospects += r.count
  for (const r of plan.leads) if (r.userId) g(r.userId).leads += r.count
  for (const [code, u] of Object.entries(plan.codes)) if (u) { const x = g(u); x.codes.push(code); x.bas += totals.codes.find((c) => c.code === code)?.bas || 0 }
  return m
}
export const toPool = (plan) => ({ prospects: plan.prospects.filter((r) => !r.userId).reduce((s, r) => s + r.count, 0), leads: plan.leads.filter((r) => !r.userId).reduce((s, r) => s + r.count, 0) })
