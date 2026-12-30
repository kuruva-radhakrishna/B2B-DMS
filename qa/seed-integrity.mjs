// Seed integrity checker (BUILD_PLAN Phase 1). Reads a generated state file and checks the business rules from
// the data alone (no app code), so it is an independent test of the generator and of any future seed.
// Usage: node qa/seed-integrity.mjs [path-to-state.json]      Exit code 1 when any rule fails.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = process.argv[2] || path.join(ROOT, 'services/u-api/seed/pdms-db.json')
const S = JSON.parse(fs.readFileSync(file, 'utf8'))
const NOW = Date.parse(S.meta?.generatedAt || new Date().toISOString())
const START = S.meta?.windowStart || 0
const DAY = 86400000
const results = []
const rule = (id, title, bad, note = '') => results.push({ id, title, n: bad.length, ex: bad.slice(0, 3), note })

const users = new Map(S.users.map((u) => [u.id, u]))
const clients = new Map(S.clients.map((c) => [c.id, c]))
const dupes = (arr, key) => { const seen = new Set(); const d = []; for (const x of arr) { const k = key(x); if (seen.has(k)) d.push(k); seen.add(k) } return d }
const byClient = (list) => { const m = new Map(); for (const x of list) { if (!m.has(x.clientId)) m.set(x.clientId, []); m.get(x.clientId).push(x) } return m }
const callsBy = byClient(S.calls), actsBy = byClient(S.activities), evBy = byClient(S.events)
const hm = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes() }
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }

// R01 unique ids and resolvable references
rule('R01a', 'ids are unique (clients, calls, events, users, notes, tasks, messages)', [
  ...dupes(S.clients, (x) => x.id), ...dupes(S.calls, (x) => x.id), ...dupes(S.events, (x) => x.id), ...dupes(S.users, (x) => x.id),
  ...dupes(S.notes, (x) => x.id), ...dupes(S.tasks, (x) => x.id), ...dupes([...S.wa, ...S.emails], (x) => x.id),
])
const badRef = []
for (const c of S.clients) if (c.assignedTo && !users.has(c.assignedTo)) badRef.push(`client ${c.id} -> ${c.assignedTo}`)
for (const x of S.calls) { if (!clients.has(x.clientId)) badRef.push(`call ${x.id} client`); if (!users.has(x.madeBy)) badRef.push(`call ${x.id} user ${x.madeBy}`) }
for (const e of S.events) { if (e.clientId && !clients.has(e.clientId)) badRef.push(`event ${e.id} client`); for (const a of e.attendees || []) if (!users.has(a)) badRef.push(`event ${e.id} attendee ${a}`); if (!users.has(e.createdBy)) badRef.push(`event ${e.id} creator`) }
for (const n of S.notes) { if (n.clientId && !clients.has(n.clientId)) badRef.push(`note ${n.id} client`); if (!users.has(n.createdBy)) badRef.push(`note ${n.id} creator`) }
for (const t of S.tasks) { if (!users.has(t.assignedTo) || !(users.has(t.createdBy) || (t.system && t.createdBy == null))) badRef.push(`task ${t.id} user`) }
for (const m of [...S.wa, ...S.emails]) { if (!clients.has(m.clientId)) badRef.push(`message ${m.id} client`) }
for (const a of S.activities) if (!clients.has(a.clientId)) badRef.push(`activity ${a.id} client`)
for (const u of S.users) if (u.reportsTo && !users.has(u.reportsTo)) badRef.push(`user ${u.id} reportsTo`)
rule('R01b', 'every reference points to an existing user / record (no name strings)', badRef)

