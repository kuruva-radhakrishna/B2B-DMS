// Seed integrity checker for the REGISTERED B2B (BUILD_PLAN Phase 1). Reads the generated state and the platform
// feed seed and re-derives the rules from the data alone (no app code), like qa/seed-integrity.mjs does for the other side.
// Usage: node qa/seed-integrity-registered.mjs [state.json] [tp-seed.json]      Exit code 1 when any rule fails.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = process.argv[2] || path.join(ROOT, 'services/r-api/seed/idms-db.json')
const tpFile = process.argv[3] || path.join(ROOT, 'services/tp-sim/seed/seed.generated.json')
const S = JSON.parse(fs.readFileSync(file, 'utf8')); const TP = JSON.parse(fs.readFileSync(tpFile, 'utf8'))
const NOW = Date.parse(S.meta.generatedAt); const START = S.meta.windowStart; const DAY = 86400000
const addMonths = (t, m) => { const d = new Date(t); d.setMonth(d.getMonth() + m); return d.getTime() }
const results = []; const rule = (id, title, bad) => results.push({ id, title, n: bad.length, ex: bad.slice(0, 3) })
const users = new Map(S.users.map((u) => [u.id, u])); const clients = new Map(S.clients.map((c) => [c.id, c]))
const dupes = (arr, key) => { const seen = new Set(); const d = []; for (const x of arr) { const k = key(x); if (seen.has(k)) d.push(k); seen.add(k) } return d }
const byClient = (list) => { const m = new Map(); for (const x of list) { if (!m.has(x.clientId)) m.set(x.clientId, []); m.get(x.clientId).push(x) } return m }
const callsBy = byClient(S.calls), actsBy = byClient(S.activities), evBy = byClient(S.events)
const hm = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes() }
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }
const BLOCKS = [[11 * 60 + 30, 12 * 60 + 30], [16 * 60 + 30, 17 * 60 + 30]]

// B01 ids and references
const ref = []
for (const c of S.clients) if (c.assignedTo && !users.has(c.assignedTo)) ref.push(`BA ${c.id} -> ${c.assignedTo}`)
for (const x of S.calls) { if (!clients.has(x.clientId)) ref.push(`call ${x.id} client`); if (!users.has(x.madeBy)) ref.push(`call ${x.id} user`) }
for (const e of S.events) { if (e.clientId && !clients.has(e.clientId)) ref.push(`event ${e.id} client`); for (const a of e.attendees || []) if (!users.has(a)) ref.push(`event ${e.id} attendee`) }
for (const d of S.deals) { if (!clients.has(d.clientId)) ref.push(`deal ${d.id} client`); if (!users.has(d.createdBy)) ref.push(`deal ${d.id} creator`) }
for (const m of [...S.wa, ...S.emails]) if (!clients.has(m.clientId)) ref.push(`message ${m.id} client`)
for (const a of S.activities) if (!clients.has(a.clientId)) ref.push(`activity ${a.id} client`)
for (const n of S.notes) if (n.clientId && !clients.has(n.clientId)) ref.push(`note ${n.id} client`)
rule('B01a', 'ids are unique (BAs, calls, events, deals, users, notes, tasks, messages)', [...dupes(S.clients, (x) => x.id), ...dupes(S.calls, (x) => x.id), ...dupes(S.events, (x) => x.id), ...dupes(S.deals, (x) => x.id), ...dupes(S.users, (x) => x.id), ...dupes(S.notes, (x) => x.id), ...dupes(S.tasks, (x) => x.id), ...dupes([...S.wa, ...S.emails], (x) => x.id)])
rule('B01b', 'every reference points to an existing user or record', ref)

// B02 ownership and Book Code
const own = []
for (const c of S.clients) {
  if (c.stage === 'Investor') { const u = users.get(c.assignedTo); if (!u || !u.active || u.role !== 'IS') own.push(`${c.id} held by ${c.assignedTo}`); else if (!u.dataCodes.includes(c.dataCode)) own.push(`${c.id} Book Code ${c.dataCode} is not one of ${u.name}'s (${u.dataCodes})`) }
  else if (c.stage === 'Unassigned') { if (c.assignedTo) own.push(`${c.id} in the Queue but owned`); if (!c.unassignedSince) own.push(`${c.id} in the Queue without a date`) }
  else if (c.stage === 'Junk') { if (c.assignedTo) own.push(`${c.id} Junk but owned`); if (c.movedFrom !== 'Unassigned') own.push(`${c.id} Junk from ${c.movedFrom}: only the Queue can be junked`) }
  else own.push(`${c.id} has stage ${c.stage}`)
  if (c.callLockBy) own.push(`${c.id} call-locked`)
}
rule('B02', 'a BA is held by an active RM under that RM\'s own Book Code; Queue and Junk BAs are unowned; only Queue BAs reach Junk', own)

