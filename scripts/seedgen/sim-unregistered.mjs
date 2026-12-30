// Call-driven seed generator for the PROSPECT B2B (BUILD_PLAN Phase 1).
//
// It does not write records by hand. It builds a team and an "opening book" (what each RM already held on day 0), then
// REPLAYS working days: every RM makes ~100 calls a day, only to records they own, and each call goes through the REAL
// service functions of the app (startCall / endCall / saveCallLog / createEvent / releaseToPool / sendWhatsApp ...)
// against a plain in-memory store and an injectable clock. So the calls, follow-up events, stage moves, Pool/Junk
// counters, message windows and activity trail obey the same rules as the live app by construction.
//
// Usage:  node scripts/seedgen/sim-unregistered.mjs [--days 90] [--seed 20261224] [--out <file>] [--no-install]
import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { TEAM, inBaBlock, baBlockEnd, rmDay, rmProfile, seasonFactor, holidayName, JOINED, workEmail, userExtras, leaverFields, LEFT_EARLIER } from './shared.mjs'
import { makeMeets } from './meets-sim.mjs'
import { seedMeetingRecords } from './meetings-rec.mjs'
import { makeLnd } from './lnd-sim.mjs'
import { makeJunkHistory } from './junk-history.mjs'
import { fillProfiles } from './profiles.mjs'
import { prospectOptIns, sendProductUpdates } from './product-updates-sim.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d }
const DAYS = Number(arg('days', 90))
const SEED = Number(arg('seed', 20261224))
const OUT = arg('out', path.join(ROOT, 'services/u-api/seed/pdms-db.json'))
const srcRoot = path.join(ROOT, 'apps/unregistered-dms/src')
const dbShim = path.join(ROOT, 'scripts/seedgen/plain-db.mjs')
register('./loader.mjs', { parentURL: import.meta.url, data: { srcRoot, dbShim } })

