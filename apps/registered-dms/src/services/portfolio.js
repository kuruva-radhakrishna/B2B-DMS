// Portfolio & Insights (PFI-001..007): the BA's business with Money Honey, read from the platform feed through this
// website's tp proxy. The feed is the ONLY source of these figures (PFI-002): never Deals, never worked out here from
// anything else. Totals and counts only, no end client anywhere (PFI-003, GEN-020). A firm with several Client IDs is
// the sum of all of them. The components only display what this file returns.
// c.aum / c.invested / c.valuesAsOf on a record are a CACHE of the feed (for the lists and dashboard), nothing else.
import { shallowRef } from 'vue'
import { tp } from '@/services/bridge'
import { useDb } from '@/stores/db'
import { transact } from '@/stores/sync'
import { LIMITS, PRODUCT_INTEREST } from '@/data/masters'
import { addMonths, remDays } from '@/services/lifecycle'
import { DAY, now, fmtDate, inr, inrShort } from '@/utils/format'

const db = () => useDb()

/** Every Client ID of the BA (a firm has one per member). */
export const cidsOf = (c) => [...new Set([c?.cid, ...(c?.members || []).map((m) => m.cid)].filter(Boolean))]

export const money = (v) => (v < 0 ? '−' : '') + (v ? inrShort(Math.abs(v)) : '₹0')
const full = (v) => (v < 0 ? '−' : '') + inr(Math.abs(v))

// ---------------------------------------------------------------- lists, dashboard: one bulk read, and the cache
export const feed = shallowRef(null) // { asOf, items: { cid: { aum, invested, netFytd } } } | null while not loaded
let inflight = null

/** The cached fields of a record as the feed has them; null when the record already agrees. */
function cacheChange(c, aum, invested, asOf) {
  if (!c.aum && !aum && c.valuesAsOf === undefined) return null // never had a figure and has none: leave it alone
  if ((c.aum || 0) === aum && (c.invested || null) === invested && c.valuesAsOf === asOf) return null
  return { aum, invested, valuesAsOf: asOf }
}
function changesFrom({ asOf, items }) {
  const out = []
  for (const c of db().clients) {
    const rows = cidsOf(c).map((id) => items[id]).filter(Boolean)
    const change = cacheChange(c, rows.reduce((t, r) => t + r.aum, 0), rows.reduce((t, r) => t + r.invested, 0) || null, asOf)
    if (change) out.push([c, change])
  }
  return out
}

/** PFI-002: read the feed and bring the cached values on the records up to date (saved only when something differs). */
export function refreshValues() {
  if (inflight) return inflight
  inflight = (async () => {
    const r = await tp('GET', '/tp/portfolio')
    if (!r.ok || !r.data?.items || !Object.keys(r.data.items).length) return false
    feed.value = r.data
    if (changesFrom(r.data).length) await transact(() => { for (const [c, change] of changesFrom(r.data)) Object.assign(c, change) })
    return true
  })().catch((e) => { console.warn('[portfolio]', e.message); return false }).finally(() => { inflight = null })
  return inflight
}

/** PFI-004: net inflow since 1 April (money in less redemptions), all the BA's Client IDs; null until the feed has loaded. */
export const netInflowOf = (c) => (feed.value ? cidsOf(c).reduce((t, id) => t + (feed.value.items[id]?.netFytd || 0), 0) : null)

