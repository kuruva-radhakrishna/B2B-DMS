// Earlier history for Pool records that sit close to a system Junk limit (JUNK-001..005). The replay covers about two
// months and a Pool record rests 30 days after a call, so nothing could reach 20-30 calls inside it. These records get
// real call logs dated before the window (flagged preHistory), with matching counters, activities and ownership history.
// A share of them sits one step short of a limit and is slotted into an RM's Pool batch during the replay, so the app's
// own rules move them to Junk.
import { BA_BLOCKS, holidayName } from './shared.mjs'

const DAY = 86400000
// kind: [records to create, how many of them are one step short of the limit and get called in the replay]
const GROUPS = { A1: [90, 16], A2: [45, 10], A3: [30, 8], A4: [70, 12], A5: [30, 7], dead: [30, 0] }

export function makeJunkHistory({ S, importPool, pick, int, chance, weighted, start, days, callers, comments }) {
  const plans = new Map() // record id -> how its replay calls go
  const queue = [] // { c, day }: waiting to be slotted into a batch
  const taken = new Set() // caller|slot, so nobody is on two calls at once
  const slots = []
  for (let m = 9 * 60 + 35; m <= 18 * 60 + 15; m += 13) if (!BA_BLOCKS.some(([a, b, c, d]) => m + 10 > a * 60 + b && m < c * 60 + d)) slots.push(m)

  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = int(0, i); [a[i], a[j]] = [a[j], a[i]] } return a }
  const times = (n, v) => Array.from({ length: n }, () => v)
  const NC = () => weighted([['Ringing', 45], ['Busy', 14], ['Switched Off', 20], ['Out of Coverage', 9], ['Reject', 9], ['Congestion', 3]])
  const DEAD = () => weighted([['Switched Off', 50], ['Out of Coverage', 30], ['Out of Circle', 20]])

  /** A working day at or before t, and a free slot for the caller on it. */
  function when(t, by) {
    const d = new Date(t); d.setHours(0, 0, 0, 0)
    let ds = d.getTime()
    while (new Date(ds).getDay() === 0 || holidayName(ds)) ds -= DAY
    for (;;) { const m = pick(slots); const k = `${by}|${ds}|${m}`; if (!taken.has(k)) { taken.add(k); return ds + m * 60000 + int(0, 50) * 1000 } }
  }
  const act = (c, at, actor, type, text, extra = {}) => S.activities.push({ id: S.nextId('A'), clientId: c.id, at, actor, type, text, ...extra })

  /** One call log, with the counters the app would have moved (calls.js). kind: {nc: reason} | {out: outcome}. */
  function call(c, at, by, stage, kind) {
    const connected = !!kind.out
    const mobile = c.members[0].contacts[0].mobile
    const duration = connected ? int(25, 240) : 0
    const log = { id: S.nextId('CL'), clientId: c.id, stageAtCall: stage, direction: 'Outbound', mobile, at, duration, status: connected ? 'Connected' : 'Not Connected', subStatus: kind.out || kind.nc, clientName: `${c.members[0].first_name} ${c.members[0].last_name}`, comment: connected ? pick(comments[kind.out]) : '', madeBy: by, recording: connected, preHistory: true }
    S.calls.push(log)
    act(c, at, by, 'call', connected ? `made a call: ${kind.out}` : `made a call: Not Connected (${kind.nc})`, { callId: log.id })
    c.totalCalls++; c.lastCallAt = c.lastCalled = at
    if (connected) c.callStatus = kind.out
    if (stage !== 'Pool') return at + duration * 1000
    c.counters.poolCalls++
    if (!connected) c.counters.notConnected++
    if (kind.out === 'Not Interested') c.counters.notInterested++
    if (kind.nc === 'Invalid Number' || kind.out === 'Wrong Number') { c.numberReports = c.numberReports || {}; c.numberReports[mobile] = (c.numberReports[mobile] || 0) + 1 }
    return at + duration * 1000
  }

  /** The Pool calls of one record (A5 has its own shape). */
  function callList(g, close) {
    if (g === 'A1') return [...times(close ? 19 : int(15, 18), 0).map(() => ({ nc: NC() })), ...times(int(0, 4), { out: 'Not Interested' }), ...times(int(0, 3), { out: 'Disconnected' })]
    if (g === 'A2') return [...times(close ? 19 : int(16, 18), { out: 'Not Interested' }), ...times(int(2, 6), 0).map(() => ({ nc: NC() })), ...times(int(0, 3), { out: 'Disconnected' })]
    if (g === 'A3') return [...times(close ? 4 : int(2, 3), 0).map(() => (chance(0.6) ? { nc: 'Invalid Number' } : { out: 'Wrong Number' })), ...times(int(2, 5), 0).map(() => ({ nc: DEAD() }))]
    if (g === 'A4') { const n = close ? int(28, 29) : int(25, 27); const nc = int(11, 15); const ni = int(5, 9); return [...times(nc, 0).map(() => ({ nc: NC() })), ...times(ni, { out: 'Not Interested' }), ...times(n - nc - ni, { out: 'Disconnected' })] }
    return [...times(int(1, 3), { nc: 'Invalid Number' }), ...times(int(3, 7), 0).map(() => ({ nc: DEAD() }))] // dead: left for Admin
  }

  function poolHistory(c, g, close) {
    const list = shuffle(callList(g, close))
    const at = [start - int(33, 110) * DAY]
    for (let i = 1; i < list.length; i++) at.unshift(at[0] - int(32, 36) * DAY) // 30 days in the Inactive Pool after each
    list.forEach((kind, i) => {
      const by = pick(callers)
      const end = call(c, when(at[i], by), by, 'Pool', kind)
      // as the app writes it (calls.js / lifecycle.js, 28 Dec 2026): every Pool call that leaves the record in the Pool sends it
      // to the Inactive Pool for 30 days, and the end of those 30 days is written too
      const moved = kind.out ? end + 60000 : end
      act(c, moved, by, 'stage', kind.out ? `Kept in the Pool after the call (${kind.out}): moved to the Inactive Pool for 30 days` : `Call not connected (${kind.nc}): moved to the Inactive Pool for 30 days`)
      act(c, moved + 30 * DAY, null, 'stage', 'Back in the Active Pool: 30 days in the Inactive Pool are over')
    })
  }

  /** Taken out of the Pool and released from Prospect `releases` times. */
  function releasedHistory(c, releases) {
    let t = start - int(40, 100) * DAY - releases * 75 * DAY
    for (let n = 0; n < releases; n++) {
      const by = pick(callers)
      const took = call(c, when(t, by), by, 'Pool', { out: 'Disconnected' }) + 60000
      act(c, took, by, 'stage', 'moved it from Pool to Prospect')
      let end = took
      for (let k = 0, m = int(2, 3), u = t; k < m; k++) { u += int(7, 11) * DAY; end = call(c, when(u, by), by, 'Prospect', chance(0.5) ? { nc: NC() } : { out: pick(['Disconnected', 'Not Interested']) }) }
      const rel = end + 3600000
      act(c, rel, by, 'stage', 'Release to Pool from Prospect')
      act(c, rel + 1, null, 'stage', 'Returned to the Pool')
      c.counters.releases++; c.everConverted = true; c.freshViewAfter = rel + 1; c.prevOwner = by; c.callStatus = null
      c.ownershipHistory.push({ userId: by, from: took, to: rel })
      t += 75 * DAY
    }
  }

  // ---- create them: an old import per source, then each record's history
  const total = Object.values(GROUPS).reduce((s, [n]) => s + n, 0)
  const sources = S.poolSources.filter((s) => s.visible)
  const lastImported = new Map(S.poolSources.map((s) => [s.name, s.lastImported]))
  const first = S.clients.length
  const each = Math.ceil(total / 3)
  ;['ARN Directory', 'Partner Referral', 'Webinar Attendees'].filter((n) => sources.some((s) => s.name === n)).forEach((name, i) => importPool(i < 2 ? each : total - 2 * each, name, start - (1180 + i * 6) * DAY + 11 * 3600000))
  for (const s of S.poolSources) s.lastImported = lastImported.get(s.name)
  const records = shuffle(S.clients.slice(first))
  let i = 0
  for (const [g, [n, near]] of Object.entries(GROUPS)) {
    for (let k = 0; k < n; k++) {
      const c = records[i++]; const close = k < near
      if (g === 'A5') releasedHistory(c, close ? 4 : 3); else poolHistory(c, g, close)
      if (!close) continue
      plans.set(c.id, { rule: g })
      queue.push({ c, day: int(2, days - (g === 'A5' ? 25 : 4)) })
    }
  }
  queue.sort((a, b) => a.day - b.day)

  return {
    plan: (c) => plans.get(c.id),
    /** The next record due by replay day `d`, swapped into the RM's Pool batch (still at most 20, POOL-002). */
    slot(rmId, d, tried) {
      const i = queue.findIndex((q) => q.day <= d && q.c.stage === 'Pool' && q.c.poolState === 'Active' && !q.c.batchOf && !tried.has(q.c.id))
      if (i < 0) return null
      const { c } = queue.splice(i, 1)[0]
      const batch = S.clients.filter((x) => x.stage === 'Pool' && x.batchOf === rmId)
      if (batch.length >= 20) batch[batch.length - 1].batchOf = null
      c.batchOf = rmId
      return c
    },
  }
}
