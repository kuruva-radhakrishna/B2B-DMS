// tp-sim: the platform's "BA business" feed (PFI-002). SIMULATED, not a real system.
// From each Client ID's purchases (the tp database) it derives, deterministically, what a real platform would hold:
// SIPs and their instalments, redemptions, the market value at each month-end and at the last close, the AMC of each
// mutual fund holding and the COUNTS of the BA's clients. No end client is ever named (PFI-003).
// The same Client ID and purchases always give the same figures; nothing here is stored.

const DAY = 86400000
export const PRODUCTS = ['MF Equity', 'MF Debt', 'MF SIF', 'MF Gift City', 'FD', 'RBI Bond', 'Capital Gain Bond', 'NCD', 'Others']
const MF = ['MF Equity', 'MF Debt', 'MF SIF', 'MF Gift City']
// fictional fund houses (the first three are the ones the websites' Deal masters use)
const AMCS = ['360 ONE Mutual Fund', 'Northwind Mutual Fund', 'Bluestone Mutual Fund', 'Harbour Mutual Fund', 'Meridian Mutual Fund', 'Sahyadri Mutual Fund', 'Kestrel Mutual Fund', 'Banyan Mutual Fund']
const AMC_PICK = [0, 0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6, 7]
const SIP_AMOUNTS = [2000, 3000, 5000, 5000, 10000, 10000, 15000, 25000]

function hash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13
  return h >>> 0
}
const unit = (s) => hash(s) / 4294967296 // 0 <= x < 1
const monthKey = (t) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth() }
const monthDay = (k, day) => new Date(Math.floor(k / 12), k % 12, day, 11, 0, 0, 0).getTime()

/** Values are refreshed after the market closes (3:30 pm, Monday to Friday). */
export function lastClose(t = Date.now()) {
  const d = new Date(t); d.setHours(15, 30, 0, 0); if (t < d.getTime()) d.setDate(d.getDate() - 1)
  while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() - 1)
  return d.getTime()
}

/** Market move of one product in one month (the same for every BA). Fixed income is held at outstanding principal. */
function marketReturn(product, k) {
  if (product === 'MF Equity' || product === 'MF Gift City') return (Math.floor(unit('eq' + k) * 700) - 260) / 10000
  if (product === 'MF SIF') return (Math.floor(unit('sif' + k) * 500) - 180) / 10000
  if (product === 'MF Debt') return (40 + Math.floor(unit('debt' + k) * 40)) / 10000
  return 0
}

/** The BA's SIPs. They run while the BA is transacting and cease within 6 months of the last purchase. */
function sipsOf(cid, inv, now) {
  if (!inv.some((i) => MF.includes(i.product))) return []
  const first = inv[0].date; const lastTx = inv[inv.length - 1].date
  const trouble = unit(cid + 'trouble') < 0.12 // some BAs see a cluster of cancellations
  const out = []
  for (let n = 0, count = 2 + (hash(cid + 'sips') % 14); n < count; n++) {
    const key = `${cid}-S${n}`
    const start = first + Math.floor(unit(key + 'start') * 720) * DAY // fixed from the history, not from today
    if (start > now) continue
    let end = unit(key + 'cancel') < 0.18 ? start + (60 + (hash(key + 'life') % 900)) * DAY : Infinity
    if (trouble && n % 2 === 0) end = Math.min(end, lastTx - (hash(key + 'stop') % 20) * DAY)
    end = Math.min(end, lastTx + (20 + (hash(key + 'dormant') % 150)) * DAY)
    if (end <= start) continue
    out.push({
      id: key, start, end: end <= now ? end : null, day: Math.min(28, new Date(start).getDate()),
      product: unit(key + 'product') < 0.76 ? 'MF Equity' : 'MF Debt', amc: AMCS[AMC_PICK[hash(key + 'amc') % AMC_PICK.length]],
      amount: SIP_AMOUNTS[hash(key + 'amt') % SIP_AMOUNTS.length],
    })
  }
  return out
}