// ---------------------------------------------------------------- one BA: the full business
// a firm's Client IDs are different clients, so their counts simply add up
const FLOW = ['sip', 'lumpsum', 'redemption', 'sipCount', 'sipNewCount', 'sipNew', 'lumpsumCount', 'redemptionCount', 'clients', 'newClients']
const addInto = (map, key, row, fields) => { const x = map.get(key) || map.set(key, { ...Object.fromEntries(fields.map((f) => [f, 0])), key }).get(key); for (const f of fields) x[f] += row[f] || 0; return x }
function mergeProfiles(list) {
  const ps = list.map((b) => b.profile).filter(Boolean); if (!ps.length) return null
  const out = {}
  for (const k of ['total', 'people', 'minors', 'seniors', 'nri', 'women']) out[k] = ps.reduce((t, p) => t + (p[k] || 0), 0)
  for (const k of ['holder', 'age', 'residency', 'gender', 'occupation', 'tier', 'states', 'risk', 'size', 'tenure']) {
    const rows = new Map()
    for (const p of ps) for (const r of p[k] || []) { const x = rows.get(r.label) || rows.set(r.label, { label: r.label, count: 0, aum: 0 }).get(r.label); x.count += r.count; x.aum += r.aum || 0 }
    out[k] = [...rows.values()]
  }
  // states: the biggest five, the rest together
  const st = out.states.filter((x) => x.label !== 'Other states').sort((a, b) => b.count - a.count); const other = out.states.reduce((t, x) => t + x.count, 0) - st.slice(0, 5).reduce((t, x) => t + x.count, 0)
  out.states = [...st.slice(0, 5), ...(other ? [{ label: 'Other states', count: other }] : [])]
  // concentration (percentages): from the Client ID with the most AUM (one BA = one Client ID since 29 Dec 2026)
  out.concentration = [...list].sort((a, b) => b.aum - a.aum).find((b) => b.profile?.concentration)?.profile.concentration || null
  return out
}
function merge(list) {
  const months = new Map(); const products = {}; const amcs = {}; const weeks = new Map(); const sipBook = new Map()
  const sips = { count: 0, monthly: 0, stopped30: 0, stopped30Amount: 0, monthly3mAgo: 0 }; const clients = { total: 0, active: 0, active90: 0 }; const productStats = {}; const self = { aum: 0, last: null, sips: 0 }; const dates = { newClients90: 0 }
  const style = { sipOnly: 0, lumpsumOnly: 0, both: 0, none: 0 }
  let lastTransaction = null
  for (const b of list) {
    for (const m of b.months) addInto(months, m.key, m, ['aum', ...FLOW])
    for (const w of b.weeks || []) addInto(weeks, w.start, w, FLOW).start = w.start
    for (const s of b.sipBook || []) addInto(sipBook, s.key, s, ['count', 'monthly'])
    for (const k of Object.keys(style)) style[k] += b.style?.[k] || 0
    for (const [k, v] of Object.entries(b.products)) products[k] = (products[k] || 0) + v
    for (const [k, v] of Object.entries(b.amcs)) amcs[k] = (amcs[k] || 0) + v
    for (const k of Object.keys(sips)) sips[k] += b.sips[k]
    clients.total += b.clients.total; clients.active += b.clients.active; clients.active90 += b.clients.active90 || 0
    for (const [k, d] of Object.entries(b.dates || {})) dates[k] = k === 'newClients90' ? dates[k] + d : Math.max(dates[k] || 0, d || 0) || null
    if (b.self) { self.aum += b.self.aum; self.sips += b.self.sips; if (b.self.last && b.self.last > (self.last || 0)) self.last = b.self.last }
    for (const [k, v] of Object.entries(b.productStats || {})) { const x = productStats[k] || (productStats[k] = { clients: 0, last: 0 }); x.clients += v.clients; x.last = Math.max(x.last, v.last) }
    if (b.lastTransaction && (!lastTransaction || b.lastTransaction.date > lastTransaction.date)) lastTransaction = b.lastTransaction
  }
  const firsts = list.map((b) => b.firstMonth).filter((k) => k != null); const firstTx = list.map((b) => b.firstTransaction).filter(Boolean)
  return {
    asOf: list[0].asOf, aum: list.reduce((t, b) => t + b.aum, 0), invested: list.reduce((t, b) => t + b.invested, 0),
    firstMonth: firsts.length ? Math.min(...firsts) : null, firstTransaction: firstTx.length ? Math.min(...firstTx) : null, productStats, self, dates, lastTransaction, months, products, amcs, sips, clients, daily: list.flatMap((b) => b.daily),
    weeks: [...weeks.values()].sort((a, b) => a.start - b.start), sipBook: [...sipBook.values()].sort((a, b) => a.key - b.key), style, profile: mergeProfiles(list),
  }
}

/** null = the platform could not be reached; { unknown: true } = it has none of the BA's Client IDs. */
export async function loadPortfolio(c) {
  const res = await Promise.all(cidsOf(c).map((id) => tp('GET', `/tp/portfolio/${encodeURIComponent(id)}`)))
  if (res.some((r) => !r.ok && r.status !== 404)) return null
  const found = res.filter((r) => r.ok).map((r) => r.data)
  if (!found.length) return { unknown: true }
  const p = merge(found)
  // the record's cached figures must show what this tab shows
  const rec = db().clientById(c.id); const change = rec && cacheChange(rec, p.aum, p.invested || null, p.asOf)
  if (change) Object.assign(rec, change)
  return p
}