// R02 ownership by stage
const own = []
for (const c of S.clients) {
  if (c.stage === 'Registered' && (c.assignedTo !== c.registeredBy || !c.registeredBy || !c.registeredAt || c.batchOf || c.poolState)) own.push(`${c.id} Registered marker must be frozen: assignedTo = registeredBy, registeredAt set, not in the Pool`)
  if (['Investor Family', 'Unassigned Family'].includes(c.stage)) own.push(`${c.id} uses a family stage (no family concept in B2B)`)
  if (['Pool', 'Junk'].includes(c.stage) && c.assignedTo) own.push(`${c.id} ${c.stage} owned by ${c.assignedTo}`)
  if (['Prospect', 'Lead'].includes(c.stage)) { if (!c.assignedTo) own.push(`${c.id} ${c.stage} has no owner`); else if (!users.get(c.assignedTo)?.active) own.push(`${c.id} held by inactive user ${c.assignedTo}`) }
  if (c.stage === 'Pool' && c.batchOf && c.poolState !== 'Active') own.push(`${c.id} in a batch but ${c.poolState}`)
  if (c.callLockBy) own.push(`${c.id} still call-locked`)
}
rule('R02', 'ownership matches stage (Pool and Junk unowned; Prospect/Lead owned by an active user; no stuck call lock)', own)

// R03 call record validity
const NCR = new Set(['Ringing', 'Busy', 'Out of Circle', 'Invalid Number', 'Congestion', 'Switched Off', 'Out of Coverage', 'Reject'])
const OUT = new Set(['Disconnected', 'Followup', 'Wrong Number', 'Not Interested', 'Bulk meet'])
const cv = []
for (const x of S.calls) {
  if (x.status === 'Connected') { if (!(x.duration >= 1)) cv.push(`${x.id} connected without duration`); if (!OUT.has(x.subStatus)) cv.push(`${x.id} outcome ${x.subStatus}`); if (!x.comment?.trim()) cv.push(`${x.id} no comment (CALL-007)`) }
  else if (x.status === 'Not Connected') { if (x.duration !== 0) cv.push(`${x.id} not connected but duration ${x.duration}`); if (!NCR.has(x.subStatus)) cv.push(`${x.id} reason ${x.subStatus}`) }
  else cv.push(`${x.id} status ${x.status}`)
  if (x.at > NOW) cv.push(`${x.id} in the future`)
  if (START && x.at < START && !x.preHistory) cv.push(`${x.id} before the window`); if (x.preHistory && x.at >= START) cv.push(`${x.id} earlier history inside the window`)
}
rule('R03', 'every call is a valid log (connected has duration, outcome and comment; not connected has a system reason and no duration; none in the future)', cv)

// R04 Followup <-> event, both ways
const fe = []
const fcalls = S.calls.filter((x) => x.status === 'Connected' && x.subStatus === 'Followup')
for (const x of fcalls) {
  const ok = (evBy.get(x.clientId) || []).some((e) => e.type === 'Call Follow-up' && e.createdBy === x.madeBy && e.createdAt >= x.at - 1000 && e.createdAt <= x.at + x.duration * 1000 + 15 * 60000)
  if (!ok) fe.push(`call ${x.id} (${x.clientId}) is a Followup with no event (CALL-013)`)
}
for (const e of S.events) {
  if (e.type !== 'Call Follow-up' || e.opening) continue
  const ok = (callsBy.get(e.clientId) || []).some((x) => x.status === 'Connected' && (x.subStatus === 'Bulk meet' ? x.meetResponse === 'Call back later' && x.meetCallbackAt === e.start : true) && ['Followup', 'Bulk meet'].includes(x.subStatus) && x.madeBy === e.createdBy && e.createdAt >= x.at - 1000 && e.createdAt <= x.at + x.duration * 1000 + 15 * 60000)
  if (!ok) fe.push(`event ${e.id} (${e.clientId}) has no Followup call`)
  if (e.start < e.createdAt) fe.push(`event ${e.id} starts before it was created`)
}
rule('R04', 'every connected Followup call has its event, and every follow-up event has its call (only events carried in on day 0 are exempt)', fe)