// B03 the 6+6 clock and the 90-day New BA clock
const ck = []
for (const c of S.clients) {
  const last = c.lastInvDate
  if (c.stage === 'Investor') {
    if (c.invStatus === 'Prospect') { if (last) ck.push(`${c.id} New BA with a transaction`); if (NOW - c.invClockStart > 90 * DAY + DAY) ck.push(`${c.id} New BA for ${Math.floor((NOW - c.invClockStart) / DAY)} days (limit 90)`) }
    else if (c.invStatus === 'Active') { if (!last || addMonths(last, 6) < NOW) ck.push(`${c.id} Active but last transaction ${last ? Math.floor((NOW - last) / DAY) + ' days ago' : 'never'}`) }
    else if (c.invStatus === 'Inactive') {
      if (!last) ck.push(`${c.id} Inactive without a transaction`)
      else if (c.reassignedUntil) { if (c.reassignedUntil < NOW) ck.push(`${c.id} reassigned window over but still held`) }
      else { if (addMonths(last, 6) >= NOW) ck.push(`${c.id} Inactive before month 6`); if (addMonths(last, 12) < NOW) ck.push(`${c.id} Inactive past month 12 (should be in the Queue)`) }
    } else ck.push(`${c.id} status ${c.invStatus}`)
  }
  if (c.stage === 'Unassigned') {
    if (last) { if (c.unassignedSince < addMonths(last, 12) - 2 * DAY) ck.push(`${c.id} moved to the Queue before month 12`) } else if (c.unassignedSince < c.invClockStart + 88 * DAY) ck.push(`${c.id} New BA moved to the Queue before 90 days`)
  }
}
rule('B03', 'New BA 90 days; Active within 6 months of the last transaction; Inactive 6-12 months (or a fresh 6-month window after reassignment); Queue only after month 12', ck)

// B04 agreement with the platform feed
const tp = new Map(TP.clients.map((c) => [c.cid, c])); const pa = []
for (const c of S.clients) {
  const p = tp.get(c.cid); if (!p) { pa.push(`${c.id} not on the platform feed`); continue }
  const inv = p.investments; const lastTx = inv.length ? Math.max(...inv.map((x) => x.date)) : null; const sum = inv.reduce((s, x) => s + x.amount, 0)
  if ((c.lastInvDate || null) !== lastTx) pa.push(`${c.id} last transaction ${c.lastInvDate} vs platform ${lastTx}`)
  if ((c.totalInvested || 0) !== sum) pa.push(`${c.id} total ${c.totalInvested} vs platform ${sum}`)
  if (c.pan && p.pan !== c.members[0].pan) pa.push(`${c.id} PAN differs`)
  if (inv.some((x) => x.date > NOW)) pa.push(`${c.id} platform transaction in the future`)
  if (inv.some((x) => x.date < p.registeredAt)) pa.push(`${c.id} platform transaction before registration`)
  for (const m of c.members) if (!tp.has(m.cid) || tp.get(m.cid).pan !== m.pan) pa.push(`${c.id} member ${m.cid} missing or different on the platform`)
}
rule('B04', 'each BA\'s last transaction, total and PAN equal the platform feed; no transaction before registration or in the future', pa)