// ---------------------------------------------------------------- figures
const monthKey = (t) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth() }
const monthLabel = (k) => new Date(Math.floor(k / 12), k % 12, 1).toLocaleString('en-GB', { month: 'short' })
const monthTitle = (k) => `${monthLabel(k)} ${Math.floor(k / 12)}`
const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
const rowOf = (p, k) => p.months.get(k) || { key: k, sip: 0, lumpsum: 0, redemption: 0, aum: 0, sipCount: 0, sipNewCount: 0, sipNew: 0, lumpsumCount: 0, redemptionCount: 0, clients: 0, newClients: 0 }
const net = (m) => m.sip + m.lumpsum - m.redemption
const sumOf = (l, f) => l.reduce((t, x) => t + f(x), 0)
const pctOf = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null)

const PRODUCTS = ['MF Equity', 'MF Debt', 'MF SIF', 'MF Gift City', 'FD', 'RBI Bond', 'Capital Gain Bond', 'NCD', 'Others'] // PFI-007
const productName = (k) => (k === 'MF Equity' ? 'MF Equity and Hybrid' : k)
const GROUPS = [['Equity & Hybrid MF', ['MF Equity']], ['Debt MF', ['MF Debt']], ['Fixed income', ['FD', 'RBI Bond', 'Capital Gain Bond', 'NCD']]] // PFI-007

/**
 * Investing cadence (30 Dec 2026): in how many of the last 12 complete months the BA's clients made a new purchase (a new
 * SIP or a lumpsum or fixed income purchase; not SIP renewals, not redemptions - the same basis as Active / Inactive).
 * 9-12 Regular, 4-8 Occasional, 1-3 Sporadic.
 */
function cadenceOf(p, cur) {
  const ms = range(cur - 12, cur - 1).map((k) => rowOf(p, k)); const n = (m) => (m.sipNewCount || 0) + m.lumpsumCount
  const months = ms.filter((m) => n(m) > 0).length
  const label = months >= 9 ? 'Regular' : months >= 4 ? 'Occasional' : months >= 1 ? 'Sporadic' : 'No transactions'
  return { label, months, perMonth: Math.round((sumOf(ms, n) / 12) * 10) / 10 }
}

/** PFI-004: the five KPIs, from the feed's figures. */
function kpisOf(p, t) {
  const cur = monthKey(t)
  const since = (k) => range(k, cur).map((x) => rowOf(p, x))
  // MoM against the previous month-end; YoY against the nearest month-end a year back. Null = not enough history.
  const change = (k) => { if (p.firstMonth == null || k < p.firstMonth) return null; const was = rowOf(p, k).aum; return { amount: p.aum - was, pct: pctOf(p.aum - was, was) } }
  const d = new Date(t); const fy = (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1) * 12 + 3
  const year = since(cur - 11); const gross = sumOf(year, (m) => m.sip + m.lumpsum)
  const sipShare = gross ? Math.round((sumOf(year, (m) => m.sip) / gross) * 100) : null
  return {
    aum: p.aum, mom: change(cur - 1), yoy: change(cur - 13),
    netMtd: net(rowOf(p, cur)), netFytd: sumOf(since(fy), net),
    // the BA's own investment (self only, not family; 30 Dec 2026)
    self: { ...(p.self || { aum: 0, last: null, sips: 0 }), pct: p.aum ? Math.round(((p.self?.aum || 0) / p.aum) * 100) : 0 },
    dates: p.dates || {},
    sips: p.sips, cadence: cadenceOf(p, cur), firstTransaction: p.firstTransaction || null, lastTransaction: p.lastTransaction?.date || null, clients: { ...p.clients, pct: p.clients.total ? Math.round((p.clients.active / p.clients.total) * 100) : 0 },
    sipShare, lumpsumShare: sipShare == null ? null : 100 - sipShare,
  }
}

/** PFI-005: the four charts. */
/** The feed products the BA picked as Product Interest (a master's short name is the feed's product name). */
const interestsOf = (c) => new Set((c?.members?.[0]?.product || []).map((k) => PRODUCT_INTEREST.find((x) => x.key === k)?.short).filter(Boolean))

