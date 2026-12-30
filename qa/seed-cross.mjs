// Cross-server seed checker (BUILD_PLAN Phase 1): what the two generated seeds must agree on, and the facts about one
// person that only show when both servers are put together.
// Usage: node qa/seed-cross.mjs [unregistered.json] [registered.json] [tp-seed.json]      Exit code 1 when any rule fails.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const U = JSON.parse(fs.readFileSync(process.argv[2] || path.join(ROOT, 'services/u-api/seed/pdms-db.json'), 'utf8'))
const R = JSON.parse(fs.readFileSync(process.argv[3] || path.join(ROOT, 'services/r-api/seed/idms-db.json'), 'utf8'))
const TP = JSON.parse(fs.readFileSync(process.argv[4] || path.join(ROOT, 'services/tp-sim/seed/seed.generated.json'), 'utf8'))
const NOW = Date.parse(U.meta.generatedAt); const START = U.meta.windowStart; const DAY = 86400000
const results = []; const rule = (id, title, bad) => results.push({ id, title, n: bad.length, ex: bad.slice(0, 3) })
const hm = (t) => { const d = new Date(t); return d.getHours() * 60 + d.getMinutes() }
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }
const BLOCKS = [[11 * 60 + 30, 12 * 60 + 30], [16 * 60 + 30, 17 * 60 + 30]]

// X01 one user directory
const key = (u) => JSON.stringify([u.id, u.name, u.mhf_id, u.role, u.reportsTo, u.active])
const ku = new Map(U.users.map((u) => [u.id, key(u)])); const kr = new Map(R.users.map((u) => [u.id, key(u)]))
rule('X01', 'both servers have the same users (id, name, employee id, role, reports-to, active): the shared directory', [...ku.keys(), ...kr.keys()].filter((id, i, a) => a.indexOf(id) === i && ku.get(id) !== kr.get(id)).map((id) => `${id} differs`))

// X02 every registered group has its counterpart, and the other way round
// B2B: no family concept. Each registered BA has exactly one read-only "Registered" marker on the unregistered server.
const fam = new Map(); for (const c of U.clients) if (c.stage === 'Registered') { if (fam.has(c.familyId)) fam.set(c.familyId, 'DUP'); else fam.set(c.familyId, c) }
const regFam = new Map(); for (const c of R.clients) { if (regFam.has(c.familyId)) regFam.set(c.familyId, 'DUP'); else regFam.set(c.familyId, c) }
const pair = []
for (const [f, ba] of regFam) { const rec = fam.get(f); if (ba === 'DUP') pair.push(`${f} on two BAs (keys must be unique: no families)`); else if (!rec) pair.push(`BA ${ba.id} (${f}) has no Registered marker`); else if (rec === 'DUP') pair.push(`${f} on two markers`) }
for (const [f, rec] of fam) if (rec !== 'DUP' && !regFam.has(f)) pair.push(`marker ${rec.id} (${f}) has no BA`)
for (const c of U.clients) if (['Investor Family', 'Unassigned Family'].includes(c.stage)) pair.push(`${c.id} still uses the family stage ${c.stage}`)
rule('X02', 'every registered BA has exactly one Registered marker on the unregistered server, every marker has its BA, and no family stage remains', pair)