// B05 call validity and the BA outcome list
const NCR = new Set(['Ringing', 'Busy', 'Out of Circle', 'Invalid Number', 'Congestion', 'Switched Off', 'Out of Coverage', 'Reject'])
const OUT = new Set(['Disconnected', 'Followup', 'Not Interested', 'Passive Communication', 'Interested', 'Bulk meet'])
const cv = []
for (const x of S.calls) {
  if (x.status === 'Connected') { if (!(x.duration >= 1)) cv.push(`${x.id} no duration`); if (!OUT.has(x.subStatus)) cv.push(`${x.id} outcome ${x.subStatus}`); if (!x.comment?.trim()) cv.push(`${x.id} no comment`) }
  else if (x.status === 'Not Connected') { if (x.duration !== 0 || !NCR.has(x.subStatus)) cv.push(`${x.id} bad not-connected log`) } else cv.push(`${x.id} status ${x.status}`)
  if (x.at > NOW || x.at < START) cv.push(`${x.id} outside the window`)
  if (x.stageAtCall !== 'Investor') cv.push(`${x.id} stage at call ${x.stageAtCall}`)
}
rule('B05', 'every call is a valid log with an outcome from the Registered BA list (no Wrong Number)', cv)

// B06 Followup / Interested <-> event
const fe = []
for (const x of S.calls) if (x.status === 'Connected' && ['Followup', 'Interested'].includes(x.subStatus)) { if (!(evBy.get(x.clientId) || []).some((e) => e.type === 'Call Follow-up' && e.createdBy === x.madeBy && e.createdAt >= x.at - 1000 && e.createdAt <= x.at + x.duration * 1000 + 15 * 60000)) fe.push(`call ${x.id} has no event`) }
for (const e of S.events) { if (e.type !== 'Call Follow-up' || e.opening) continue; if (!(callsBy.get(e.clientId) || []).some((x) => x.status === 'Connected' && (x.subStatus === 'Bulk meet' ? x.meetResponse === 'Call back later' && x.meetCallbackAt === e.start : true) && ['Followup', 'Interested', 'Bulk meet'].includes(x.subStatus) && x.madeBy === e.createdBy && e.createdAt >= x.at - 1000 && e.createdAt <= x.at + x.duration * 1000 + 15 * 60000)) fe.push(`event ${e.id} has no call`) }
rule('B06', 'every connected Followup / Interested call has its event, and every follow-up event has its call', fe)

// B07 when and who
const byUser = new Map(); for (const x of S.calls) { if (!byUser.has(x.madeBy)) byUser.set(x.madeBy, []); byUser.get(x.madeBy).push(x) }
const tm = []; const vol = new Map()
for (const [u, list] of byUser) {
  list.sort((a, b) => a.at - b.at)
  for (let i = 1; i < list.length; i++) if (list[i].at < list[i - 1].at + list[i - 1].duration * 1000) tm.push(`${u}: ${list[i - 1].id} overlaps ${list[i].id}`)
  for (const x of list) {
    const m = hm(x.at); const end = hm(x.at + x.duration * 1000)
    if (!BLOCKS.some(([a, b]) => m >= a && end <= b)) tm.push(`${x.id} at ${new Date(x.at).toTimeString().slice(0, 5)} is outside the BA call blocks`)
    if (new Date(x.at).getDay() === 0) tm.push(`${x.id} on a Sunday`)
    if (users.get(u)?.role !== 'IS') tm.push(`${x.id} by ${users.get(u)?.role}`)
    const c = clients.get(x.clientId); const held = (c.ownershipHistory || []).some((h) => h.userId === u && h.from <= x.at && (!h.to || h.to >= x.at))
    if (!held) tm.push(`${x.id}: ${u} did not own ${c.id} at that time`)
    const k = `${u}|${ymd(x.at)}`; vol.set(k, (vol.get(k) || 0) + 1)
  }
}
rule('B07', 'calls are one at a time, inside the two BA call blocks, never on a Sunday, by an RM who owned the BA at that moment', tm)
const wk = []; for (const [k, n] of vol) { const [u, d] = k.split('|'); const [y, m, dd] = d.split('-').map(Number); const t = new Date(y, m, dd); if (t.getDay() >= 1 && t.getDay() <= 5 && t.getTime() !== new Date(NOW).setHours(0, 0, 0, 0)) wk.push(n) }
const avg = wk.reduce((a, b) => a + b, 0) / (wk.length || 1)
rule('B08', `calls to BAs per RM per weekday: average ${avg.toFixed(0)} (expected 15-32)`, avg < 15 || avg > 32 ? [`average ${avg.toFixed(1)}`] : [])