// R05 one call at a time per person; working hours; no Sundays
const byUser = new Map(); for (const x of S.calls) { if (!byUser.has(x.madeBy)) byUser.set(x.madeBy, []); byUser.get(x.madeBy).push(x) }
const ov = []; const hours = []
for (const [u, list] of byUser) {
  list.sort((a, b) => a.at - b.at)
  for (let i = 1; i < list.length; i++) if (list[i].at < list[i - 1].at + list[i - 1].duration * 1000) ov.push(`${u}: ${list[i - 1].id} overlaps ${list[i].id}`)
  for (const x of list) { const m = hm(x.at); if (m < 8 * 60 + 30 || m > 19 * 60 + 30) hours.push(`${x.id} at ${new Date(x.at).toTimeString().slice(0, 5)}`); if (new Date(x.at).getDay() === 0) hours.push(`${x.id} on a Sunday`) }
}
rule('R05a', 'nobody is on two calls at once', ov)
rule('R05b', 'calls fall in working hours (08:30-19:30) and never on a Sunday', hours)

// R06 daily volume per RM ~100, and only RMs call
const vol = new Map(); const notRm = []
for (const x of S.calls) { if (x.preHistory) continue; const u = users.get(x.madeBy); if (u?.role !== 'IS') notRm.push(`${x.id} by ${u?.role}`); const k = `${x.madeBy}|${ymd(x.at)}`; vol.set(k, (vol.get(k) || 0) + 1) }
const days = new Map(); for (const [k, n] of vol) { const d = k.split('|')[1]; if (!days.has(d)) days.set(d, []); days.get(d).push(n) }
const weekday = []; const lowHigh = []
for (const [k, n] of vol) { const [u, d] = k.split('|'); const [y, m, dd] = d.split('-').map(Number); const dow = new Date(y, m, dd).getDay(); const partial = new Date(y, m, dd).getTime() === new Date(NOW).setHours(0, 0, 0, 0); if (dow >= 1 && dow <= 5 && !partial) { weekday.push(n); if (n < 15 || n > 115) lowHigh.push(`${u} on ${d}: ${n} calls`) } }
const avg = weekday.reduce((a, b) => a + b, 0) / (weekday.length || 1)
rule('R06a', `weekday calls per RM on this server: average ${avg.toFixed(0)} (target 62-92; with registered BAs it adds up to ~100, see qa/seed-cross.mjs); none above 115 (half days and a new joiner's ramp-up give low days)`, [...(avg < 62 || avg > 92 ? [`average ${avg.toFixed(1)}`] : []), ...lowHigh])
rule('R06b', 'only RMs make calls', notRm)

// R07 a record is worked by one person at a time
const mix = []
const ownerChangeBetween = (cid, t1, t2) => (actsBy.get(cid) || []).some((a) => a.at > t1 && a.at <= t2 && ['stage', 'owner'].includes(a.type))
for (const [cid, list] of callsBy) {
  list.sort((a, b) => a.at - b.at)
  for (let i = 1; i < list.length; i++) {
    const p = list[i - 1], q = list[i]
    // a Pool record leaves one RM's batch (not connected -> Inactive Pool, or NEXT) and can land in another RM's batch on a later day
    const poolHandOver = p.stageAtCall === 'Pool' && q.stageAtCall === 'Pool' && ymd(p.at) !== ymd(q.at)
    if (p.madeBy !== q.madeBy && !poolHandOver && !ownerChangeBetween(cid, p.at, q.at)) mix.push(`${cid}: ${p.madeBy} then ${q.madeBy} with no ownership change`)
    if (p.madeBy !== q.madeBy && ymd(p.at) === ymd(q.at) && !ownerChangeBetween(cid, p.at, q.at)) mix.push(`${cid}: two people called it on ${ymd(p.at)}`)
  }
}
rule('R07', 'no record is called by two different people unless its ownership changed in between', mix)