// X03 the marker is a frozen, data-free snapshot of the registration
const ag = []
for (const [f, ba] of regFam) {
  const rec = fam.get(f); if (!rec || rec === 'DUP' || ba === 'DUP') continue
  if (rec.assignedTo !== rec.registeredBy) ag.push(`${f}: marker owner ${rec.assignedTo} must stay the registering RM ${rec.registeredBy}`)
  if (rec.registeredBy !== ba.sourceIs) ag.push(`${f}: registered by ${rec.registeredBy} here vs ${ba.sourceIs} there`)
  if (rec.registeredAt !== ba.registeredAt) ag.push(`${f}: registration time differs`)
  if (rec.members.length !== ba.members.length) ag.push(`${f}: ${rec.members.length} names on the marker vs ${ba.members.length} BA members (the whole record registers)`)
  for (const s of rec.members) { if (!s.investor || !ba.members.some((m) => m.cid === s.investor.cid)) ag.push(`${f}: marker member not on the BA`); else if (s.investor.handoverId !== ba.handoverIds[0]) ag.push(`${f}: handover id differs`); if ((s.contacts || []).length || (s.emails || []).length || s.pan) ag.push(`${f}: a marker still carries contact data`) }
}
rule('X03', 'markers: frozen with the registering RM, registered by the BA\'s source RM at the same moment, the whole record with its handover id, and no contact data', ag)
// X04 a person is on one server only
const un = new Map(); for (const c of U.clients) for (const m of c.members) { for (const x of m.contacts || []) un.set(x.mobile, c.id); if (m.pan) un.set(m.pan, c.id) }
const both = []
for (const c of R.clients) for (const m of c.members) { for (const x of m.contacts || []) if (un.has(x.mobile)) both.push(`mobile ${x.mobile} on ${c.id} and ${un.get(x.mobile)}`); if (m.pan && un.has(m.pan)) both.push(`PAN ${m.pan} on ${c.id} and ${un.get(m.pan)}`) }
rule('X04', 'no mobile number or PAN is on both servers (a registered BA\'s data left the unregistered side)', both)

// X05 one call at a time per RM across both servers; each server in its own part of the day
const all = [...U.calls.map((x) => ({ ...x, s: 'U' })), ...R.calls.map((x) => ({ ...x, s: 'R' }))].sort((a, b) => a.at - b.at)
const byUser = new Map(); for (const x of all) { if (!byUser.has(x.madeBy)) byUser.set(x.madeBy, []); byUser.get(x.madeBy).push(x) }
const ov = []
for (const [u, list] of byUser) { for (let i = 1; i < list.length; i++) if (list[i].at < list[i - 1].at + list[i - 1].duration * 1000) ov.push(`${u}: ${list[i - 1].s} ${list[i - 1].id} overlaps ${list[i].s} ${list[i].id}`) }
for (const x of all) { const m = hm(x.at); const end = hm(x.at + x.duration * 1000); const inB = BLOCKS.some(([a, b]) => m >= a && end <= b); const touch = BLOCKS.some(([a, b]) => m < b && end > a); if (x.s === 'R' && !inB) ov.push(`BA call ${x.id} outside the blocks`); if (x.s === 'U' && touch) ov.push(`unregistered call ${x.id} inside a BA block`) }
rule('X05', 'an RM is never on two calls at once across both servers; BA calls sit in the two BA blocks, the rest of the day is for Pool / Prospect / Lead', ov)

// X06 about 100 calls a day, in total
const vol = new Map(); for (const x of all) { if (x.preHistory) continue; const k = `${x.madeBy}|${ymd(x.at)}`; vol.set(k, (vol.get(k) || 0) + 1) }
const wk = []; const today = new Date(NOW).setHours(0, 0, 0, 0)
for (const [k, n] of vol) { const [, d] = k.split('|'); const [y, m, dd] = d.split('-').map(Number); const t = new Date(y, m, dd); if (t.getDay() >= 1 && t.getDay() <= 5 && t.getTime() !== today) wk.push(n) }
const avg = wk.reduce((a, b) => a + b, 0) / (wk.length || 1); const mx = Math.max(...wk)
rule('X06', `calls per RM per weekday, both servers together: average ${avg.toFixed(0)} (expected 85-115), highest ${mx} (limit 140)`, [...(avg < 85 || avg > 115 ? [`average ${avg.toFixed(1)}`] : []), ...(mx > 140 ? [`highest ${mx}`] : [])])

// X07 the platform feed knows every BA member and their RM
const tp = new Map(TP.clients.map((c) => [c.cid, c])); const usr = new Map(R.users.map((u) => [u.id, u])); const pf = []
for (const c of R.clients) for (const m of c.members) {
  const p = tp.get(m.cid); if (!p) { pf.push(`${m.cid} missing`); continue }
  if (c.stage === 'Investor' && p.advisorMhfId && p.advisorMhfId !== usr.get(c.sourceIs)?.mhf_id) pf.push(`${m.cid}: platform advisor ${p.advisorMhfId} vs source RM ${usr.get(c.sourceIs)?.mhf_id}`)
  if (p.platformFamilyId !== c.platformFamilyId) pf.push(`${m.cid}: platform family differs`)
}
rule('X07', 'every BA member is on the platform feed with the same family and the RM who registered them', pf)