// B09 deals
const dl = []; const dealsBy = byClient(S.deals)
const rowOk = (r) => { if (!r.product || !(r.amount > 0)) return false; if (r.product.startsWith('MF')) return !!(r.amc && r.scheme); if (r.product === 'FD') return !!(r.company && r.tenure); if (r.product === 'NCD') return !!r.issuer; return true }
for (const d of S.deals) {
  if (!d.rows.length || !d.rows.every(rowOk)) dl.push(`${d.id} has an incomplete product row`)
  if (d.total !== d.rows.reduce((s, r) => s + r.amount, 0)) dl.push(`${d.id} total is not the sum of its rows (DEAL-004)`)
  if (d.status === 'Completed' && !(d.finalAmount > 0 && d.remark?.trim())) dl.push(`${d.id} Completed without final amount and remark (DEAL-008)`)
  if (d.status === 'Rejected' && !d.remark?.trim()) dl.push(`${d.id} Rejected without a remark`)
  if (d.status === 'Scheduled' && d.end < NOW) dl.push(`${d.id} Scheduled but over (should be Expired, DEAL-009)`)
  if (d.status === 'Expired' && d.end >= NOW) dl.push(`${d.id} Expired but not over`)
  if (!['Scheduled', 'Completed', 'Rejected', 'Expired'].includes(d.status)) dl.push(`${d.id} status ${d.status}`)
}
for (const [cid, list] of dealsBy) { list.sort((a, b) => a.start - b.start); for (let i = 1; i < list.length; i++) if (list[i].start - list[i - 1].start < 60000) dl.push(`${cid}: deals less than a minute apart (DEAL-011)`) }
rule('B09', 'deals follow DEAL-004/008/009/011: complete rows, total = sum, Completed has amount and remark, Scheduled never in the past', dl)

// B10 messaging windows
const mw = []
for (const m of S.wa) {
  // company/system messages (L&D steps, bulk-meet automatic messages): not held by the RM's 12-hour window (MSG-010)
  if (m.direction === 'Sent' && (m.sentBy === 'system' || m.auto)) {
    // a Broadcasts send (incl. the product-update lists, 28 Dec 2026): Broadcasts' own rules, approved template inside the 9:00-20:00 window
    if (m.broadcastId) { const h = new Date(m.at).getHours(); if (h < 9 || h >= 20) mw.push(`WA ${m.id} broadcast at ${h}:00 (window 9-20)`); continue }
    if (!/^(lnd_|bulk_meet_)/.test(m.template || '')) mw.push(`WA ${m.id} system message with template ${m.template}`)
    const h = new Date(m.at).getHours(); if (/^lnd_/.test(m.template || '') && (h < 9 || h >= 20)) mw.push(`WA ${m.id} L&D prompt at ${h}:00 (quiet hours 9-20)`)
    continue
  }
  if (m.direction === 'Sent') { if (m.type !== 'Template') mw.push(`WA ${m.id} is ${m.type}`); else if (!(callsBy.get(m.clientId) || []).some((x) => x.status === 'Connected' && ['Followup', 'Passive Communication', 'Interested', 'Bulk meet'].includes(x.subStatus) && x.madeBy === m.sentBy && m.at >= x.at && m.at - x.at <= 12 * 3600000)) mw.push(`WA ${m.id} outside the 12-hour window`) }
  else if (!S.wa.some((x) => x.clientId === m.clientId && x.direction === 'Sent' && x.at < m.at)) mw.push(`WA ${m.id} reply with nothing before it`)
  if (!['Sent', 'Delivered', 'Read', 'Failed', 'Not on WhatsApp', 'Received'].includes(m.status)) mw.push(`WA ${m.id} status ${m.status}`)
}
for (const m of S.emails) if (m.direction === 'Sent' && m.broadcastId) { const h = new Date(m.at).getHours(); if (h < 9 || h >= 20) mw.push(`email ${m.id} broadcast at ${h}:00 (window 9-20)`) } // Broadcasts (email fallback): its own rules
else if (m.direction === 'Sent' && m.type === 'Template' && !(callsBy.get(m.clientId) || []).some((x) => x.status === 'Connected' && ['Followup', 'Passive Communication', 'Interested', 'Bulk meet'].includes(x.subStatus) && x.madeBy === m.sentBy && m.at >= x.at && m.at - x.at <= 12 * 3600000)) mw.push(`email ${m.id} outside the 12-hour window`)
rule('B10', 'template messages follow a Followup / Passive Communication / Interested call by the same RM within 12 hours', mw)

