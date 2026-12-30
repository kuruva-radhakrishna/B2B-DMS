// Link step: makes the two seeds agree about every registered BA. Run after both generators.
//
// For each BA on the registered server, the unregistered server holds one read-only "Registered" marker (B2B: no family
// concept): same internal key, the members reduced to name stubs with the handover id and registration date (their data
// left with them), registeredBy = the RM who registered it. Nothing syncs back afterwards (no family log).
// BAs that registered during the window were Leads in the unregistered seed: that record becomes the marker in place, at
// the moment the registered side received it, and its still-open follow-up events are cancelled.
//   node scripts/seedgen/link.mjs [--unreg <file>] [--reg <file>] [--manifest <file>]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d }
const UNREG = arg('unreg', path.join(ROOT, 'services/u-api/seed/pdms-db.json'))
const REG = arg('reg', path.join(ROOT, 'services/r-api/seed/idms-db.json'))
const MANIFEST = arg('manifest', path.join(ROOT, 'services/r-api/seed/registrations.manifest.json'))
const U = JSON.parse(fs.readFileSync(UNREG, 'utf8')); const R = JSON.parse(fs.readFileSync(REG, 'utf8')); const origin = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
if (U.meta.linked) { console.log('already linked: regenerate the unregistered seed first (npm run seed:all)'); process.exit(1) }

function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const r = mulberry(U.meta.seed + 99)
const pick = (a) => a[Math.floor(r() * a.length)]
const int = (a, b) => a + Math.floor(r() * (b - a + 1))
const chance = (p) => r() < p
const DAY = 86400000
const NOW = Date.parse(U.meta.generatedAt)
const used = new Set(); for (const c of [...U.clients, ...R.clients]) for (const m of c.members) for (const x of m.contacts || []) used.add(x.mobile)
function mobile() { for (;;) { const m = String(pick([6, 7, 8, 9, 9, 9, 8, 7])) + String(int(100000000, 999999999)); if (!used.has(m)) { used.add(m); return m } } }
const FIRST = ['Rajesh', 'Sanjay', 'Vikram', 'Ashok', 'Deepak', 'Mahesh', 'Suresh', 'Naveen', 'Pankaj', 'Rakesh', 'Sandeep', 'Umesh', 'Vinod', 'Anil', 'Ajay', 'Manoj', 'Neha', 'Priya', 'Rekha', 'Sunita']
const userById = new Map(U.users.map((u) => [u.id, u]))
const regByCid = new Map(R.clients.map((c) => [c.cid, c]))
const recById = new Map(U.clients.map((c) => [c.id, c]))
let seq = 0; const id = (p) => `${p}-L${++seq}`
const act = (c, at, actor, type, text) => U.activities.push({ id: id('A'), clientId: c.id, at, actor, type, text })
const SOURCES = ['ARN Directory', 'Partner Referral', 'Webinar Attendees', 'Event - Mumbai 2026', 'Website Form', 'LinkedIn', 'Walk-in', 'Campaign Q4']

const stub = (m, ba, i, handoverId, at, pf) => ({ key: i === 0 ? 'p' : 'm' + i, first_name: m.first_name, middle_name: '', last_name: m.last_name, relationship: i === 0 ? 'Primary' : (m.relationship || ''), contacts: [], emails: [], addresses: [], product: [], extra: {}, investor: { handoverId, convertedAt: at, status: 'Accepted', dataRemoved: true, cid: m.cid, platformFamilyId: pf }, ...(m.clientId ? { clientId: m.clientId } : {}) })
let converted = 0; let created = 0; let cancelled = 0; let recSeq = 20000