// R08 counters and totals derive from the calls
const ct = []
for (const c of S.clients) {
  const cl = callsBy.get(c.id) || []
  const op = c.opening?.calls || 0
  if ((c.totalCalls || 0) !== op + cl.length) ct.push(`${c.id} totalCalls ${c.totalCalls} vs ${op} + ${cl.length}`)
  // A connected Followup on a Pool record creates its event first, which makes the record a Prospect before the log is saved;
  // the app does not count that converting call as a Pool call (it is not a Pool outcome: the record left the Pool).
  const pool = cl.filter((x) => x.stageAtCall === 'Pool' && !(x.status === 'Connected' && x.subStatus === 'Followup'))
  const nc = pool.filter((x) => x.status === 'Not Connected').length; const ni = pool.filter((x) => x.subStatus === 'Not Interested').length
  const k = c.counters; const opPool = c.opening?.pool ? op : 0
  if (k.poolCalls !== pool.length + opPool) ct.push(`${c.id} poolCalls ${k.poolCalls} vs ${pool.length} + ${opPool}`)
  if (c.opening?.pool ? (k.notConnected < nc || k.notConnected > nc + opPool) : k.notConnected !== nc) ct.push(`${c.id} notConnected ${k.notConnected} vs ${nc}`)
  if (c.opening?.pool ? (k.notInterested < ni || k.notInterested > ni + 1) : k.notInterested !== ni) ct.push(`${c.id} notInterested ${k.notInterested} vs ${ni}`)
}
rule('R08', 'totalCalls and the Pool/Junk counters (A1-A5 inputs) equal what the call log shows', ct)

// R09 Junk rules
const jk = []
for (const c of S.clients.filter((x) => x.stage === 'Junk')) {
  if (c.movedBy === 'System') {
    const k = c.counters
    const ok = { A1: k.notConnected >= 20, A2: k.notInterested >= 20, A3: true, A4: k.poolCalls >= 30 && !c.everConverted, A5: k.releases >= 5 }[c.junkRule]
    if (!ok) jk.push(`${c.id} junked by ${c.junkRule} but counters ${JSON.stringify(k)}`)
  }
}
for (const c of S.clients) { const k = c.counters; if (c.stage === 'Pool' && (k.notConnected >= 20 || k.notInterested >= 20 || (k.poolCalls >= 30 && !c.everConverted))) jk.push(`${c.id} is in the Pool past a Junk limit ${JSON.stringify(k)}`) }
rule('R09', 'a Junk move by the system has its rule satisfied; no Pool record sits beyond a Junk limit', jk)

// R10 clocks and cap
const ck = []; const perUser = new Map()
for (const c of S.clients) {
  if (!['Prospect', 'Lead'].includes(c.stage)) continue
  perUser.set(c.assignedTo, (perUser.get(c.assignedTo) || 0) + 1)
  // Last Called is only ever a real call (it may be the previous owner's); the 90-day clock runs from the later of it and the takeover
  const last = Math.max(c.lastCallAt || 0, c.takeoverDate || 0)
  if (NOW - last > 90 * DAY) ck.push(`${c.id} no call for ${Math.floor((NOW - last) / DAY)} days (should be back in the Pool, PL-004)`)
  if (NOW - c.takeoverDate > 730 * DAY) ck.push(`${c.id} held ${Math.floor((NOW - c.takeoverDate) / DAY)} days (PL-005)`)
  if (c.lastCallAt > NOW) ck.push(`${c.id} last call in the future`)
}
for (const [u, n] of perUser) if (n > 1500) ck.push(`${u} holds ${n} Prospects+Leads (limit 1500)`)
rule('R10', '90-day inactivity, 730-day cap and the 1,500 Prospect+Lead limit hold for every record', ck)