// B11 uniqueness
const seen = { m: new Map(), p: new Map(), c: new Map(), a: new Map() }; const dn = []
const chk = (map, k, owner, what) => { if (!k) return; const o = map.get(k); if (o && o !== owner) dn.push(`${what} ${k} on ${o} and ${owner}`); map.set(k, owner) }
for (const c of S.clients) for (const m of c.members) { for (const x of m.contacts || []) chk(seen.m, x.mobile, c.id, 'mobile'); chk(seen.p, m.pan, c.id, 'PAN'); chk(seen.c, m.cid, c.id, 'CID'); chk(seen.a, m.extra?.arn, c.id, 'ARN') }
rule('B11', 'no mobile number, PAN, CID or ARN appears on two BAs', dn)

// B12 history, counts, last outcome, onboarding
const hx = []
for (const x of S.calls) if (!(actsBy.get(x.clientId) || []).some((a) => a.type === 'call' && a.callId === x.id)) hx.push(`call ${x.id} has no history entry`)
for (const c of S.clients) {
  const acts = actsBy.get(c.id) || []; const cl = callsBy.get(c.id) || []
  if (!acts.some((a) => a.type === 'stage' && /Received from Prospect B2B/.test(a.text))) hx.push(`${c.id} has no registration entry`)
  if ((c.totalCalls || 0) !== (c.opening?.calls || 0) + cl.length) hx.push(`${c.id} totalCalls ${c.totalCalls} vs ${c.opening?.calls || 0} + ${cl.length}`)
  // a new owner starts with no Call Status: only calls since the current ownership began count
  const ownedFrom = c.ownershipHistory?.at(-1)?.from || 0
  const conn = cl.filter((x) => x.status === 'Connected' && x.at >= ownedFrom).sort((a, b) => a.at - b.at); if (conn.length && c.callStatus !== conn[conn.length - 1].subStatus) hx.push(`${c.id} callStatus ${c.callStatus} vs ${conn[conn.length - 1].subStatus}`)
  if (c.stage === 'Unassigned' && !acts.some((a) => /Unassigned/.test(a.text))) hx.push(`${c.id} Queue without a history entry`)
  if (c.onboarding) for (const k of ['intro', 'portal']) { const o = c.onboarding[k]; if (!['Pending', 'Done'].includes(o.state) || (o.state === 'Done' && !['RM', 'L&D'].includes(o.ranBy))) hx.push(`${c.id} onboarding ${k} invalid`) }
}
rule('B12', 'every call and the registration have history; totals and last outcome match the call log; onboarding items are valid', hx)

// B13 events, notes, tasks
const en = []
for (const e of S.events) { if (e.clientId && clients.get(e.clientId)?.stage === 'Junk' && !e.cancelled && e.type === 'Call Follow-up') en.push(`event ${e.id} on a Junk BA`); if (!e.allDay && e.end < e.start) en.push(`event ${e.id} ends before it starts`) }
for (const t of S.tasks) { if (['Completed', 'Rejected'].includes(t.status) && !t.remark?.trim()) en.push(`task ${t.id} no remark`); if (['To-Do', 'In Progress'].includes(t.status) && t.due && t.due < NOW) en.push(`task ${t.id} overdue but not Expired`) }
rule('B13', 'events, tasks and notes follow their rules', en)

