// A few past broadcasts to the product update lists (product owner, 28 Dec 2026), sent through the REAL broadcast service
// (test to Admin, send, the job's send and its one-product-update-a-day rule, LND-008). Run after the replay, when the
// opt-ins exist. Only people who had already opted in at the time of a send are in it.
// Two sends on the same day: someone on both lists gets the first only, and the second report says why.
import { seedBroadcastTemplates } from '../../packages/core-ui/src/broadcast/templates.js'
import { bcSettingsOf, productListId, isWorkingDayIst } from '../../packages/core-ui/src/broadcast/rules.js'

const DAY = 86400000
const PROSPECT_SENDS = [
  [8, 11, 0, 'NCD', 'ncd_new_issue', { issuer: 'Shriram Finance', coupon: '9.25', close_date: '31 Dec 2026' }],
  [3, 11, 0, 'RBI Bond', 'rbi_bond_update', { rate: '8.05' }],
  [3, 15, 0, 'NCD', 'ncd_new_issue', { issuer: 'Muthoot Fincorp', coupon: '9.6', close_date: '15 Jan 2027' }],
]
const SENDS = [ // [days ago, hour, minute, product, template, values]
  [9, 11, 0, 'NCD', 'ncd_new_issue', { issuer: 'Shriram Finance', coupon: '9.25', close_date: '31 Dec 2026' }],
  [4, 11, 0, 'MF Equity and Hybrid', 'sip_topup_dec', { fund: 'Money Honey Flexi Cap', amount: '₹2,000 a month' }],
  [4, 15, 0, 'NCD', 'ncd_new_issue', { issuer: 'Muthoot Fincorp', coupon: '9.6', close_date: '15 Jan 2027' }],
]

/**
 * Opt-ins on the Prospect side (the Registered replay records its own during the calls): a share of today's Prospects and
 * Leads (never Pool), each from a connected call their own RM made, and a few opt-outs from a later call. Picked by
 * position, not by the generator's random numbers, so the rest of the seed stays as it was.
 */
export function prospectOptIns({ S, LND, setTime, now }) {
  const PRODUCTS = ['NCD', 'RBI Bond', 'NCD', 'FD', 'RBI Bond', 'MF Equity and Hybrid', 'NCD', 'MF Debt', 'RBI Bond', 'Capital Gain Bond', 'MF SIF', 'MF Gift City']
  const calls = new Map()
  for (const x of S.calls) if (x.status === 'Connected' && ['Prospect', 'Lead'].includes(x.stageAtCall) && x.at < now - 3600000) (calls.get(x.clientId) || calls.set(x.clientId, []).get(x.clientId)).push(x)
  const was = S.sessionUserId; const stats = { optIns: 0, optOuts: 0 }
  let n = 0; let k = 0 // k: the person's position among those opting in
  for (const c of S.clients.filter((x) => ['Prospect', 'Lead'].includes(x.stage))) {
    const mine = (calls.get(c.id) || []).filter((x) => x.madeBy === c.assignedTo).sort((a, b) => a.at - b.at)
    if (!mine.length || n++ % 8) continue
    const call = mine.find((x) => x.at < now - 10 * DAY) || mine[0]
    const products = [PRODUCTS[k % PRODUCTS.length]]
    if (k % 6 === 0) products.push('RBI Bond') // on both NCD and RBI Bond: the one-a-day rule has someone to leave out
    k++
    S.sessionUserId = c.assignedTo; setTime(call.at + 600000)
    for (const p of products) {
      try { LND.subscribe(c.id, p, { source: 'Call', callId: call.id }); stats.optIns++ } catch (e) { /* already subscribed */ }
    }
    const later = mine.find((x) => x.at > call.at + DAY)
    if (later && stats.optOuts < Math.floor(stats.optIns / 12)) {
      setTime(later.at + 600000)
      try { LND.unsubscribe(c.id, products[0], { source: 'Call', callId: later.id }); stats.optOuts++ } catch (e) { /* not subscribed */ }
    }
  }
  S.sessionUserId = was; setTime(now)
  return stats
}

/** S: the seed's store; BC: the website's services/broadcasts.js; setTime moves the frozen clock; now: the seed's "today". */
export function sendProductUpdates({ S, BC, LND, setTime, now, site = 'investor' }) {
  for (const k of ['broadcastLists', 'broadcastMembers', 'broadcastRequests', 'broadcastMessages', 'broadcastAddRequests', 'broadcastTests']) if (!S[k]) S[k] = []
  if (!S.broadcastTemplates) S.broadcastTemplates = seedBroadcastTemplates(site)
  S.settings.broadcasts = bcSettingsOf(S.settings.broadcasts)
  const admin = S.users.find((u) => u.role === 'Admin' && u.active)
  const all = S.lndSubscriptions; const was = S.sessionUserId
  const sent = []
  // a few BAs ask for both products (from a connected call before the sends), so one a day has someone to leave out
  let both = 0
  for (const s of site === 'investor' ? S.lndSubscriptions.filter((x) => x.product === 'MF Equity and Hybrid' && x.status === 'Subscribed') : []) {
    const c = S.clientById(s.clientId); const call = S.calls.find((x) => x.clientId === s.clientId && x.status === 'Connected' && x.at < now - 12 * DAY)
    if (both >= 4 || !c || !call) continue
    S.sessionUserId = c.assignedTo; setTime(call.at + 600000)
    try { LND.subscribe(c.id, 'NCD', { source: 'Call', callId: call.id }); both++ } catch (e) { /* already, or not theirs */ }
  }
  for (const [ago, h, m, product, name, values] of site === 'investor' ? SENDS : PROSPECT_SENDS) {
    let day = new Date(now - ago * DAY).setHours(0, 0, 0, 0)
    while (!isWorkingDayIst(day + 12 * 3600000)) day -= DAY // same "ago" stays the same day
    const at = day + h * 3600000 + m * 60000
    const t = S.broadcastTemplates.find((x) => x.name === name && !x.deletedAt)
    if (!t) continue
    S.lndSubscriptions = all.filter((x) => x.history[0]?.at <= at) // opted in by then
    S.sessionUserId = admin.id
    try {
      setTime(at)
      BC.sendTestToMe({ templateId: t.id, values, channel: 'wa' })
      if (t.email) BC.sendTestToMe({ templateId: t.id, values, channel: 'email' }) // a test on each channel (2 Jan 2027)
      const r = BC.sendBroadcast({ listId: productListId(product), templateId: t.id, values, channels: 'fallback', when: 'now', confirm: BC.sendPlan(productListId(product), 'fallback', at).counts.ok })
      setTime(at + 60000); S.sessionUserId = null
      BC.sendDue(r.id)
      BC.advanceMessages(at + 3600000)
      sent.push({ product, people: r.people, leftOut: r.excludedAtSend.length })
    } catch (e) { console.log(`product update ${product} not sent: ${e.message}`) } finally { S.lndSubscriptions = all }
  }
  S.sessionUserId = was; setTime(now)
  S.wa.sort((a, b) => a.at - b.at); S.activities.sort((a, b) => a.at - b.at)
  return sent
}