function chartsOf(c, p, t) {
  const cur = monthKey(t); const first = p.firstMonth ?? cur
  const aumKeys = range(Math.max(first, cur - 12), cur) // 12 month-ends, then today's value
  const flows = range(Math.max(first, cur - 11), cur).map((k) => { const m = rowOf(p, k); return { key: k, label: k === cur ? 'MTD' : monthLabel(k), title: k === cur ? `${monthTitle(k)} to date` : monthTitle(k), sip: m.sip, lumpsum: m.lumpsum, redemption: m.redemption, net: net(m) } })
  const share = (list, total) => list.map((x) => ({ ...x, pct: total ? Math.round((x.amount / total) * 100) : 0 }))
  // each product: AUM and share, how many clients bought it, its latest purchase, and whether the BA picked it as a Product Interest
  const wants = interestsOf(c)
  const mix = share(PRODUCTS.map((k) => ({ key: k, label: productName(k), amount: p.products[k] || 0, clients: p.productStats?.[k]?.clients || 0, last: p.productStats?.[k]?.last || null, interested: wants.has(k) })).sort((a, b) => b.amount - a.amount), p.aum)
  const amcAll = Object.entries(p.amcs).map(([k, amount]) => ({ key: k, label: k, amount })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount)
  const rest = sumOf(amcAll.slice(5), (x) => x.amount)
  return {
    aum: { labels: aumKeys.map((k) => (k === cur ? 'Now' : monthLabel(k))), titles: aumKeys.map((k) => (k === cur ? 'Current value' : `End of ${monthTitle(k)}`)), values: aumKeys.map((k) => (k === cur ? p.aum : rowOf(p, k).aum)) },
    flows, mix, amcs: share([...amcAll.slice(0, 5), ...(rest ? [{ key: 'rest', label: 'Other AMCs', amount: rest }] : [])], sumOf(amcAll, (x) => x.amount)),
  }
}

/**
 * Transactions over time (29 Dec 2026): the last 26 weeks or 12 months, each with amounts, transaction counts, unique
 * clients who transacted and clients transacting for the first time. Counts only (PFI-003).
 */
function timelineOf(p, t) {
  const cur = monthKey(t); const first = p.firstMonth ?? cur
  const row = (x, label, title, partial) => {
    // a transaction = a new SIP, a lumpsum or fixed income purchase or a redemption. SIP renewals (later instalments) are money in,
    // shown in Amount, but not new transactions (product owner, 29 Dec 2026). Average ticket = new money per new purchase.
    const sipNewCount = x.sipNewCount || 0; const renewals = Math.max(0, (x.sipCount || 0) - sipNewCount)
    const txns = sipNewCount + x.lumpsumCount + x.redemptionCount; const buys = sipNewCount + x.lumpsumCount
    return { key: x.key ?? x.start, label, title, partial, sip: x.sip, lumpsum: x.lumpsum, redemption: x.redemption, net: x.sip + x.lumpsum - x.redemption,
      sipCount: x.sipCount, sipNewCount, renewals, lumpsumCount: x.lumpsumCount, redemptionCount: x.redemptionCount, txns, clients: x.clients, newClients: x.newClients,
      avgTicket: buys ? Math.round(((x.sipNew || 0) + x.lumpsum) / buys) : null }
  }
  const monthly = range(Math.max(first, cur - 11), cur).map((k) => row(rowOf(p, k), k === cur ? 'MTD' : monthLabel(k), k === cur ? `${monthTitle(k)} to date` : monthTitle(k), k === cur))
  const day = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short' })
  const weekly = (p.weeks || []).map((w, i, a) => row(w, day(w.start), `Week of ${day(w.start)} ${new Date(w.start).getFullYear()}${i === a.length - 1 ? ' (to date)' : ''}`, i === a.length - 1))
  const totals = (list) => ({ inflow: sumOf(list, (x) => x.sip + x.lumpsum), redemption: sumOf(list, (x) => x.redemption), txns: sumOf(list, (x) => x.txns), newClients: sumOf(list, (x) => x.newClients), busiest: list.reduce((b, x) => (x.txns > (b?.txns || 0) ? x : b), null) })
  const book = (p.sipBook || []).map((s) => ({ label: s.key === cur ? 'Now' : monthLabel(s.key), title: s.key === cur ? 'Today' : `End of ${monthTitle(s.key)}`, count: s.count, monthly: s.monthly }))
  return { monthly, weekly, totals: { monthly: totals(monthly), weekly: totals(weekly) }, sipBook: book, style: p.style }
}