const range13 = (cur) => Array.from({ length: 13 }, (_, i) => cur - 12 + i)
/** Split `total` into whole counts by weights (largest remainder), each weight nudged per BA so no two BAs look alike. */
function split(total, weights, seed) {
  const w = weights.map((x, i) => (x ? x * (0.6 + unit(`${seed}|${i}`) * 0.8) : 0)); const sumW = w.reduce((t, x) => t + x, 0) || 1
  const raw = w.map((x) => (x / sumW) * total); const out = raw.map(Math.floor)
  let left = total - out.reduce((t, x) => t + x, 0)
  raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0 && w[i]) { out[i]++; left-- } })
  return out
}
const named = (labels, counts) => labels.map((label, i) => ({ label, count: counts[i] }))
const STATES = ['Maharashtra', 'Gujarat', 'Karnataka', 'Tamil Nadu', 'Delhi', 'Telangana', 'West Bengal', 'Uttar Pradesh', 'Rajasthan', 'Kerala', 'Madhya Pradesh', 'Punjab']
/**
 * PFI-003: the profile of the BA's clients, as COUNTS only (SIMULATED: a real platform reads it from each client's KYC).
 * People are individuals and joint holders (by the first holder); HUFs and companies / firms / trusts are not people,
 * so age, gender and occupation count people only. Holding sizes add up to the AUM.
 */
function profileOf(cid, total, aum, firstMonth, cur) {
  const s = (k) => `${cid}|${k}`
  const nonInd = Math.min(total - 1, Math.round(total * unit(s('ent')) * 0.12)); const huf = Math.round(nonInd * (0.3 + unit(s('huf')) * 0.5)); const entities = nonInd - huf
  const joint = Math.round((total - nonInd) * (0.08 + unit(s('joint')) * 0.15)); const people = total - nonInd
  const holder = named(['Individual', 'Joint holding', 'HUF', 'Company / firm / trust'], [people - joint, joint, huf, entities])
  const ageN = split(people, [6, 16, 32, 26, 20], s('age')); const [minors, , , , seniors] = ageN
  const age = named(['Minor (below 18)', '18–30', '31–45', '46–60', 'Senior citizen (60+)'], ageN)
  const nri = Math.round(total * unit(s('nri')) * 0.22); const oci = Math.round(nri * unit(s('oci')) * 0.25)
  const residency = named(['Resident Indian', 'NRI', 'OCI / foreign national'], [total - nri, nri - oci, oci])
  const female = Math.round(people * (0.22 + unit(s('f')) * 0.25))
  const gender = named(['Male', 'Female'], [people - female, female])
  const students = Math.min(people, minors + Math.round(ageN[1] * 0.15)); const retired = Math.round(seniors * (0.5 + unit(s('ret')) * 0.3))
  const occupation = named(['Salaried', 'Business', 'Professional', 'Homemaker', 'Retired', 'Student'], [...split(people - students - retired, [45, 25, 15, 15], s('occ')), retired, students])
  const tier = named(['Metro', 'Tier 1 city', 'Tier 2 city', 'Tier 3 town / rural'], split(total, [38, 27, 22, 13], s('tier')))
  const home = hash(s('home')) % STATES.length
  const stN = split(total, STATES.map((_, i) => (i === home ? 60 : 4 + (hash(s('st' + i)) % 6))), s('states'))
  const states = STATES.map((label, i) => ({ label, count: stN[i] })).filter((x) => x.count).sort((a, b) => b.count - a.count)
  const topStates = [...states.slice(0, 5), ...(states.length > 5 ? [{ label: 'Other states', count: states.slice(5).reduce((t, x) => t + x.count, 0) }] : [])]
  const risk = named(['Conservative', 'Moderate', 'Aggressive', 'Not assessed'], split(total, [28, 40, 20, 12], s('risk')))
  // holding size (fixed 30 Dec 2026): every client gets one holding, the holdings add up to the clients' AUM, and each is
  // put in its band, so a band's count and its AUM always agree (3 clients above ₹1 Cr hold at least ₹3 Cr).
  // Holdings are spread unevenly (log-normal), as real books are.
  const BANDS = [['Below ₹1 L', 0], ['₹1–5 L', 1e5], ['₹5–25 L', 5e5], ['₹25 L–1 Cr', 25e5], ['Above ₹1 Cr', 1e7]]
  const raw = Array.from({ length: total }, (_, i) => { const z = unit(s('h' + i)) + unit(s('h2' + i)) + unit(s('h3' + i)) - 1.5; return Math.exp(z * 2.6) })
  const rawSum = raw.reduce((t, x) => t + x, 0) || 1; const holdings = raw.map((x) => (x / rawSum) * aum).sort((a, b) => b - a)
  const bandOf = (v) => BANDS.reduce((b, [, min], i) => (v >= min ? i : b), 0)
  const size = BANDS.map(([label]) => ({ label, count: 0, aum: 0 }))
  for (const v of holdings) { const b = size[bandOf(v)]; b.count++; b.aum += v }
  for (const b of size) b.aum = Math.round(b.aum)
  // dependence on a few clients: the largest holding and the largest three, as shares of the clients' AUM (percentages only)
  const concentration = { top1: aum ? Math.round((holdings[0] / aum) * 100) : 0, top3: aum ? Math.round((holdings.slice(0, 3).reduce((t, x) => t + x, 0) / aum) * 100) : 0 }
  // how long they have been clients: never longer than the BA's own history
  const years = Math.max(0, (cur - firstMonth) / 12)
  const tenure = named(['Below 1 year', '1–3 years', '3–5 years', 'Over 5 years'], split(total, [3, years >= 1 ? 4 : 0, years >= 3 ? 3 : 0, years >= 5 ? 2 : 0], s('ten')))
  return { total, people, minors, seniors, nri: nri, women: female, holder, age, residency, gender, occupation, tier, states: topStates, risk, size, tenure, concentration }
}