// R11 messaging windows
const mw = []
for (const m of S.wa) {
  // company/system messages (L&D steps, bulk-meet automatic messages) are not held by the RM's 12-hour window (MSG-010):
  // they must be approved company templates, and L&D prompts go out only in quiet hours 9:00-20:00
  if (m.direction === 'Sent' && (m.sentBy === 'system' || m.auto)) {
    // a Broadcasts send (incl. the product-update lists, 28 Dec 2026): Broadcasts' own rules, approved template inside the 9:00-20:00 window
    if (m.broadcastId) { const h = new Date(m.at).getHours(); if (h < 9 || h >= 20) mw.push(`WA ${m.id} broadcast at ${h}:00 (window 9-20)`); continue }
    if (!/^(lnd_|bulk_meet_)/.test(m.template || '')) mw.push(`WA ${m.id} system message with template ${m.template}`)
    const h = new Date(m.at).getHours(); if (/^lnd_/.test(m.template || '') && (h < 9 || h >= 20)) mw.push(`WA ${m.id} L&D prompt at ${h}:00 (quiet hours 9-20)`)
    continue
  }
  if (m.direction === 'Sent') {
    if (m.type === 'Template') {
      const ok = (callsBy.get(m.clientId) || []).some((x) => x.status === 'Connected' && ['Followup', 'Bulk meet'].includes(x.subStatus) && x.madeBy === m.sentBy && m.at >= x.at && m.at - x.at <= 12 * 3600000)
      if (!ok) mw.push(`WA ${m.id} sent with no Followup call in the previous 12 hours (MSG-001)`)
    } else mw.push(`WA ${m.id} is ${m.type}: free text needs a client reply`)
    if (!['Sent', 'Delivered', 'Read', 'Failed', 'Not on WhatsApp'].includes(m.status)) mw.push(`WA ${m.id} status ${m.status}`)
  } else { if (!(m.status === 'Received') || !S.wa.some((x) => x.clientId === m.clientId && x.direction === 'Sent' && x.at < m.at)) mw.push(`WA ${m.id} reply with nothing sent before it`) }
}
for (const m of S.emails) {
  if (m.broadcastId) { if (m.direction === 'Sent') { const h = new Date(m.at).getHours(); if (h < 9 || h >= 20) mw.push(`email ${m.id} broadcast at ${h}:00 (window 9-20)`) } } // Broadcasts (email fallback): its own rules
  else if (m.direction === 'Sent' && m.type === 'Template') { const ok = (callsBy.get(m.clientId) || []).some((x) => x.status === 'Connected' && ['Followup', 'Bulk meet'].includes(x.subStatus) && x.madeBy === m.sentBy && m.at >= x.at && m.at - x.at <= 12 * 3600000); if (!ok) mw.push(`email ${m.id} outside the 12-hour window`) }
  if (!['Sent', 'Delivered', 'Opened', 'Bounced', 'Received'].includes(m.status)) mw.push(`email ${m.id} status ${m.status}`)
}
rule('R11', 'every template message follows a Followup call by the same RM within 12 hours; statuses are valid; replies follow a sent message', mw)

// R12 numbers and PANs are unique across records
const nums = new Map(); const pans = new Map(); const dn = []
for (const c of S.clients) for (const m of c.members) { for (const x of m.contacts || []) { const o = nums.get(x.mobile); if (o && o !== c.id) dn.push(`${x.mobile} on ${o} and ${c.id}`); nums.set(x.mobile, c.id) } if (m.pan) { const o = pans.get(m.pan); if (o && o !== c.id) dn.push(`PAN ${m.pan} on ${o} and ${c.id}`); pans.set(m.pan, c.id) } }
rule('R12', 'no mobile number or PAN appears on two records', dn)

// R13 activity trail
const at = []
for (const x of S.calls) if (!(actsBy.get(x.clientId) || []).some((a) => a.type === 'call' && a.callId === x.id)) at.push(`call ${x.id} has no activity entry`)
for (const c of S.clients) {
  const acts = actsBy.get(c.id) || []
  if (!acts.length) at.push(`${c.id} has no history`)
  if (['Prospect', 'Lead'].includes(c.stage) && !acts.some((a) => a.type === 'stage' && a.text.includes(`to ${c.stage}`))) at.push(`${c.id} is a ${c.stage} but its history never says so`)
  if (c.stage === 'Junk' && !acts.some((a) => a.type === 'stage' && /Junk/.test(a.text))) at.push(`${c.id} Junk with no history`)
}
rule('R13', 'every call and every stage has its history entry', at)