// X08 BAs that registered during the window: converted after the last call, once
const rw = []
for (const c of R.clients) {
  if (!(c.registeredAt > START)) continue
  const rec = fam.get(c.familyId); if (!rec || rec === 'DUP') continue
  const last = Math.max(0, ...U.calls.filter((x) => x.clientId === rec.id).map((x) => x.at + x.duration * 1000))
  if (c.registeredAt < last) rw.push(`${c.id}: registered at ${new Date(c.registeredAt).toISOString()} before the last unregistered call`)
  if (!U.activities.some((a) => a.clientId === rec.id && a.at === c.registeredAt && /registered as a BA/.test(a.text))) rw.push(`${rec.id}: no conversion entry at the registration time`)
  if (U.events.some((e) => e.clientId === rec.id && !e.cancelled && e.start > c.registeredAt)) rw.push(`${rec.id}: still has a future follow-up`)
  if (R.calls.some((x) => x.clientId === c.id && x.at < c.registeredAt)) rw.push(`${c.id}: called as a BA before it registered`)
}
rule('X08', 'a Lead that registered in the window was converted after its last call, with no follow-up left open and no BA call before registration', rw)

// X09-X12 1-Many meets: the meeting service seed and both websites agree
const { sessionDates } = await import('../packages/core-ui/src/meet/recurrence.js')
const MEETF = path.join(ROOT, 'services/meet-sim/seed/meet-db.json')
if (fs.existsSync(MEETF)) {
  const MD = JSON.parse(fs.readFileSync(MEETF, 'utf8'))
  const meetsById = new Map(MD.meets.map((m) => [m.meetId, m]))
  const AUD = { prospect: 'unregistered', investor: 'registered' }
  const SITES = [['prospect', U], ['investor', R]]
  const a9 = []
  for (const m of MD.meets) { if (m.audience !== AUD[m.createdSite]) a9.push(`${m.meetId} audience ${m.audience} on a ${m.createdSite} meet`); const n = MD.registrations.filter((g) => g.meetId === m.meetId && g.status === 'approved').length; if (n > 495) a9.push(`${m.meetId} has ${n} registrations (cap 495)`) }
  for (const [site, S] of SITES) for (const inv of S.meetInvites || []) { const m = meetsById.get(inv.meetId); if (!m) a9.push(`invite ${inv.id} for unknown meet ${inv.meetId}`); else if (m.createdSite !== site) a9.push(`invite ${inv.id} on ${site} for a ${m.createdSite} meet (audiences never mix)`) }
  for (const g of MD.registrations) { const m = meetsById.get(g.meetId); if (m && g.site !== m.createdSite) a9.push(`registration ${g.registrationId} from ${g.site} on a ${m.createdSite} meet`) }
  rule('X09', 'each meet serves only the server that created it (audience unregistered / registered), never more than 495 registrations', a9)

  const a10 = []
  const regById = new Map(MD.registrations.map((g) => [g.registrationId, g]))
  for (const [site, S] of SITES) {
    const active = (S.meetInvites || []).filter((i) => i.state === 'active')
    for (const inv of active) { const g = regById.get(inv.registrationId); if (!g) a10.push(`invite ${inv.id} has no registration`); else if (g.status !== 'approved' || g.site !== site || g.externalRef !== `${site}:${inv.clientId}:${inv.memberKey}`) a10.push(`invite ${inv.id} does not match registration ${g.registrationId}`) }
    const ids = new Set(active.map((i) => i.registrationId))
    for (const g of MD.registrations.filter((x) => x.site === site && x.status === 'approved')) if (!ids.has(g.registrationId)) a10.push(`registration ${g.registrationId} has no active invite on ${site}`)
  }
  rule('X10', 'every active invite has its approved registration (same site and person) and every approved registration has its invite', a10)

  const a11 = []
  const RESP = ['Will attend', 'Call back later', 'Not interested in this meet', 'Already registered']
  for (const [, S] of SITES) {
    for (const x of S.calls.filter((c) => c.aboutMeet)) {
      const m = meetsById.get(x.aboutMeet); if (!m) { a11.push(`call ${x.id} about unknown meet`); continue }
      const end = m.start + m.duration * 60000
      const logged = x.at + (x.duration || 0) * 1000 // the app offers the meet when the call is logged, after it ends
      if (logged < m.start - 5 * DAY || x.at > end + 3 * DAY) a11.push(`call ${x.id} about ${m.meetId} outside 5 days before / 3 days after`)
      if (!S.events.some((e) => e.type === 'Bulk Meet' && e.bulkMeetId === m.meetId && e.clientId === x.clientId)) a11.push(`call ${x.id}: the record was never added to ${m.meetId}`)
      if (x.subStatus !== 'Bulk meet' || !RESP.includes(x.meetResponse)) a11.push(`call ${x.id} about a meet without the "Bulk meet" outcome and a response`)
      if (x.meetResponse === 'Call back later' && !S.events.some((e) => e.clientId === x.clientId && e.type === 'Call Follow-up' && e.start === x.meetCallbackAt)) a11.push(`call ${x.id}: call back later without its follow-up`)
    }
    for (const e of S.events.filter((y) => y.type === 'Bulk Meet' && y.bulkResponses)) {
      const c = S.clients.find((y) => y.id === e.clientId)
      for (const [key, resp] of Object.entries(e.bulkResponses)) {
        if (resp.response !== 'Will attend') continue
        const has = (S.meetInvites || []).some((i) => i.meetId === e.bulkMeetId && i.clientId === e.clientId && i.memberKey === key)
        const mem = c?.members.find((m) => m.key === key)
        if (!has && (mem?.emails || []).length && c?.stage !== 'Registered') a11.push(`${e.clientId}: ${key} will attend ${e.bulkMeetId} and has an email but was not registered`)
      }
    }
  }
  rule('X11', '"Bulk meet" calls: within 5 days before to 3 days after the meet, on a record added to it, with a response; Will attend leads to a registration when the person has an email', a11)

  const a12 = []
  for (const [, S] of SITES) for (const inv of (S.meetInvites || []).filter((i) => i.state === 'active')) {
    const m = meetsById.get(inv.meetId); if (!m) continue
    if (m.status === 'ended' && !inv.attendance) a12.push(`invite ${inv.id}: meet ended but no attendance`)
    if (m.status !== 'ended' && inv.attendance) a12.push(`invite ${inv.id}: attendance before the meet ended`)
    const g = regById.get(inv.registrationId)
    if (inv.attendance?.attended && !(g?.sessions || []).length) a12.push(`invite ${inv.id}: attended with no join session`)
    for (const s of g?.sessions || []) if (s.join < m.actualStart - 10 * 60000 || s.leave > m.actualEnd + 60000) a12.push(`registration ${g.registrationId}: session outside the meet`)
  }
  rule('X12', 'attendance exists exactly for ended meets and matches the join sessions from the meeting service', a12)

  // X14-X16 recurring 1-Many meets (product owner 28 Dec 2026)
  const series = new Map()
  for (const m of MD.meets.filter((x) => x.seriesId)) { if (!series.has(m.seriesId)) series.set(m.seriesId, []); series.get(m.seriesId).push(m) }
  const a14 = []; const a15 = []; const a16 = []
  if (!series.size) a14.push('no recurring meet in the seed')
  for (const [id, list] of series) {
    list.sort((a, b) => a.occurrence - b.occurrence)
    const [first] = list; const dates = sessionDates(first.start, first.recurrence)
    if (list.length !== dates.length) a14.push(`${id}: ${list.length} sessions, the rule gives ${dates.length}`)
    list.forEach((m, i) => {
      if (m.occurrence !== i + 1 || (i && m.start <= list[i - 1].start) || m.start !== dates[i]) a14.push(`${m.meetId}: session ${m.occurrence} is not on the rule's date`)
      for (const k of ['topic', 'meetType', 'audience', 'createdSite', 'registration', 'duration']) if (m[k] !== first[k]) a14.push(`${m.meetId}: ${k} differs within the series`)
    })
    const ids = new Set(list.map((m) => m.meetId))
    const regs = MD.registrations.filter((g) => ids.has(g.meetId) && g.status === 'approved')
    const byPerson = new Map(); for (const g of regs) byPerson.set(g.externalRef, [...(byPerson.get(g.externalRef) || []), g.meetId])
    if (first.registration === 'one') for (const [ref, on] of byPerson) { if (on.length > 1) a15.push(`${ref}: ${on.join(', ')}`) }
    if (first.registration === 'all') {
      if (!byPerson.size) a16.push(`${id}: nobody registered`)
      const S = first.createdSite === 'prospect' ? U : R
      for (const [ref, on] of byPerson) {
        const [, clientId, memberKey] = ref.split(':')
        // a person who registers once the series has begun is registered for the sessions still to come (29 Dec 2026)
        const since = Math.min(...regs.filter((g) => g.externalRef === ref).map((g) => g.createdAt ?? g.at ?? 0))
        for (const m of list.filter((x) => x.start > since)) if (!on.includes(m.meetId) || !(S.meetInvites || []).some((i) => i.meetId === m.meetId && i.clientId === clientId && i.memberKey === memberKey && i.state === 'active')) a16.push(`${ref}: no invitation for ${m.meetId}`)
      }
    }
  }
  rule('X14', 'the sessions of a series share its settings and fall on increasing dates given by its repeat rule', a14)
  rule('X15', 'registration "for one session": a person has at most one registration in the series', a15)
  rule('X16', 'registration "once for all sessions": each registrant has an invitation for every session', a16)
}
// X13 L&D: statuses, eligibility of open enrolments, Learning help tasks (B2B_08)
{
  const EN = ['Active', 'Waiting for help', 'Paused', 'Completed', 'Ended', 'Opted out', 'Moved']
  const ST = ['Not sent', 'Sent', 'Opened', 'Awaiting reply', 'Awaiting score', 'More time asked', 'Completed', 'Not passed', 'Skipped']
  const OK_STAGE = { U: ['Prospect', 'Lead'], R: ['Investor'] }
  const a13 = []
  for (const [k, S] of [['U', U], ['R', R]]) {
    const cl = new Map(S.clients.map((c) => [c.id, c]))
    for (const en of S.lndEnrolments || []) {
      if (!EN.includes(en.status)) a13.push(`${en.id} status ${en.status}`)
      for (const s of en.steps || []) if (!ST.includes(s.status)) a13.push(`${en.id} step status ${s.status}`)
      const c = cl.get(en.clientId); if (!c) { a13.push(`${en.id} on a missing record`); continue }
      if (['Active', 'Waiting for help', 'Paused'].includes(en.status) && !OK_STAGE[k].includes(c.stage)) a13.push(`${en.id} still open on a ${c.stage} record (should end as Moved)`)
    }
    for (const tk of S.tasks.filter((x) => x.lnd)) {
      if (!tk.system || tk.createdBy != null || !/^Learning help: call /.test(tk.title) || !['High', 'Medium'].includes(tk.priority)) a13.push(`task ${tk.id} is not a proper Learning help task`)
      if (!(S.lndEnrolments || []).some((e) => e.id === tk.lnd.enrolmentId)) a13.push(`task ${tk.id} for a missing enrolment`)
    }
  }
  rule('X13', 'L&D: enrolment and step statuses from the agreed lists, open enrolments only on eligible records, Learning help tasks system-made for an existing enrolment', a13)
}
let failed = 0
console.log(`Cross-server seed check  (unregistered ${U.clients.length} records, registered ${R.clients.length} BAs, platform ${TP.clients.length} people)\n`)
for (const r of results) { const ok = r.n === 0; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${r.id}  ${r.title}${ok ? '' : `  [${r.n}]`}`); if (!ok) for (const e of r.ex) console.log(`       - ${e}`) }
console.log(`\n${results.length - failed}/${results.length} rules passed`)
process.exit(failed ? 1 : 0)