/** The status / clock line (6 + 6: Inactive at month 6, Inactive BA Queue at month 12; New BA 90 days). */
export function clockLine(c, t = now()) {
  const days = (end) => Math.max(0, Math.ceil((end - t) / DAY))
  const tone = (n) => (n <= 7 ? 'red' : n <= 30 ? 'amber' : 'gray')
  const s = (n) => `${n} day${n === 1 ? '' : 's'}`
  if (c.stage === 'Unassigned') { const n = Math.max(0, Math.floor((t - c.unassignedSince) / DAY)); return { tone: 'gray', text: `In Inactive BA Queue since ${fmtDate(c.unassignedSince)} · ${s(n)} in queue` } }
  if (c.stage !== 'Investor') return null
  const assigned = c.ownershipHistory?.at?.(-1)?.from
  if (c.invStatus === 'Prospect') {
    const n = remDays(c); const from = c.registeredAt && Math.abs(c.invClockStart - c.registeredAt) < DAY ? `Registered on ${fmtDate(c.registeredAt)}` : `Clock started on ${fmtDate(c.invClockStart)}`
    return { tone: tone(n), text: `New BA · ${from} · ${s(n)} left for a first transaction (by ${fmtDate(c.invClockStart + LIMITS.PROSPECT_INVESTOR_DAYS * DAY)})` }
  }
  const last = `Last transaction ${fmtDate(c.lastInvDate)}`
  if (c.invStatus === 'Active' && c.lastInvDate) {
    const end = addMonths(c.lastInvDate, LIMITS.ACTIVE_MONTHS); const n = days(end)
    return { tone: tone(n), text: `Active BA · ${last} · Becomes Inactive on ${fmtDate(end)} unless there is a transaction (${s(n)})` }
  }
  const end = c.reassignedUntil || addMonths(c.lastInvDate || c.invClockStart, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS); const n = remDays(c)
  return { tone: tone(n), text: `Inactive BA · ${c.reassignedUntil && assigned ? `Assigned on ${fmtDate(assigned)}` : last} · Moves to the Inactive BA Queue on ${fmtDate(end)} unless there is a transaction (${s(n)})` }
}

// Product Training meets the BA attended: the product comes from the meet's own tag, else from its topic.
const TOPIC_PRODUCT = [['Stocks', /\b(stocks?|equity shares)\b/i], ['MF SIF', /\bSIF\b/i], ['MF Gift City', /gift city/i], ['MF Debt', /\bdebt\b/i], ['MF Equity', /\b(equity|hybrid)\b/i], ['FD', /\bFDs?\b|fixed deposit/i], ['NCD', /\bNCDs?\b/i], ['RBI Bond', /RBI bond/i], ['Capital Gain Bond', /capital gain/i], ['AIF', /\bAIFs?\b/i], ['PMS', /\bPMS\b/i], ['Secondary Bond', /secondary bond/i], ['General Ins.', /general insurance|\bGI\b/i], ['Health Ins.', /health insurance|\bHI\b/], ['Life Ins.', /life insurance|\bLI\b/]]
function trainingsOf(c, t) {
  const out = []
  for (const i of db().meetInvites || []) {
    if (i.clientId !== c.id || i.state === 'cancelled' || !(i.attendance?.attended === true || i.attendance?.answer === 'yes')) continue // MEET-014
    const meet = (db().meetCache || []).find((m) => m.meetId === i.meetId)
    if (!meet || meet.start > t || meet.start < t - 60 * DAY) continue
    const product = meet.products?.[0] || (/^product training/i.test(meet.topic || '') ? TOPIC_PRODUCT.find(([, re]) => re.test(meet.topic))?.[0] : null)
    if (product) out.push({ product, at: meet.start })
  }
  return out.sort((a, b) => b.at - a.at)
}