// ---- deterministic randomness; no real timers (the app's 1.5 s "Delivered" timer must not fire) ----
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const r = mulberry(SEED)
Math.random = r
globalThis.setTimeout = () => 0
// F3 number check (POOL-013): every Pool draw is screened through the bridge. The seed has no bridge, and the opening
// book holds no number that Investor DMS owns, so F3 answers "No" for everything.
const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts) => {
  if (String(url).endsWith('/bridge/number-check')) {
    const items = JSON.parse(opts?.body || '{}').items || []
    return new Response(JSON.stringify({ answers: items.map((item) => ({ item, exists: 'No' })) }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  return realFetch(url, opts)
}
const pick = (a) => a[Math.floor(r() * a.length)]
const int = (a, b) => a + Math.floor(r() * (b - a + 1))
const chance = (p) => r() < p
const weighted = (pairs) => { let x = r() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { if ((x -= w) < 0) return v } return pairs[0][0] }

const { setState, useDb } = await import('./plain-db.mjs')
const fmt = await import('@mh/core-ui/format.js')
const svc = async (f) => import(pathToFileURL(path.join(srcRoot, f)).href)
const M = await svc('data/masters.js')
// A free-standing template send has no meet or link to fill from, so it uses only templates that need nothing but the name.
// Meeting and registration-link messages come from their own flows, fully filled.
const GENERAL_WA = M.WA_TEMPLATES.filter((t) => !/\{(?!name\})\w+\}/.test(t.body))
const L = await svc('services/lifecycle.js')
const C = await svc('services/calls.js')
const W = await svc('services/work.js')
const N = await svc('services/notify.js')
const A = await svc('services/access.js')
globalThis.__SITE_KEY = 'prospect' // the in-process meeting service answers as this website
const FAKE = await import('./fake-meet-client.mjs')
const MT = await svc('services/meetings.js')
const LND = (await svc('services/lnd.js')).lnd
const { seedLndTracks } = await import('@mh/core-ui/lnd/seed.js')
const { lndSettingsOf } = await import('@mh/core-ui/lnd/rules.js')

const DAY = 86400000
const REAL_NOW = Date.now()
// The replay clock is frozen between calls (Date.now() returns the simulated moment), so two steps of one call never drift apart.
const realDateNow = Date.now.bind(Date)
let simT = realDateNow()
Date.now = () => simT
const setTime = (t) => { simT = t }
globalThis.__simNow = () => fmt.now()
const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const atTime = (day, h, m = 0) => day + (h * 60 + m) * 60000
const isSun = (t) => new Date(t).getDay() === 0
const nextOpenDay = (t) => (isSun(t) ? t + DAY : t)

// ---------------------------------------------------------------- people
const FIRST_M = ['Aarav', 'Vivaan', 'Ishaan', 'Kabir', 'Arnav', 'Dhruv', 'Ritvik', 'Yash', 'Varun', 'Harsh', 'Karan', 'Mohit', 'Nikhil', 'Pranav', 'Rohan', 'Sameer', 'Tarun', 'Gaurav', 'Himanshu', 'Jatin', 'Lalit', 'Manav', 'Farhan', 'Girish', 'Hemant', 'Kunal', 'Rajesh', 'Sanjay', 'Vikram', 'Ashok', 'Deepak', 'Mahesh', 'Suresh', 'Naveen', 'Pankaj', 'Rakesh', 'Sandeep', 'Umesh', 'Vinod', 'Anil', 'Ajay', 'Manoj', 'Prakash', 'Ramesh']
const FIRST_F = ['Aditi', 'Ananya', 'Diya', 'Kavya', 'Meera', 'Nisha', 'Pooja', 'Riya', 'Sanya', 'Tanvi', 'Shreya', 'Asha', 'Bhavna', 'Charu', 'Esha', 'Indu', 'Jaya', 'Lata', 'Neha', 'Priya', 'Rekha', 'Sunita', 'Usha', 'Vandana', 'Anjali', 'Deepa', 'Geeta', 'Kiran', 'Mamta', 'Seema']
const LAST = ['Sharma', 'Verma', 'Gupta', 'Patel', 'Iyer', 'Nair', 'Reddy', 'Kapoor', 'Desai', 'Joshi', 'Kulkarni', 'Menon', 'Bose', 'Chopra', 'Malhotra', 'Pillai', 'Saxena', 'Trivedi', 'Pandey', 'Bhat', 'Rao', 'Shetty', 'Agarwal', 'Mishra', 'Jain', 'Mehta', 'Shah', 'Singh', 'Yadav', 'Chauhan', 'Naidu', 'Banerjee', 'Das', 'Khanna', 'Sethi', 'Bhatia']
const FIRM_SUFFIX = ['Financial Services', 'Investments', 'Wealth Advisors', 'Capital', 'Associates', '& Co', 'Finserv', 'Consultants', 'Money Matters', 'Financial Planners']
const SOURCES = ['ARN Directory', 'Partner Referral', 'Webinar Attendees', 'Event - Mumbai 2026', 'Website Form', 'LinkedIn', 'Walk-in', 'Campaign Q4', 'Purchased List']
const ENTITY = [['Individual', 55], ['Proprietorship', 20], ['Partnership', 8], ['LLP', 5], ['Private Limited', 7], ['Other', 5]]
const PAN4 = { Individual: 'P', Proprietorship: 'P', Partnership: 'F', LLP: 'F', 'Private Limited': 'C', Other: 'T' }
const REL = ['Partner', 'Director', 'Employee', 'Operations', 'Spouse', 'Family', 'Reference']
const STREETS = ['MG Road', 'Station Road', 'Park Street', 'Lake View', 'Hill Road', 'Market Road', 'Civil Lines', 'Ring Road']

const usedMobiles = new Set()
function mobile() { for (;;) { const m = String(pick([6, 7, 8, 9, 9, 9, 8, 7])) + String(int(100000000, 999999999)); if (!usedMobiles.has(m)) { usedMobiles.add(m); return m } } }
const L2 = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const usedPan = new Set()
function pan(entity) { for (;;) { const p = `${pick(L2)}${pick(L2)}${pick(L2)}${PAN4[entity]}${pick(L2)}${int(1000, 9999)}${pick(L2)}`; if (!usedPan.has(p)) { usedPan.add(p); return p } } }
const usedArn = new Set()
function arn() { for (;;) { const a = `ARN-${int(10000, 299999)}`; if (!usedArn.has(a)) { usedArn.add(a); return a } } }

// ---------------------------------------------------------------- state
const S = setState({
  users: [], clients: [], calls: [], events: [], notes: [], tasks: [], wa: [], emails: [], activities: [],
  approvals: [], notifications: [], transfers: [], imports: [], poolSources: [], poolSourceLog: [], userAudit: [], junkLog: [],
  handovers: [], familyLog: { cursor: 0, applied: [], corrections: [] }, numberChecks: [], exceptions: [], tpCursor: null, handoverSeq: 0,
  settings: { calendarView: 'Week', eventReminders: [10], showBusyToSupervisors: false },
  emailTemplates: M.EMAIL_TEMPLATES.map((t, i) => ({ id: 'ET-' + (i + 1), ...t, enabled: true })),
  seq: 90000, sessionUserId: null, activeCall: null, pendingLog: null, pendingConvert: null,
})

// Team: keeps the ids of the B2C demo users (QA and the apps refer to them) and adds the rest of a realistic desk.
const U = (id, name, mhf, role, reportsTo, extra = {}) => ({ id, name, mhf_id: mhf, employeeId: mhf, email: workEmail(name), role, reportsTo, serverAccess: 'Both', ...userExtras(id, role, reportsTo), active: true, availability: 'Present', switches: { ...M.DEFAULT_SWITCHES[role] }, ...extra })
for (const [id, name, mhf, role, reportsTo, extra] of TEAM) S.users.push(U(id, name, mhf, role, reportsTo, extra || {}))
const RMS = S.users.filter((u) => u.role === 'IS' && u.active)
const byId = (id) => S.users.find((u) => u.id === id)

// ---------------------------------------------------------------- records
let recSeq = 100; let famSeq = 100; let memSeq = 50000; let subSeq = 0
const famId = (n) => `FAM-${String(n).padStart(5, '0')}`
function person(first, last, rel, key, entity, isPrimary, lean = false) {
  const [city, state] = pick(M.CITIES)
  const female = FIRST_F.includes(first)
  const m = mobile()
  const p = {
    key, first_name: first, middle_name: '', last_name: last, gender: female ? 'Female' : 'Male',
    language: pick(M.LANGUAGES.slice(0, 7)), relationship: rel, pan: '', date_of_birth: '',
    contacts: [{ id: 'c' + ++subSeq, type: 'Residence', mobile: m, is_whatsapp: chance(0.8) }, ...(!lean && chance(0.35) ? [{ id: 'c' + ++subSeq, type: 'Office', mobile: mobile(), is_whatsapp: false }] : [])],
    emails: chance(0.7) ? [{ id: 'e' + ++subSeq, email: `${first.toLowerCase()}.${last.toLowerCase()}${int(1, 99)}@examplemail.in` }] : [],
    addresses: [{ id: 'a' + ++subSeq, type: 'Office', address: `${int(1, 220)}, ${pick(STREETS)}`, city, pin: String(int(110001, 799999)), state, country: 'India' }],
    product: lean ? [] : M.PRODUCT_INTEREST.filter(() => chance(0.3)).map((x) => x.key).slice(0, 3),
    extra: {}, city, state,
  }
  if (isPrimary) {
    const firm = entity !== 'Individual' || chance(0.25) ? `${pick(LAST)} ${pick(FIRM_SUFFIX)}` : ''
    if (chance(0.4)) { p.pan = pan(entity); p.extra.pan = p.pan }
    p.extra = { ...p.extra, entity_type: entity, firm_name: firm, arn: chance(0.85) ? arn() : '' }
  }
  return p
}
function newClient(stage, o = {}) {
  recSeq++; famSeq++
  const entity = weighted(ENTITY)
  const female = chance(0.2)
  const first = pick(female ? FIRST_F : FIRST_M); const last = pick(LAST)
  const members = [person(first, last, 'Primary', 'p', entity, true, !o.full)]
  if (o.full && chance(0.15)) { const n = int(1, 2); for (let i = 0; i < n; i++) { const mm = person(pick(chance(0.3) ? FIRST_F : FIRST_M), last, pick(REL), 'm' + (i + 1), entity, false); mm.clientId = `CRM-LEAD-2026-${++memSeq}`; members.push(mm) } }
  const id = `CRM-LEAD-2026-${String(recSeq).padStart(5, '0')}`
  members[0].clientId = id
  const c = {
    id, familyId: famId(famSeq), stage, members,
    poolState: stage === 'Pool' ? 'Active' : null, inactiveUntil: null, batchOf: null, assignedTo: null,
    takeoverDate: null, lastCallAt: null, callStatus: null, unassignedSince: null, totalCalls: 0,
    source: o.source || pick(SOURCES), importDate: o.importDate, movedFrom: null, movedOn: null, movedBy: null,
    msgWindowUntil: null, replyWindowUntil: null, counters: { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 },
    ownershipHistory: [], documents: [], createdAt: o.importDate, ...o.extra,
  }
  S.clients.push(c)
  S.activities.push({ id: S.nextId('A'), clientId: id, at: c.importDate, actor: 'u_admin', type: 'stage', text: `Added to the Pool (${c.source} import)` })
  return c
}
const nameOf = (c) => `${c.members[0].first_name} ${c.members[0].last_name}`
function addEventRaw(c, owner, start, createdAt, title, opening = false) {
  const e = { id: S.nextId('EV'), clientId: c.id, type: 'Call Follow-up', title, allDay: false, start, end: start + 1800000, clientNames: [nameOf(c)], attendees: [owner], description: '', createdBy: owner, createdAt, reminders: [10], ...(opening ? { opening: true } : {}) }
  S.events.push(e); return e
}
const EVENT_TITLES = ['Follow-up: empanelment documents', 'Call back: product walkthrough', 'Discuss registration', 'Share product list and commissions overview', 'Follow-up: ARN and EUIN details', 'Call back after team meeting', 'Revisit onboarding timeline', 'Follow-up: platform demo']
const COMMENTS = {
  Followup: ['Interested in becoming a partner; asked for a call back after discussing with the team.', 'Runs a small distribution business, comparing platforms; wants a demo next week.', 'Wants the product list and the onboarding steps; will call back.', 'ARN holder with a mutual fund book; asked us to send the documents list.', 'Busy now, asked for a call in the evening.', 'Open to registering; needs to arrange EUIN for one employee.', 'Asked about reporting tools and support; keen to take a platform demo.'],
  Disconnected: ['Call dropped, will try again.', 'Line was breaking; connected for a few seconds only.', 'Person said to call later and cut the call.'],
  'Not Interested': ['Happy with the current platform; not interested.', 'Not looking at changing the distributor platform now.', 'Said they have stopped distributing mutual funds.', 'Not interested, asked us not to call.'],
  'Wrong Number': ['Number belongs to someone else.', 'Person does not know the ARN holder.', 'Wrong number, the firm has closed down.'],
}
const NC_REASONS = [['Ringing', 40], ['Busy', 12], ['Switched Off', 18], ['Out of Coverage', 8], ['Reject', 8], ['Congestion', 4], ['Out of Circle', 4], ['Invalid Number', 6]]

// ---------------------------------------------------------------- opening book (day 0)
const START = sod(REAL_NOW) - DAYS * DAY
for (const u of S.users) Object.assign(u, leaverFields(u.id, START))
setTime(START - DAY)
S.poolSources = SOURCES.map((s) => ({ name: s, visible: s !== 'Purchased List', isNew: s === 'Campaign Q4', lastImported: START - int(5, 120) * DAY, count: 0 }))

function importPool(n, source, at, by = 'u_admin', file = null) {
  for (let i = 0; i < n; i++) newClient('Pool', { source, importDate: at - int(0, 3) * 60000 })
  const dup = int(Math.round(n * 0.02), Math.round(n * 0.09)); const inv = int(0, Math.round(n * 0.05)); const ex = int(0, 12)
  S.imports.unshift({ id: `IMP-${S.imports.length + 1}`, file: file || `${source.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${new Date(at).toISOString().slice(0, 7)}.csv`, meta: `${(n * 0.0006 + 0.2).toFixed(1)} MB · UTF-8`, source, at, imported: n, duplicates: dup, invalid: inv, existing: ex, total: n + dup + inv + ex, status: 'Completed', by })
  const ps = S.poolSources.find((x) => x.name === source); if (ps) ps.lastImported = at
}
for (const [src, n, ago] of [['ARN Directory', 4200, 240], ['Partner Referral', 700, 150], ['Webinar Attendees', 900, 95], ['Event - Mumbai 2026', 650, 70], ['Website Form', 500, 45], ['LinkedIn', 550, 30], ['Walk-in', 200, 21], ['Campaign Q4', 700, 12], ['Purchased List', 450, 110]]) importPool(n, src, START - ago * DAY + 11 * 3600000)

// ~300 Pool records were already called before day 0: they sit in the 30-day Inactive Pool with their counters.
{
  const pool = S.clients.filter((c) => c.stage === 'Pool' && c.source !== 'Purchased List')
  for (let i = 0; i < 320; i++) {
    const c = pool.splice(int(0, pool.length - 1), 1)[0]
    const k = int(1, 8)
    c.poolState = 'Inactive'; c.inactiveUntil = START + int(1, 29) * DAY; c.totalCalls = k; c.lastCallAt = c.inactiveUntil - 30 * DAY
    c.counters.notConnected = Math.min(k, int(1, k)); c.counters.poolCalls = k; c.counters.notInterested = chance(0.15) ? 1 : 0
    c.opening = { calls: k, lastCallAt: c.lastCallAt, pool: true }
    S.activities.push({ id: S.nextId('A'), clientId: c.id, at: c.lastCallAt, actor: null, type: 'owner', text: `Carried in from the previous system: ${k} earlier call${k > 1 ? 's' : ''}` })
    // its Inactive Pool period as the app writes it (lifecycle.js inactiveText, 28 Dec 2026); the replay writes its end
    S.activities.push({ id: S.nextId('A'), clientId: c.id, at: c.lastCallAt + 1, actor: null, type: 'stage', text: 'Kept in the Pool after the call (previous system): moved to the Inactive Pool for 30 days' })
  }
}

function openingRecord(owner, stage) {
  const c = newClient('Pool', { importDate: START - int(60, 700) * DAY, full: true })
  const last = stage === 'Prospect' ? (chance(0.06) ? int(80, 88) : int(1, 84)) : int(1, 70)
  const lastCallAt = atTime(START - last * DAY, int(10, 17), int(0, 59))
  const took = Math.min(lastCallAt - 2 * DAY, START - int(10, 650) * DAY)
  if (c.importDate >= took) c.importDate = took - int(2, 30) * DAY
  c.activities = undefined; delete c.activities
  S.activities.find((a) => a.clientId === c.id).at = c.importDate
  c.createdAt = c.importDate
  Object.assign(c, { stage, poolState: null, assignedTo: owner.id, takeoverDate: took, lastCallAt, callStatus: weighted([['Followup', 55], ['Disconnected', 20], ['Not Interested', 25]]) })
  const k = int(1, 8); c.totalCalls = k; c.opening = { calls: k, lastCallAt }
  S.activities.push({ id: S.nextId('A'), clientId: c.id, at: took, actor: owner.id, type: 'stage', text: 'moved it from Pool to Prospect' })
  if (stage === 'Lead') S.activities.push({ id: S.nextId('A'), clientId: c.id, at: Math.max(took + 3600000, lastCallAt - int(1, 20) * DAY), actor: owner.id, type: 'stage', text: 'moved it from Prospect to Lead' })
  S.activities.push({ id: S.nextId('A'), clientId: c.id, at: lastCallAt, actor: owner.id, type: 'owner', text: `Carried in from the previous system: ${k} earlier call${k > 1 ? 's' : ''}` })
  if (c.callStatus === 'Followup' && chance(0.65)) addEventRaw(c, owner.id, atTime(START + int(0, DAYS - 3) * DAY, int(10, 17), pick([0, 15, 30, 45])), lastCallAt + 600000, pick(EVENT_TITLES), true)
  if (chance(0.12)) S.notes.push({ id: S.nextId('NT'), clientId: c.id, title: pick(['Prefers Hindi', 'Best time to call', 'Team size', 'Platform used today']), content: pick(['Call after 5 pm.', 'Two employees handle operations.', 'Uses another platform, contract renews in March.', 'Owner travels often; call the office number.']), createdBy: owner.id, createdAt: lastCallAt, updatedAt: lastCallAt, pinnedHome: false, pinnedClient: false })
  return c
}
for (const rm of S.users.filter((u) => u.role === 'IS')) {
  if (JOINED[rm.id] || LEFT_EARLIER.has(rm.id)) continue // joins during the window, or left before it: no book
  const np = rm.active ? int(190, 260) : 60; const nl = rm.active ? int(60, 100) : 20
  for (let i = 0; i < np; i++) openingRecord(rm, 'Prospect')
  for (let i = 0; i < nl; i++) openingRecord(rm, 'Lead')
}
// TLs and above keep no personal book in this seed (their work is oversight: approvals, tasks, call quality).

// Pool records with a long earlier history, close to a system Junk limit (junk-history.mjs)
const JH = makeJunkHistory({ S, importPool, pick, int, chance, weighted, start: START, days: DAYS, callers: S.users.filter((u) => u.role === 'IS' && !JOINED[u.id] && !LEFT_EARLIER.has(u.id)).map((u) => u.id), comments: COMMENTS })

// ---------------------------------------------------------------- the replay
const firstWord = (s) => s.split(' ')[0]
const handled = new Set()
const retryAt = new Map()
const stats = { calls: 0, connected: 0, followups: 0, wa: 0, emails: 0, skipped: 0 }

function chooseMobile(c) {
  const pb = C.phoneBook(c); if (!pb.length) return null
  const prim = pb.find((p) => p.key === 'p' && p.numbers.length)
  const person = prim && chance(0.75) ? prim : pick(pb.filter((p) => p.numbers.length))
  return person ? { mobile: pick(person.numbers), name: person.name } : null
}
function followupStart(t) {
  const d = weighted([[1, 30], [2, 20], [3, 12], [5, 12], [7, 14], [14, 8], [30, 4]])
  return atTime(nextOpenDay(sod(t) + d * DAY), int(10, 17), pick([0, 15, 30, 45]))
}

async function doCall(rm, c, t) {
  if (!['Pool', 'Prospect', 'Lead'].includes(c.stage)) return null
  if (c.stage !== 'Pool' && c.assignedTo !== rm.id) return null
  if (c.stage === 'Pool' && c.batchOf !== rm.id) return null
  const who = chooseMobile(c); if (!who) return null
  setTime(t)
  try { C.startCall(c, who.mobile, who.name) } catch (e) { stats.skipped++; return null }
  const stage = c.stage
  const jp = JH.plan(c) // a record one step short of a Junk limit answers the way its history suggests
  const hr = new Date(t).getHours(); const hourF = hr < 12 ? 1 : hr < 15 ? 0.86 : hr < 17 ? 1.04 : 1.14 // people pick up more in the evening
  const connected = chance({ A1: 0.08, A2: 0.92, A3: 0.45, A5: 1 }[jp?.rule] ?? Math.min(0.92, (stage === 'Pool' ? 0.4 : 0.62) * PROF[rm.id].connect * hourF))
  stats.calls++
  if (!connected) {
    setTime(t + int(18, 45) * 1000)
    C.endCall({ connected: false, reason: jp?.rule === 'A3' ? 'Invalid Number' : weighted(NC_REASONS) })
    if (stage !== 'Pool') retryAt.set(c.id, t + int(1, 3) * DAY)
    return t + 45000
  }
  stats.connected++
  const dur = Math.round(Math.max(25, 70 + (r() + r() + r() - 1.5) * 330))
  const end = t + dur * 1000
  setTime(end)
  C.endCall({ connected: true })
  if (stage !== 'Pool' && !jp && await MS.meetCall(c, who, end)) return end // a call about an upcoming bulk meet (outcome "Bulk meet" + response)
  const fu = PROF[rm.id].followup
  const planned = jp?.rule === 'A2' ? 'Not Interested' : jp?.rule === 'A3' ? 'Wrong Number' : jp?.rule === 'A4' ? pick(['Not Interested', 'Disconnected']) : jp?.rule === 'A5' ? (stage === 'Pool' ? 'Followup' : 'Not Interested') : null
  const outcome = planned ? planned : stage === 'Pool'
    ? weighted([['Followup', 28 * fu], ['Not Interested', 36], ['Wrong Number', 9], ['Disconnected', 27]])
    : weighted([['Followup', 50 * fu], ['Disconnected', 20], ['Not Interested', 22], ['Wrong Number', 8]])
  const comment = pick(COMMENTS[outcome])
  if (outcome === 'Followup') {
    const start = jp ? atTime(nextOpenDay(sod(end) + int(1, 4) * DAY), int(10, 17), pick([0, 30])) : followupStart(end)
    W.createEvent({ type: 'Call Follow-up', title: pick(EVENT_TITLES), clientId: c.id, clientNames: [nameOf(c)], allDay: false, start, end: start + 1800000, description: '' })
    stats.followups++
  }
  const res = C.saveCallLog({ outcome, clientNameSel: who.name, comment })
  if (res.mustConvert) {
    const opt = jp ? 'Release to Pool' : weighted(outcome === 'Not Interested' ? [['Release to Pool', 92], ['Move to Prospect', 8]] : outcome === 'Wrong Number' ? [['Release to Pool', 100]] : [['Release to Pool', 80], ['Move to Prospect', 17], ['Move to Lead', 3]])
    if (opt === 'Release to Pool') L.releaseToPool(c)
    else L.convertFromPool(c, opt === 'Move to Prospect' ? 'Prospect' : 'Lead', c.batchOf || rm.id)
    S.pendingConvert = null
  }
  if (jp && stage !== 'Pool' && c.stage !== 'Junk') L.releaseToPool(c) // the 5th release (A5)
  else if (stage !== 'Pool') {
    if (outcome === 'Followup' && c.stage === 'Prospect' && c.totalCalls >= 3 && chance(0.14)) L.moveToLead(c)
    // an RM does not release a record while a follow-up they booked on it is still ahead
    const booked = S.events.some((e) => e.clientId === c.id && !e.cancelled && e.start > end)
    if (!booked && outcome === 'Not Interested' && chance(c.callStatus === 'Not Interested' && c.totalCalls > 4 ? 0.3 : 0.08)) L.releaseToPool(c) // a first 'not interested' rarely ends it; a repeated one often does
    if (!booked && outcome === 'Wrong Number' && chance(0.2)) L.releaseToPool(c)
    if (outcome === 'Disconnected') retryAt.set(c.id, end + int(1, 2) * DAY)
  }
  // messages after a Followup: the 12-hour template window is open (MSG-001)
  if (outcome === 'Followup' && ['Prospect', 'Lead'].includes(c.stage)) {
    if (chance(0.5)) {
      const wa = C.waNumbers(c)[0]
      if (wa) { setTime(end + int(30, 900) * 1000); const tpl = pick(GENERAL_WA); try { C.sendWhatsApp(c, wa.mobile, { template: tpl.name, body: tpl.body.replace('{name}', firstWord(wa.name)) }); stats.wa++ } catch (e) { /* not on WhatsApp: the app flags the number */ } }
    }
    if (chance(0.1)) {
      const em = C.emailRecipients(c).client[0]
      if (em) { setTime(end + int(60, 1200) * 1000); const tpl = M.EMAIL_TEMPLATES.find((x) => x.name === 'meeting_followup') || M.EMAIL_TEMPLATES[0]; try { C.sendEmail(c, em.email, { template: tpl.name, subject: tpl.subject, body: tpl.body.replace('{name}', firstWord(em.name)) }); stats.emails++ } catch (e) { /* blocked */ } }
    }
  }
  if (c.stage !== 'Junk' && chance(0.12)) { setTime(end + int(20, 240) * 1000); W.createNote({ title: pick(['2nd call', 'Prefers Hindi', 'Platform in use', 'Team size', 'Decision maker']), content: pick(['Decision is taken by the owner.', 'Call only after 6 pm.', 'Uses another platform; contract ends soon.', 'Two employees handle operations.']), clientId: c.id }) }
  await MS.maybeAddInterest(c, outcome === 'Followup' && ['Prospect', 'Lead'].includes(c.stage))
  return end
}

async function dayCalls(rm, ds, cap) {
  S.sessionUserId = rm.id
  const sat = new Date(ds).getDay() === 6; const mon = new Date(ds).getDay() === 1
  const st = rmDay(rm.id, ds); if (st === 'off') return 0
  const f = PROF[rm.id].volume * seasonFactor(ds) * (mon ? 1.05 : 1) * (st === 'half' ? 0.5 : st)
  const target = Math.round((sat ? int(40, 55) : int(68, 84)) * f) // the rest of the ~100 calls a day are to registered BAs (qa/seed-cross.mjs)
  let t = atTime(ds, 9, 25 + int(0, 15)); const stop = Math.min(st === 'half' ? atTime(ds, 13, 30) : atTime(ds, 18, 30), cap)
  // follow-up events falling due (today, or missed in the last 3 days and still open)
  const mine = (c) => c && c.assignedTo === rm.id && ['Prospect', 'Lead'].includes(c.stage)
  const due = S.events.filter((e) => e.type === 'Call Follow-up' && !e.cancelled && e.createdBy === rm.id && e.start < ds + DAY && e.start >= ds - 6 * DAY && !handled.has(e.id) && mine(S.clientById(e.clientId)))
    .sort((a, b) => a.start - b.start)
  const upcoming = new Set(S.events.filter((e) => !e.cancelled && e.start >= ds + DAY).map((e) => e.clientId))
  const recent = ds - DAY // a record called today or yesterday is not picked again unless it is a follow-up or a retry
  const pl = S.clients.filter((c) => c.assignedTo === rm.id && ['Prospect', 'Lead'].includes(c.stage) && !upcoming.has(c.id) && (c.lastCallAt || 0) < recent && (retryAt.get(c.id) || 0) <= ds + DAY)
    .map((c) => ({ c, k: L.remDays(c) + r() * 25 })).sort((a, b) => a.k - b.k).map((x) => x.c)
  const meetQ = MS.queueFor(rm.id, ds) // records waiting for a call about an upcoming bulk meet
  let made = 0; let pli = 0; let poolMade = 0; const poolQuota = Math.round((sat ? int(10, 16) : int(17, 27)) * f) // one batch of 20 a day, give or take (POOL-002)
  while (made < target && t < stop) {
    if (t >= atTime(ds, 13, 30) && t < atTime(ds, 14, 15)) { t = atTime(ds, 14, 15); if (t >= stop) break } // lunch; today may end (the moment of generation) before it is over
    { const probe = t + 9 * 60000; if (inBaBlock(ds, t) || inBaBlock(ds, probe)) { t = baBlockEnd(ds, inBaBlock(ds, t) ? t : probe); continue } } // time reserved for calls to registered BAs; no call may run into it (the loop re-checks stop)
    let c = null
    while (due.length && !c) { const e = due[0]; if (e.start > t) break; /* called at, never before, the booked time (the dashboard counts an earlier call as not done) */ due.shift(); handled.add(e.id); const cc = S.clientById(e.clientId); if (mine(cc) && !(cc.lastCallAt > e.createdAt + 60000 && cc.lastCallAt > e.start - DAY)) { if (chance(0.96)) c = cc } }
    if (!c) { while (meetQ.length) { const x = meetQ.shift(); if (mine(x) && !tried.has(x.id)) { c = x; break } } }
    if (!c) {
      const wantPool = poolMade < poolQuota && chance(0.3)
      const takePool = async () => {
        const free = () => L.myBatch(rm.id).filter((x) => !x.callLockBy && !tried.has(x.id))
        if (!free().length) await L.drawBatch(rm.id) // the draw is screened by F3 first, so it resolves later
        return JH.slot(rm.id, Math.round((ds - START) / DAY), tried) || free()[0] || null
      }
      const takePL = () => { while (pli < pl.length) { const x = pl[pli++]; if (mine(x) && !tried.has(x.id)) return x } return null }
      c = wantPool ? ((await takePool()) || takePL()) : (takePL() || (await takePool()))
      if (!c) break
    }
    tried.add(c.id)
    const wasPool = c.stage === 'Pool'
    const end = await doCall(rm, c, t)
    if (end == null) continue
    made++; if (wasPool) poolMade++
    t = end + int(40, 260) * 1000
  }
  return made
}
let tried = new Set()

// ---- the days ----
const dayLog = []
const TASK_TITLES = ['Update contact details of new prospects', 'Check follow-ups missed this week', 'Prepare call list for the webinar attendees', 'Review notes on Leads older than 60 days', 'Clean up Prospects with no call in 60 days', 'Submit weekly call summary']
const PROF = Object.fromEntries(S.users.map((u) => [u.id, rmProfile(u.id)]))
const MS = makeMeets({ S, MT, C, FAKE, setTime, r, pick, int, chance, weighted, siteKey: 'prospect', start: START, days: DAYS })
MS.setup()
const LS = makeLnd({ S, LND, W, M, setTime, pick, int, chance, weighted, siteKey: 'prospect', start: START, days: DAYS, atTime, seedTracks: seedLndTracks, settingsOf: lndSettingsOf })
await LS.setup()
const IMPORTS = ['ARN Directory', 'Webinar Attendees', 'Partner Referral', 'LinkedIn', 'Website Form', 'Campaign Q4', 'Event - Mumbai 2026']
for (let d = 0; d <= DAYS; d++) { // day DAYS is today, up to the moment of generation
  const ds = START + d * DAY
  const cap = REAL_NOW - 5 * 60000
  setTime(atTime(ds, 8, 0)); S.sessionUserId = 'u_admin'
  L.runClocks()
  if (d === 3) { // an RM left before the period: Admin moves their book (IS Mapping, MAP-*)
    setTime(atTime(ds, 11, 0)); S.sessionUserId = 'u_admin'
    const h = L.holdings('u_is6')
    const half = (n) => Math.floor(n / 2)
    L.executeTransfer('u_is6', { prospects: [{ userId: 'u_is2', count: half(h.prospects) }, { userId: 'u_is5', count: h.prospects - half(h.prospects) }], leads: [{ userId: 'u_is2', count: half(h.leads) }, { userId: 'u_is5', count: h.leads - half(h.leads) }] })
  }
  if (d % 14 === 6 && !isSun(ds) && !holidayName(ds)) { setTime(atTime(ds, 10, 30)); importPool(int(350, 800), IMPORTS[Math.floor(d / 14) % IMPORTS.length], atTime(ds, 10, 30), 'u_admin') } // Admin imports every fortnight
  if (d === Math.floor(DAYS * 0.4)) { // Admin junks Pool records whose calls keep showing a number problem (D06 §6.2.1)
    setTime(atTime(ds, 15, 0)); S.sessionUserId = 'u_admin'
    const BAD = new Set(['Invalid Number', 'Switched Off', 'Out of Coverage', 'Out of Circle', 'Wrong Number'])
    const dead = new Map(); for (const x of S.calls) if (BAD.has(x.subStatus)) dead.set(x.clientId, (dead.get(x.clientId) || 0) + 1)
    const ids = S.clients.filter((c) => c.stage === 'Pool' && !c.batchOf && !JH.plan(c) && dead.get(c.id) >= 4).sort((a, b) => dead.get(b.id) - dead.get(a.id)).slice(0, 14).map((c) => c.id)
    if (ids.length) L.adminJunk(ids, 'Numbers invalid or unreachable on repeated calls')
  }
  if (isSun(ds) || holidayName(ds)) { dayLog.push([d, 0]); continue }
  MS.refreshCache()
  tried = new Set(); let total = 0
  for (const rm of RMS) total += await dayCalls(rm, ds, cap)
  await MS.closeUpTo(Math.min(atTime(ds, 23, 59), cap))
  LS.day(d, ds, cap)
  // tasks: each TL gives a few to the team during the first three weeks
  for (let k = 0; k < 2 && d < DAYS - 2 && chance(k ? 0.4 : 0.8); k++) {
    const rm = pick(RMS.filter((u) => rmDay(u.id, ds) !== 'off')); if (!rm) break; const tl = byId(rm.reportsTo)
    S.sessionUserId = tl.id; setTime(atTime(ds, 9, 10))
    const task = W.createTask({ title: pick(TASK_TITLES), description: '', priority: pick(['Low', 'Medium', 'High']), assignedTo: rm.id, due: atTime(ds + int(2, 6) * DAY, 18, 0) })
    if (task.due < REAL_NOW && chance(0.65)) { S.sessionUserId = rm.id; setTime(Math.min(task.due - int(1, 40) * 3600000, REAL_NOW - 60000)); W.updateTask(task, chance(0.85) ? { status: 'Completed', remark: pick(['Done and shared with the team lead.', 'Completed as asked.']) } : { status: 'Rejected', remark: 'Not possible this week, reassigned to next week.' }) }
    else if (chance(0.4)) { S.sessionUserId = rm.id; setTime(Math.min(atTime(ds, 16, 0), REAL_NOW - 60000)); W.updateTask(task, { status: 'In Progress' }) }
  }
  dayLog.push([d, total])
  process.stdout.write(`\rreplay day ${d + 1}/${DAYS}  calls so far ${stats.calls}   `)
}
process.stdout.write('\n')

// ---------------------------------------------------------------- finish
setTime(REAL_NOW); S.sessionUserId = 'u_admin'; L.runClocks() // today's morning job: expiries up to the moment of generation
Date.now = realDateNow; S.sessionUserId = null; S.activeCall = null; S.pendingLog = null; S.pendingConvert = null
// message statuses: the gateway would have reported these by now; replies open the 24-hour window
const MEET_JOINED = new Set((S.meetInvites || []).filter((i) => i.attendance?.attended).map((i) => i.id))
for (const m of S.wa) {
  if (m.direction !== 'Sent' || m.status === 'Not on WhatsApp') continue
  if (REAL_NOW - m.at < 15 * 60000) { m.status = 'Sent'; continue }
  // a meet link that took its person into the meet was delivered (28 Dec 2026: no "attended" without a link that reached them)
  m.status = MEET_JOINED.has(m.meetInviteId) ? weighted([['Read', 45], ['Delivered', 55]]) : weighted([['Read', 36], ['Delivered', 52], ['Sent', 4], ['Failed', 8]])
}
for (const m of S.wa.slice()) {
  if (m.direction !== 'Sent' || !['Read', 'Delivered'].includes(m.status) || !chance(0.27)) continue
  const at = m.at + int(10, 360) * 60000; if (at > REAL_NOW) continue
  const c = S.clientById(m.clientId)
  S.wa.push({ id: S.nextId('WA'), clientId: m.clientId, stage: m.stage, mobile: m.mobile, at, direction: 'Received', type: 'Free Text', template: null, body: pick(['Thanks, please share the details.', 'Okay, will call you back.', 'Please send the documents list.', 'Share the demo link.']), status: 'Received', sentBy: c.assignedTo })
  c.replyWindowUntil = Math.max(c.replyWindowUntil || 0, at + 24 * 3600000)
}
S.wa.sort((a, b) => a.at - b.at)
for (const m of S.emails) m.status = REAL_NOW - m.at < 15 * 60000 ? 'Sent' : MEET_JOINED.has(m.meetInviteId) ? weighted([['Opened', 50], ['Delivered', 50]]) : weighted([['Opened', 40], ['Delivered', 48], ['Sent', 4], ['Bounced', 8]])
// pool source counts, 7-day warnings for every active RM (generated once per user, N-15..N-18)
for (const ps of S.poolSources) ps.count = S.clients.filter((c) => c.stage === 'Pool' && c.source === ps.name).length
for (const rm of RMS) { S.sessionUserId = rm.id; L.generateWarnings(rm.id) }
S.sessionUserId = null
// the first day-0 import of a source is dated before the window; keep the list newest-first
S.imports.sort((a, b) => b.at - a.at)
S.imports.forEach((x, i) => { x.id = `IMP-${S.imports.length - i}` })
S.activities.sort((a, b) => a.at - b.at)
S.calls.sort((a, b) => a.at - b.at)
// product update opt-ins and a few past sends to the product lists (after the status rewrite, which would change theirs)
Date.now = () => simT
console.log('product opt-ins:', JSON.stringify(prospectOptIns({ S, LND, setTime, now: REAL_NOW })))
console.log('product updates:', JSON.stringify(sendProductUpdates({ S, BC: await svc('services/broadcasts.js'), LND, setTime, now: REAL_NOW, site: 'prospect' })))
S.sessionUserId = null; Date.now = realDateNow

// ---------------------------------------------------------------- write
// ---- Profile section (profiles.mjs): about 60% of Prospects and Leads
fillProfiles(S.clients.filter((c) => ['Prospect', 'Lead'].includes(c.stage)), 0.6)

console.log('meeting records:', JSON.stringify(seedMeetingRecords({ S, FAKE, site: 'prospect', now: REAL_NOW })))
MS.writePart(path.join(ROOT, 'services/meet-sim/seed/part-prospect.json'))
console.log('meets:', JSON.stringify(MS.stats))
console.log('L&D:', JSON.stringify(LS.stats))
const state = JSON.parse(JSON.stringify(S))
for (const k of ['sessionUserId', 'activeCall', 'pendingLog', 'pendingConvert']) delete state[k]
state.meta = { generatedAt: new Date(REAL_NOW).toISOString(), windowStart: START, windowDays: DAYS, seed: SEED, generator: 'scripts/seedgen/sim-unregistered.mjs' }
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(state))
const by = (st) => state.clients.filter((c) => c.stage === st).length
const perRmDay = dayLog.filter(([, n]) => n).map(([, n]) => n / RMS.length)
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB)`)
console.log(`clients ${state.clients.length}: Pool ${by('Pool')} (${state.clients.filter((c) => c.stage === 'Pool' && c.poolState === 'Inactive').length} inactive), Prospect ${by('Prospect')}, Lead ${by('Lead')}, Junk ${by('Junk')}`)
console.log(`junk by rule: ${['A1', 'A2', 'A3', 'A4', 'A5', null].map((k) => `${k || 'Admin'} ${state.clients.filter((c) => c.stage === 'Junk' && (c.junkRule || null) === k).length}`).join(', ')}`)
console.log(`calls ${state.calls.length} (connected ${stats.connected}), events ${state.events.length}, notes ${state.notes.length}, tasks ${state.tasks.length}, WhatsApp ${state.wa.length}, emails ${state.emails.length}, activities ${state.activities.length}, notifications ${state.notifications.length}`)
console.log(`calls per RM per working day: avg ${(perRmDay.reduce((a, b) => a + b, 0) / perRmDay.length).toFixed(0)}, min ${Math.min(...perRmDay).toFixed(0)}, max ${Math.max(...perRmDay).toFixed(0)}`)