// B14-B17 onboarding (product owner, 28 Dec 2026)
const INTRO_DAYS = 10
const isIntro = (e) => (e.type === '1-1 Intro' || e.tag === '1-1 Intro') && !e.cancelled
const meets = new Map((S.meetCache || []).map((m) => [m.meetId, m]))
const attendedBy = byClient((S.meetInvites || []).filter((i) => i.attendance?.attended))
const ob = []; const soon = []; const many = []; const once = []
for (const c of S.clients) {
  const intro = c.onboarding?.intro; const portal = c.onboarding?.portal
  const tx = c.members.flatMap((m) => tp.get(m.cid)?.investments || []); const first = tx.length ? Math.min(...tx.map((x) => x.date)) : null
  if (first != null || c.invStatus === 'Active' || c.invStatus === 'Inactive') for (const [k, o] of [['1-1 Intro', intro], ['Portal Training', portal]]) {
    if (o?.state !== 'Done') ob.push(`${c.id} transacted with ${k} pending`)
    else if (first != null && !(o.at < first)) ob.push(`${c.id} ${k} done after the first transaction`)
  }
  const evs = evBy.get(c.id) || []
  const intros = evs.filter(isIntro)
  if (intros.length > 1) once.push(`${c.id} has ${intros.length} 1-1 Intros`)
  if (intros.some((e) => e.end > NOW) && !(c.invStatus === 'Prospect' && intro?.state === 'Pending')) once.push(`${c.id} has a 1-1 Intro booked but is not a New BA waiting for it`)
  const attended = (attendedBy.get(c.id) || []).map((i) => meets.get(i.meetId)).filter(Boolean)
  const held = (type, at) => evs.some((e) => e.type === type && !e.cancelled && e.end === at && e.meeting?.attendance?.client?.joined)
  if (intro?.state === 'Done') {
    if (!(intro.at > c.registeredAt && intro.at - c.registeredAt <= INTRO_DAYS * DAY)) soon.push(`${c.id} 1-1 Intro ${((intro.at - c.registeredAt) / DAY).toFixed(1)} days after registration`)
    if (!intros.some((e) => e.end === intro.at) && attended.some((m) => m.actualEnd === intro.at)) many.push(`${c.id} 1-1 Intro marked from a 1-Many`)
    if (c.registeredAt >= START && !held('1-1 Intro', intro.at)) once.push(`${c.id} 1-1 Intro Done without its held meeting`)
  }
  if (portal?.state === 'Done') {
    if (intro?.state !== 'Done' || portal.at <= intro.at) ob.push(`${c.id} Portal Training before the 1-1 Intro`)
    if (c.registeredAt >= START && !held('Portal Training', portal.at) && !attended.some((m) => m.meetType === 'Portal Training' && m.actualEnd === portal.at)) once.push(`${c.id} Portal Training Done without its meeting or attendance`)
  }
}
rule('B14', 'every BA with a transaction has the 1-1 Intro and Portal Training done, each before the first transaction (intro first)', ob)
rule('B15', `the 1-1 Intro is done within ${INTRO_DAYS} days of registration`, soon)
rule('B16', 'the 1-1 Intro is never done through a 1-Many', many)
rule('B17', 'at most one 1-1 Intro per BA, booked only for a New BA waiting for it; ticks since the window have their meeting or attendance', once)

// B18 (product owner 28 Dec 2026): the weekly Portal Training is one recurring series and no past session is empty
const pt = (S.meetCache || []).filter((m) => m.meetType === 'Portal Training'); const thin = []
if (!pt.length || pt.some((m) => !m.seriesId || m.seriesId !== pt[0].seriesId)) thin.push('Portal Training meets are not one series')
for (const m of pt.filter((x) => x.status === 'ended')) {
  const regs = (S.meetInvites || []).filter((i) => i.meetId === m.meetId && i.state === 'active'); const went = regs.filter((i) => i.attendance?.attended).length
  if (regs.length < 3 || regs.length > 12 || !went) thin.push(`${m.meetId}: ${regs.length} registered, ${went} attended`)
}
rule('B18', 'every past Portal Training session has 3 to 12 registered and someone attended', thin)

// B19 (product owner 28 Dec 2026): a seeded message is as the client got it, so every {variable} in it is filled
rule('B19', 'no WhatsApp or email message has an unfilled {variable}', [...S.wa, ...S.emails].filter((x) => /\{[a-z][a-z0-9_]*\}/i.test(`${x.subject || ''} ${x.body || ''}`)).map((x) => `${x.id} (${x.template || 'free text'}) has ${`${x.subject || ''} ${x.body || ''}`.match(/\{[a-z][a-z0-9_]*\}/i)[0]}`))

let failed = 0
console.log(`Registered seed integrity: ${path.relative(ROOT, file)}  (${S.clients.length} BAs, ${S.calls.length} calls, ${S.deals.length} deals)\n`)
for (const r of results) { const ok = r.n === 0; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${r.id}  ${r.title}${ok ? '' : `  [${r.n}]`}`); if (!ok) for (const e of r.ex) console.log(`       - ${e}`) }
console.log(`\n${results.length - failed}/${results.length} rules passed`)
process.exit(failed ? 1 : 0)