/**
 * The business of one Client ID. `purchases` = its lumpsum and fixed income purchases [{ id, date, product, amount }].
 * months[] = the last 24 calendar months (fewer if the history is shorter), oldest first; `aum` is the value at the
 * month-end (the current month: at the last close). daily[] = inflow by day and product for the last 90 days.
 */
export function businessOf(cid, purchases, now = Date.now()) {
  const asOf = lastClose(now)
  const inv = purchases.filter((i) => i.date <= now).map((i) => ({ ...i, product: PRODUCTS.includes(i.product) ? i.product : 'Others' })).sort((a, b) => a.date - b.date)
  const empty = { cid, asOf, aum: 0, invested: 0, firstMonth: null, firstTransaction: null, productStats: {}, self: { aum: 0, last: null, sips: 0 }, dates: {}, lastTransaction: null, months: [], products: {}, amcs: {}, sips: { count: 0, monthly: 0, stopped30: 0, stopped30Amount: 0, monthly3mAgo: 0 }, clients: { total: 0, active: 0, active90: 0 }, daily: [] }
  if (!inv.length) return empty
  const sips = sipsOf(cid, inv, now)
  // client COUNTS only (PFI-003). Each transaction carries an anonymous slot number (0..clients-1) so the feed can count
  // unique and new clients per week and month; slots never leave this file.
  const clients = 4 + sips.length + (hash(cid + 'clients') % Math.min(150, 12 + inv.length * 6))
  // the BA's own account (most BAs invest through their own code, 30 Dec 2026) is an extra slot, `clients`, outside the
  // clients' range: it takes a 3-15% share of the purchases and is NEVER counted as a client
  const selfSlot = unit(cid + 'self') < 0.8 ? clients : -1; const selfShare = 0.03 + unit(cid + 'selfshare') * 0.12
  const slot = (key) => (selfSlot >= 0 && unit(key + 'self?') < selfShare ? selfSlot : hash(key + 'who') % clients)
  const isClient = (who) => who !== selfSlot

  // every purchase: the lumpsum / fixed income ones, and each SIP instalment so far
  const buys = inv.map((i) => ({ date: i.date, product: i.product, amount: i.amount, sip: false, amc: MF.includes(i.product) ? AMCS[AMC_PICK[hash(cid + i.id + 'amc') % AMC_PICK.length]] : null, client: slot(cid + i.id) }))
  for (const s of sips) {
    const stop = s.end ?? now; const who = slot(s.id); let firstOne = true
    for (let k = monthKey(s.start); k <= monthKey(stop); k++) {
      const date = monthDay(k, s.day)
      // the first instalment is the new SIP (a transaction); later ones are renewals: money in, not a new transaction (29 Dec 2026)
      if (date >= s.start && date <= stop) { buys.push({ date, product: s.product, amount: s.amount, sip: true, newSip: firstOne, amc: s.amc, client: who }); firstOne = false }
    }
  }
  const redemptions = [] // { date, amount, client }: a month's redemption, split over 1 to 3 clients
  const byMonth = new Map()
  for (const b of buys) { const k = monthKey(b.date); (byMonth.get(k) || byMonth.set(k, []).get(k)).push(b) }

  // month by month: market move, purchases, redemptions
  const first = Math.min(...byMonth.keys()); const cur = monthKey(now)
  let holdings = new Map() // "product|amc" -> { product, amc, value, cost }
  const total = () => [...holdings.values()].reduce((t, h) => t + h.value, 0)
  const months = []
  for (let k = first; k <= cur; k++) {
    const closeKey = monthKey(asOf)
    const part = k < closeKey ? 1 : k > closeKey ? 0 : new Date(asOf).getDate() / new Date(Math.floor(k / 12), (k % 12) + 1, 0).getDate()
    const jitter = (unit(cid + 'j' + k) - 0.5) / 100
    for (const h of holdings.values()) if (MF.includes(h.product)) h.value *= 1 + (marketReturn(h.product, k) + (h.product === 'MF Debt' ? 0 : jitter)) * part
    const m = { key: k, sip: 0, lumpsum: 0, redemption: 0, aum: 0 }
    for (const b of byMonth.get(k) || []) {
      const id = `${b.product}|${b.amc || ''}`
      const h = holdings.get(id) || holdings.set(id, { product: b.product, amc: b.amc, value: 0, cost: 0 }).get(id)
      h.value += b.amount; h.cost += b.amount
      m[b.sip ? 'sip' : 'lumpsum'] += b.amount
    }
    const roll = unit(cid + 'red' + k)
    if (k > first && roll < 0.3 && monthDay(k, 1 + (hash(cid + 'redday' + k) % 28)) <= now) {
      const share = roll < 0.025 ? 0.12 + unit(cid + 'spike' + k) * 0.12 : 0.008 + unit(cid + 'share' + k) * 0.03
      m.redemption = Math.round((total() * share) / 1000) * 1000
      const parts = 1 + (hash(cid + 'redn' + k) % 3); const day = 1 + (hash(cid + 'redday' + k) % 28)
      for (let n = 0; n < parts; n++) redemptions.push({ date: Math.min(now, monthDay(k, Math.min(28, day + n * 3))), amount: Math.round(m.redemption / parts), client: slot(`${cid}r${k}-${n}`) })
      const keep = total() ? 1 - m.redemption / total() : 1
      for (const h of holdings.values()) { h.value *= keep; h.cost *= keep }
    }
    m.aum = Math.round(total())
    months.push(m)
  }

  const products = {}; const amcs = {}; let invested = 0
  for (const h of holdings.values()) {
    products[h.product] = (products[h.product] || 0) + Math.round(h.value)
    if (h.amc) amcs[h.amc] = (amcs[h.amc] || 0) + Math.round(h.value)
    invested += h.cost
  }

  const running = sips.filter((s) => !s.end)
  const stopped = sips.filter((s) => s.end && s.end > now - 30 * DAY)
  const sum = (l) => l.reduce((t, s) => t + s.amount, 0)
  const ago = new Date(now); ago.setMonth(ago.getMonth() - 3)
  const was = sips.filter((s) => s.start <= ago.getTime() && (!s.end || s.end > ago.getTime()))

  // active: a purchase or SIP instalment in the last 12 months, or a running SIP (counted from the slots, 29 Dec 2026)
  const activeWho = new Set(buys.filter((b) => b.date > now - 365 * DAY).map((b) => b.client)); for (const s of running) activeWho.add(slot(s.id))
  activeWho.delete(selfSlot)
  const active = activeWho.size

  const daily = new Map()
  for (const b of buys) {
    if (b.date <= now - 90 * DAY) continue
    const day = new Date(b.date).setHours(0, 0, 0, 0); const id = `${day}|${b.product}`
    const d = daily.get(id) || daily.set(id, { date: day, product: b.product, amount: 0 }).get(id)
    d.amount += b.amount
  }

  // transactions by week and month: amounts, counts, unique clients and clients transacting for the first time
  const tx = [...buys.map((b) => ({ date: b.date, kind: b.sip ? 'sip' : 'lumpsum', amount: b.amount, client: b.client, newSip: !!b.newSip })), ...redemptions.map((r) => ({ ...r, kind: 'redemption' }))].sort((a, b) => a.date - b.date)
  // a client is new on their first NEW purchase (a lumpsum or fixed income purchase or a new SIP), never on a renewal or a redemption
  const firstSeen = new Map(); for (const x of tx) if ((x.kind === 'lumpsum' || x.newSip) && !firstSeen.has(x.client)) firstSeen.set(x.client, x.date)
  const bucket = (list, keyOf) => {
    const out = new Map()
    for (const x of list) {
      const k = keyOf(x.date); const b = out.get(k) || out.set(k, { key: k, sipCount: 0, sipNewCount: 0, sipNew: 0, lumpsumCount: 0, redemptionCount: 0, sip: 0, lumpsum: 0, redemption: 0, who: new Set(), fresh: new Set() }).get(k)
      b[x.kind] += x.amount; b[`${x.kind}Count`]++; if (x.newSip) { b.sipNewCount++; b.sipNew += x.amount } if (isClient(x.client)) { b.who.add(x.client); if (firstSeen.get(x.client) === x.date) b.fresh.add(x.client) }
    }
    return out
  }
  const counts = (b) => ({ sipCount: b?.sipCount || 0, sipNewCount: b?.sipNewCount || 0, sipNew: b?.sipNew || 0, lumpsumCount: b?.lumpsumCount || 0, redemptionCount: b?.redemptionCount || 0, clients: b?.who.size || 0, newClients: b?.fresh.size || 0 })
  const byM = bucket(tx, monthKey)
  for (const m of months) Object.assign(m, counts(byM.get(m.key)))
  const weekStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() } // Monday
  const thisWeek = weekStart(now)
  const byW = bucket(tx.filter((x) => x.date >= thisWeek - 25 * 7 * DAY), weekStart)
  const weeks = Array.from({ length: 26 }, (_, i) => { const start = new Date(thisWeek); start.setDate(start.getDate() - (25 - i) * 7); const k = start.getTime(); const b = byW.get(k); return { start: k, sip: b?.sip || 0, lumpsum: b?.lumpsum || 0, redemption: b?.redemption || 0, ...counts(b) } })
  // the SIP book at each of the last 13 month-ends (the last one: today)
  const sipBook = range13(cur).map((k) => { const at = k === cur ? now : monthDay(k + 1, 1) - 1; const on = sips.filter((s) => s.start <= at && (!s.end || s.end > at)); return { key: k, count: on.length, monthly: sum(on) } })
  // who holds what way: clients with a SIP, with a lumpsum or fixed income purchase, or both (from the slots)
  const sipWho = new Set(buys.filter((b) => b.sip && isClient(b.client)).map((b) => b.client)); const lumpWho = new Set(buys.filter((b) => !b.sip && isClient(b.client)).map((b) => b.client))
  const both = [...sipWho].filter((x) => lumpWho.has(x)).length
  const style = { sipOnly: sipWho.size - both, lumpsumOnly: lumpWho.size - both, both, none: clients - sipWho.size - lumpWho.size + both }

  // per product: how many clients bought it, and the date of its latest purchase (30 Dec 2026; counts only)
  const productStats = {}
  for (const b of buys) {
    const ps = productStats[b.product] || (productStats[b.product] = { who: new Set(), last: 0 })
    if (isClient(b.client)) ps.who.add(b.client); if ((!b.sip || b.newSip) && b.date > ps.last) ps.last = b.date // latest NEW purchase: SIP renewals are not transactions
  }
  for (const k of Object.keys(productStats)) productStats[k] = { clients: productStats[k].who.size, last: productStats[k].last }
  // clients with a transaction in the last 90 days (purchases, SIP instalments, redemptions)
  const active90 = new Set([...buys, ...redemptions].filter((x) => x.date > now - 90 * DAY && isClient(x.client)).map((x) => x.client)).size
  // the BA's own investment (30 Dec 2026; self only, not family). SIMULATED: a real platform knows it from the BA's own PAN.
  // Their account is selfSlot (see slot above). Its share of the money in, applied to today's AUM.
  const selfBuys = buys.filter((b) => b.client === selfSlot); const allMoney = buys.reduce((t, b) => t + b.amount, 0) || 1
  const selfNew = selfBuys.filter((b) => !b.sip || b.newSip)
  const self = { aum: Math.round(total() * (selfBuys.reduce((t, b) => t + b.amount, 0) / allMoney)), last: selfNew.reduce((m, b) => Math.max(m, b.date), 0) || null, sips: running.filter((s) => slot(s.id) === selfSlot).length }

  // key dates (30 Dec 2026): the latest of each kind of event, and how many new clients came in the last 90 days.
  // A "new client" = a client's first ever transaction; the BA's own account does not count as one.
  const latest = (list) => list.reduce((m, x) => Math.max(m, x), 0) || null
  const firstOfClient = [...firstSeen.entries()].filter(([who]) => who !== selfSlot).map(([, d]) => d)
  const dates = {
    newClient: latest(firstOfClient), newClients90: firstOfClient.filter((d) => d > now - 90 * DAY).length,
    newSip: latest(buys.filter((b) => b.newSip).map((b) => b.date)), sipStopped: latest(sips.filter((s) => s.end && s.end <= now).map((s) => s.end)),
    lumpsum: latest(buys.filter((b) => !b.sip).map((b) => b.date)), redemption: latest(redemptions.map((r) => r.date)),
  }

  const last = inv[inv.length - 1]
  // the clients' profile covers the clients' AUM only: the BA's own investment is not a client's holding
  const profile = profileOf(cid, clients, Math.max(0, Math.round(total()) - self.aum), first, cur)
  return {
    cid, asOf, aum: Math.round(total()), invested: Math.round(invested), firstMonth: first,
    firstTransaction: inv[0].date, productStats, self, dates,
    lastTransaction: { date: last.date, product: last.product, amount: last.amount },
    months: months.slice(-24), weeks, sipBook, style, profile, products, amcs,
    sips: { count: running.length, monthly: sum(running), stopped30: stopped.length, stopped30Amount: sum(stopped), monthly3mAgo: sum(was) },
    clients: { total: clients, active, active90 }, daily: [...daily.values()],
  }
}

/** One line per Client ID for the lists and dashboard: the same figures as businessOf, without the detail. */
export function summaryOf(b) {
  const d = new Date(); const fy = (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1) * 12 + 3
  const net = b.months.filter((m) => m.key >= fy).reduce((t, m) => t + m.sip + m.lumpsum - m.redemption, 0)
  return { aum: b.aum, invested: b.invested, netFytd: net }
}