// B2B: no family concept. A registered BA leaves one read-only "Registered" marker on the unregistered server (stage 'Registered'):
// names and ids only, never called, frozen at registration (assignedTo = registeredBy = the RM then), nothing ever syncs back to it.
// Every registration leaves the accepted handover row the live app keeps (services/handover.js applyConversion + applyAck):
// the dashboards count conversions ("Registered", Source quality, Compare) from these rows, so without them every
// conversion figure read 0 while 2,700 Registered markers existed (product owner, 28 Dec 2026).
U.handovers = U.handovers || []
const handoverRow = (o, rec, ba, members, at) => {
  const created = at - int(2, 30) * 60000
  U.handovers.push({ id: o.handoverId, clientId: rec.id, familyId: rec.familyId, memberKeys: members.map((m) => m.key), memberCount: members.length, status: 'Delivered', delivery: 'at-bridge',
    createdAt: created, sentAt: created + int(5, 60) * 1000, ackAt: at, reasonCode: null, attempts: 0, nextTryAt: created, lastError: null, hash: null,
    contractVersion: '1.0.0', convertedFromStage: 'Lead', advisorId: ba.sourceIs, actedBy: ba.sourceIs, payload: null })
}
const markerFields = (o, ba) => ({ stage: 'Registered', assignedTo: ba.sourceIs /* = registeredBy, so the app's visibility checks apply (P2a) */, registeredHandoverId: o.handoverId, batchOf: null, poolState: null, inactiveUntil: null, msgWindowUntil: null, replyWindowUntil: null, registeredAt: o.registeredAt, registeredBy: ba.sourceIs, registeredFromStage: 'Lead', handoverIds: [o.handoverId], platformFamilyId: ba.platformFamilyId, everConverted: true })
for (const o of origin) {
  const ba = regByCid.get(o.cid); if (!ba) throw new Error('manifest entry without a BA: ' + o.cid)
  const members = ba.members.map((m, i) => stub(m, ba, i, o.handoverId, o.registeredAt, ba.platformFamilyId))
  if (o.fromRecordId) { // a Lead that registered during the window: converted in place, open follow-ups cancelled
    const rec = recById.get(o.fromRecordId)
    rec.members = members
    delete rec.profiles; delete rec.baProfile; delete rec.rating // the Profile left with the BA, as the live handover does
    Object.assign(rec, markerFields(o, ba))
    for (const e of U.events) if (e.clientId === rec.id && !e.cancelled && e.start > o.registeredAt) { e.cancelled = true; cancelled++ }
    // an open learning track ends as Moved, as the app's L&D reconcile does (core-ui lnd/service.js endMoved), with its help task closed
    for (const en of U.lndEnrolments || []) {
      if (en.clientId !== rec.id || !['Active', 'Waiting for help', 'Paused'].includes(en.status)) continue
      const at = Math.max(o.registeredAt, en.startedAt || en.createdAt || 0)
      en.status = 'Moved'; en.endedAt = at; en.endedReason = 'Record registered as BA'
      ;(en.events = en.events || []).push({ at, by: null, what: 'Moved: record registered as BA' })
      const tk = en.helpTaskId && U.tasks.find((x) => x.id === en.helpTaskId && ['To-Do', 'In Progress'].includes(x.status))
      if (tk) { tk.status = 'Rejected'; tk.remark = `${tk.remark ? `${tk.remark} ` : ''}Closed by the system: The enrolment ended.`; tk.updatedAt = at }
      act(rec, at, null, 'learning', 'learning track ended: record registered as BA')
    }
    act(rec, o.registeredAt, ba.sourceIs, 'stage', 'registered as a BA. The record is now a read-only Registered marker.')
    handoverRow(o, rec, ba, members, o.registeredAt)
    converted++
  } else { // registered before the window: the marker as it was left at registration
    const rm = ba.sourceIs; const regAt = ba.registeredAt
    const importDate = regAt - int(40, 400) * DAY; const took = regAt - int(20, 200) * DAY; const leadAt = took + Math.floor((regAt - took) / 2)
    const src = pick(SOURCES)
    const rec = { id: `CRM-LEAD-2026-${++recSeq}`, familyId: ba.familyId, members, takeoverDate: took, lastCallAt: regAt - int(1, 20) * DAY, callStatus: 'Followup', unassignedSince: null, totalCalls: 0, source: src, importDate, movedFrom: null, movedOn: null, movedBy: null, counters: { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 }, ownershipHistory: [{ userId: rm, from: took, to: regAt }], documents: [], createdAt: importDate, opening: { calls: int(2, 14) }, ...markerFields(o, ba) }
    rec.totalCalls = rec.opening.calls
    U.clients.push(rec)
    act(rec, importDate, 'u_admin', 'stage', `Added to the Pool (${src} import)`)
    act(rec, took, rm, 'stage', 'moved it from Pool to Prospect')
    act(rec, leadAt, rm, 'stage', 'moved it from Prospect to Lead')
    act(rec, regAt, rm, 'stage', 'registered as a BA. The record is now a read-only Registered marker.')
    handoverRow(o, rec, ba, members, o.registeredAt)
    created++
  }
}
// one meeting-service database for both websites (each generator wrote its own part)
{
  const parts = ['prospect', 'investor'].map((s) => path.join(ROOT, `services/meet-sim/seed/part-${s}.json`)).filter((p) => fs.existsSync(p)).map((p) => JSON.parse(fs.readFileSync(p, 'utf8')))
  if (parts.length) {
    const merged = { version: 2, meets: parts.flatMap((p) => p.meets), registrations: parts.flatMap((p) => p.registrations), unregistered: [], oneToOnes: parts.flatMap((p) => p.oneToOnes || []), tokens: {}, failNext: null, seq: Math.max(...parts.map((p) => p.seq)) + 1000, settings: null, directory: {}, stats: Object.assign({}, ...parts.map((p) => p.stats || {})) }
    fs.writeFileSync(path.join(ROOT, 'services/meet-sim/seed/meet-db.json'), JSON.stringify(merged))
    console.log(`meet-sim seed: ${merged.meets.length} meets, ${merged.registrations.length} registrations`)
  }
}
U.activities.sort((a, b) => a.at - b.at)
U.meta.linked = { at: new Date().toISOString(), registeredBAs: R.clients.length, converted, created, eventsCancelled: cancelled }
fs.writeFileSync(UNREG, JSON.stringify(U)); fs.writeFileSync(REG, JSON.stringify(R))
console.log(`linked: ${converted} Leads registered in the window, ${created} markers added for earlier registrations, ${cancelled} open follow-ups cancelled; unregistered records now ${U.clients.length}`)