/** PFI-006: at most 3 call-prep pointers, in the order of the rule table, each with the rule behind it. */
function pointersOf(c, p, t) {
  if (!p.lastTransaction) return []
  const out = []; const cur = monthKey(t)
  const add = (key, title, text, rule) => out.push({ key, title, text, why: `${rule} Values as of ${fmtDate(p.asOf)}.` })
  // PFI-006: Going dormant (never for a New BA, whose clock is in the status line)
  const idle = Math.floor((t - (c.lastInvDate || p.lastTransaction.date)) / DAY)
  if (c.invStatus === 'Active' && idle >= 150) {
    add('dormant', 'Going dormant', `No transaction for ${idle} days. This BA becomes Inactive on ${fmtDate(addMonths(c.lastInvDate || p.lastTransaction.date, LIMITS.ACTIVE_MONTHS))} unless they transact.`, `Shown for an Active BA with no transaction for 150 days or more (here ${idle} days).`)
  } else if (c.stage === 'Investor' && c.invStatus === 'Inactive' && remDays(c) <= 30) {
    const end = c.reassignedUntil || addMonths(c.lastInvDate || c.invClockStart, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS)
    add('dormant', 'Going dormant', `Moves to the Inactive BA Queue in ${remDays(c)} days (on ${fmtDate(end)}). A transaction before then keeps this BA with you.`, 'Shown for an Inactive BA within 30 days of the Inactive BA Queue.')
  }
  // PFI-006: Redemption spike
  if (p.firstMonth <= cur - 7) {
    const last = rowOf(p, cur - 1).redemption; const avg = sumOf(range(cur - 7, cur - 2), (k) => rowOf(p, k).redemption) / 6
    if (avg > 0 && last > 1.5 * avg) add('redemption', 'Redemption spike', `Redemptions in ${monthTitle(cur - 1)} were ${full(last)}, ${(last / avg).toFixed(1)} times the 6-month average of ${full(Math.round(avg))}.`, 'Shown when redemptions in the latest complete month are more than 1.5 times the monthly average of the 6 months before it.')
  }
  // PFI-006: SIP drop
  const s = p.sips; const down = s.monthly3mAgo ? (s.monthly3mAgo - s.monthly) / s.monthly3mAgo : 0
  if (s.stopped30 >= 2 || down >= 0.1) {
    add('sip', 'SIP drop', s.stopped30 >= 2 ? `${s.stopped30} SIPs stopped in the last 30 days (${full(s.stopped30Amount)} a month).` : `SIP book down ${Math.round(down * 100)}% in 3 months: from ${full(s.monthly3mAgo)} to ${full(s.monthly)} a month.`,
      `Shown when 2 or more SIPs stopped in 30 days (here ${s.stopped30}), or the monthly SIP book is 10% or more below 3 months ago (here ${full(s.monthly3mAgo)} then, ${full(s.monthly)} now).`)
  }
  // PFI-006 / PFI-007: Cross-sell gap
  const gaps = GROUPS.filter(([, list]) => !list.some((k) => p.products[k] > 0)).map(([label]) => label)
  if (p.aum > 5000000 && gaps.length) add('crossSell', 'Cross-sell gap', `AUM ${money(p.aum)} with no ${gaps[0]} holdings${gaps.length > 1 ? ` and ${gaps.length - 1} more (${gaps.slice(1).join(', ')})` : ''}.`, 'Shown when AUM is above ₹50,00,000 and a product group (Equity & Hybrid MF, Debt MF, Fixed income) has ₹0.')
  // PFI-006: After training
  const tr = trainingsOf(c, t)[0]
  if (tr) {
    const day = new Date(tr.at).setHours(0, 0, 0, 0); const days = Math.min(30, Math.max(0, Math.floor((t - tr.at) / DAY)))
    const inflow = (from, to) => sumOf(p.daily.filter((x) => x.product === tr.product && x.date >= from && x.date < to), (x) => x.amount)
    add('training', 'After training', `Attended Product Training: ${productName(tr.product)} on ${fmtDate(tr.at)}. ${productName(tr.product)} inflow ${full(inflow(day - 30 * DAY, day))} in the 30 days before, ${full(inflow(day, day + 31 * DAY))} in the ${days < 30 ? `${days} days since` : '30 days after'}.`, 'Shown when the BA attended a Product Training meet in the last 60 days: that product’s inflow 30 days before against the 30 days after.')
  }
  return out.slice(0, 3)
}

/** Data older than 2 working days is marked as possibly out of date. */
function staleSince(asOf, t) {
  let n = 0
  for (let d = new Date(asOf + DAY); d.getTime() <= t; d.setDate(d.getDate() + 1)) if (![0, 6].includes(d.getDay())) n++
  return n > 2
}

/** Everything the Portfolio & Insights tab shows for one BA (PFI-002..006). */
export function portfolioView(c, p, t = now()) {
  return { asOf: p.asOf, stale: staleSince(p.asOf, t), empty: !p.lastTransaction, kpis: kpisOf(p, t), charts: chartsOf(c, p, t), pointers: pointersOf(c, p, t), timeline: timelineOf(p, t), profile: p.profile }
}