// R14 events, notes, tasks
const en = []
for (const e of S.events) { if (e.clientId && clients.get(e.clientId)?.stage === 'Junk' && !e.cancelled && e.type === 'Call Follow-up') en.push(`event ${e.id} on a Junk record is not cancelled`); if (!e.allDay && e.end < e.start) en.push(`event ${e.id} ends before it starts`) }
for (const t of S.tasks) { if (['Completed', 'Rejected'].includes(t.status) && !t.remark?.trim()) en.push(`task ${t.id} ${t.status} without remark (TASK-006)`); if (['To-Do', 'In Progress'].includes(t.status) && t.due && t.due < NOW) en.push(`task ${t.id} overdue but not Expired`) }
rule('R14', 'events, tasks and notes follow their rules (Junk events cancelled, remarks on closed tasks, overdue tasks Expired)', en)

// R15 batches and the Inactive Pool
const bp = []; const batch = new Map()
for (const c of S.clients) {
  if (c.stage === 'Pool' && c.batchOf) batch.set(c.batchOf, (batch.get(c.batchOf) || 0) + 1)
  if (c.stage === 'Pool' && c.poolState === 'Inactive') { if (!c.inactiveUntil) bp.push(`${c.id} inactive with no end date`); else { const released = Math.max(0, ...(actsBy.get(c.id) || []).filter((a) => a.type === 'stage' && /Pool/.test(a.text)).map((a) => a.at)); if (c.inactiveUntil - Math.max(c.lastCallAt || 0, released) > 30 * DAY + 60000) bp.push(`${c.id} inactive for more than 30 days from its last call or release`) } }
}
for (const [u, n] of batch) if (n > 20) bp.push(`${u} holds a batch of ${n} (limit 20)`)
rule('R15', 'a Pool batch is at most 20; the Inactive Pool lasts 30 days from the call', bp)

// R16 last outcome shown on the record
const co = []
for (const c of S.clients) { const cl = (callsBy.get(c.id) || []).filter((x) => x.status === 'Connected' && x.at >= START); if (!cl.length || !['Prospect', 'Lead'].includes(c.stage)) continue; cl.sort((a, b) => a.at - b.at); const last = cl[cl.length - 1]; if (c.callStatus !== last.subStatus) co.push(`${c.id} callStatus ${c.callStatus} vs last connected ${last.subStatus}`) }
rule('R16', 'the call status on a record equals the outcome of its last connected call', co)

// ---- report
// R17 (product owner 28 Dec 2026): a seeded message is as the client got it, so every {variable} in it is filled
rule('R17', 'no WhatsApp or email message has an unfilled {variable}', [...S.wa, ...S.emails].filter((x) => /\{[a-z][a-z0-9_]*\}/i.test(`${x.subject || ''} ${x.body || ''}`)).map((x) => `${x.id} (${x.template || 'free text'}) has ${`${x.subject || ''} ${x.body || ''}`.match(/\{[a-z][a-z0-9_]*\}/i)[0]}`))

let failed = 0
console.log(`Seed integrity: ${path.relative(ROOT, file)}  (${S.clients.length} records, ${S.calls.length} calls, ${S.events.length} events)\n`)
for (const r of results) {
  const ok = r.n === 0; if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${r.id}  ${r.title}${ok ? '' : `  [${r.n}]`}`)
  if (!ok) for (const e of r.ex) console.log(`       - ${e}`)
}
console.log(`\n${results.length - failed}/${results.length} rules passed`)
process.exit(failed ? 1 : 0)
