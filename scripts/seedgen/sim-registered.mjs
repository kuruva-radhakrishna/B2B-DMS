// Call-driven seed generator for the REGISTERED B2B (BUILD_PLAN Phase 1, second half).
//
// Same method as sim-unregistered.mjs: the REAL service files of apps/registered-dms run in Node against a plain store
// and a frozen, injectable clock. It builds an opening book of registered BAs (New / Active / Inactive, plus the Inactive
// BA Queue and a few Junk), then replays the working days: RMs call their BAs in two fixed blocks a day, Interested calls
// offer planned-business Deals, Admin assigns from the Queue, a few new BAs register from unregistered Leads, and the
// daily clock job moves BAs along the B2B "6+6" clock (Active -> Inactive at month 6, Inactive BA Queue at month 12).
// The platform feed (transactions) is generated alongside and written as the tp-sim seed, so both agree.
//
// Needs the unregistered seed first (it reads it for the dates, the used numbers and the Leads that register):
//   node scripts/seedgen/sim-unregistered.mjs && node scripts/seedgen/sim-registered.mjs
import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import { TEAM, BOOK_CODES, BA_BLOCKS, rmDay, rmProfile, seasonFactor, holidayName, JOINED, workEmail, userExtras, leaverFields, LEFT_EARLIER } from './shared.mjs'
import { makeMeets } from './meets-sim.mjs'
import { seedMeetingRecords } from './meetings-rec.mjs'
import { makeLnd } from './lnd-sim.mjs'
import { makeOnboarding } from './onboarding-sim.mjs'
import { fillProfiles } from './profiles.mjs'
import { sendProductUpdates } from './product-updates-sim.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : d }
const UNREG = arg('unreg', path.join(ROOT, 'services/u-api/seed/pdms-db.json'))
const OUT = arg('out', path.join(ROOT, 'services/r-api/seed/idms-db.json'))
const TP_OUT = arg('tp-out', path.join(ROOT, 'services/tp-sim/seed/seed.generated.json'))
const MANIFEST = arg('manifest', path.join(ROOT, 'services/r-api/seed/registrations.manifest.json'))
const srcRoot = path.join(ROOT, 'apps/registered-dms/src')
const dbShim = path.join(ROOT, 'scripts/seedgen/plain-db.mjs')
register('./loader.mjs', { parentURL: import.meta.url, data: { srcRoot, dbShim } })

const U0 = JSON.parse(fs.readFileSync(UNREG, 'utf8'))
const SEED = Number(arg('seed', U0.meta.seed + 7))
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const r = mulberry(SEED)
Math.random = r
globalThis.setTimeout = () => 0
const pick = (a) => a[Math.floor(r() * a.length)]
const int = (a, b) => a + Math.floor(r() * (b - a + 1))
const chance = (p) => r() < p
const weighted = (pairs) => { let x = r() * pairs.reduce((s, p) => s + p[1], 0); for (const [v, w] of pairs) { if ((x -= w) < 0) return v } return pairs[0][0] }
const range = (a, b) => a + r() * (b - a)

const { setState } = await import('./plain-db.mjs')
const fmt = await import('@mh/core-ui/format.js')
const svc = async (f) => import(pathToFileURL(path.join(srcRoot, f)).href)
const M = await svc('data/masters.js')
// A free-standing template send has no meet or link to fill from, so it uses only templates that need nothing but the name.
// Meeting and registration-link messages come from their own flows, fully filled.
const GENERAL_WA = M.WA_TEMPLATES.filter((t) => !/\{(?!name\})\w+\}/.test(t.body))
const L = await svc('services/lifecycle.js')
const C = await svc('services/calls.js')
const W = await svc('services/work.js')
globalThis.__SITE_KEY = 'investor' // the in-process meeting service answers as this website
const FAKE = await import('./fake-meet-client.mjs')
const MT = await svc('services/meetings.js')
const LND = (await svc('services/lnd.js')).lnd
const OB = await svc('services/onboarding.js')
const { seedLndTracks } = await import('@mh/core-ui/lnd/seed.js')
const { lndSettingsOf } = await import('@mh/core-ui/lnd/rules.js')

const DAY = 86400000
const START = U0.meta.windowStart; const DAYS = U0.meta.windowDays
const REAL_NOW = Date.parse(U0.meta.generatedAt)
const realDateNow = Date.now.bind(Date)
let simT = REAL_NOW
Date.now = () => simT
const setTime = (t) => { simT = t }
globalThis.__simNow = () => fmt.now()
const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const atTime = (day, h, m = 0) => day + (h * 60 + m) * 60000
/** A follow-up with a BA is booked inside one of the RM's two BA call blocks (shared.mjs), in 15-minute steps. */
const blockSlot = (day) => { const [h1, m1, h2, m2] = BA_BLOCKS[Math.floor(r() * BA_BLOCKS.length)]; const n = Math.floor(((h2 * 60 + m2) - (h1 * 60 + m1) - 15) / 15); return day + (h1 * 60 + m1 + 15 * Math.floor(r() * (n + 1))) * 60000 }
const isSun = (t) => new Date(t).getDay() === 0
const nextOpenDay = (t) => (isSun(t) ? t + DAY : t)
const addMonths = (t, m) => { const d = new Date(t); d.setMonth(d.getMonth() + m); return d.getTime() }
const ymd = (t) => new Date(t).toISOString().slice(0, 10).replace(/-/g, '')

// ---------------------------------------------------------------- names and identifiers (no clashes with the unregistered side)
const FIRST_M = ['Aarav', 'Vivaan', 'Ishaan', 'Kabir', 'Arnav', 'Dhruv', 'Ritvik', 'Yash', 'Varun', 'Harsh', 'Karan', 'Mohit', 'Nikhil', 'Pranav', 'Rohan', 'Sameer', 'Tarun', 'Gaurav', 'Himanshu', 'Jatin', 'Lalit', 'Manav', 'Farhan', 'Girish', 'Hemant', 'Kunal', 'Rajesh', 'Sanjay', 'Vikram', 'Ashok', 'Deepak', 'Mahesh', 'Suresh', 'Naveen', 'Pankaj', 'Rakesh', 'Sandeep', 'Umesh', 'Vinod', 'Anil', 'Ajay', 'Manoj', 'Prakash', 'Ramesh']
const FIRST_F = ['Aditi', 'Ananya', 'Diya', 'Kavya', 'Meera', 'Nisha', 'Pooja', 'Riya', 'Sanya', 'Tanvi', 'Shreya', 'Asha', 'Bhavna', 'Charu', 'Esha', 'Indu', 'Jaya', 'Lata', 'Neha', 'Priya', 'Rekha', 'Sunita', 'Usha', 'Vandana', 'Anjali', 'Deepa', 'Geeta', 'Kiran', 'Mamta', 'Seema']
const LAST = ['Sharma', 'Verma', 'Gupta', 'Patel', 'Iyer', 'Nair', 'Reddy', 'Kapoor', 'Desai', 'Joshi', 'Kulkarni', 'Menon', 'Bose', 'Chopra', 'Malhotra', 'Pillai', 'Saxena', 'Trivedi', 'Pandey', 'Bhat', 'Rao', 'Shetty', 'Agarwal', 'Mishra', 'Jain', 'Mehta', 'Shah', 'Singh', 'Yadav', 'Chauhan', 'Naidu', 'Banerjee', 'Das', 'Khanna', 'Sethi', 'Bhatia']
const FIRM_SUFFIX = ['Financial Services', 'Investments', 'Wealth Advisors', 'Capital', 'Associates', '& Co', 'Finserv', 'Consultants', 'Money Matters', 'Financial Planners']
const SOURCES = ['ARN Directory', 'Partner Referral', 'Webinar Attendees', 'Event - Mumbai 2026', 'Website Form', 'LinkedIn', 'Walk-in', 'Campaign Q4']
const ENTITY = [['Individual', 55], ['Proprietorship', 20], ['Partnership', 8], ['LLP', 5], ['Private Limited', 7], ['Other', 5]]
const PAN4 = { Individual: 'P', Proprietorship: 'P', Partnership: 'F', LLP: 'F', 'Private Limited': 'C', Other: 'T' }
const REL = ['Partner', 'Director', 'Employee', 'Operations', 'Spouse', 'Family']
const STREETS = ['MG Road', 'Station Road', 'Park Street', 'Lake View', 'Hill Road', 'Market Road', 'Civil Lines', 'Ring Road']
const CLIENT_COUNT = ['0–50', '51–200', '201–500', '501–1,000', 'Above 1,000']
const AUM_ELSE = ['Below ₹1 Cr', '₹1–5 Cr', '₹5–25 Cr', '₹25–100 Cr', 'Above ₹100 Cr']

const usedMobiles = new Set(); const usedPan = new Set(); const usedArn = new Set()
for (const c of U0.clients) for (const m of c.members) { for (const x of m.contacts || []) usedMobiles.add(x.mobile); if (m.pan) usedPan.add(m.pan); if (m.extra?.arn) usedArn.add(m.extra.arn) }
function mobile() { for (;;) { const m = String(pick([6, 7, 8, 9, 9, 9, 8, 7])) + String(int(100000000, 999999999)); if (!usedMobiles.has(m)) { usedMobiles.add(m); return m } } }
const L2 = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
function pan(entity) { for (;;) { const p = `${pick(L2)}${pick(L2)}${pick(L2)}${PAN4[entity] || 'P'}${pick(L2)}${int(1000, 9999)}${pick(L2)}`; if (!usedPan.has(p)) { usedPan.add(p); return p } } }
function arn() { for (;;) { const a = `ARN-${int(10000, 299999)}`; if (!usedArn.has(a)) { usedArn.add(a); return a } } }
let cidSeq = 70000; let famSeq = 20000; let pfSeq = 40000; let hndSeq = 0; let subSeq = 0; let memSeq = 60000
const nextCid = () => 'BA' + String(++cid).padStart(6, '0')Seq

// ---------------------------------------------------------------- state and team
const S = setState({
  users: [], clients: [], calls: [], events: [], notes: [], tasks: [], deals: [], wa: [], emails: [], activities: [],
  approvals: [], notifications: [], transfers: [], imports: [], poolSources: [], poolSourceLog: [], userAudit: [], junkLog: [],
  inbox: [], ackOutbox: [], f2Outbox: [], f2Sent: [], f2Last: {}, exceptions: [], tpInvCursor: null,
  jobs: { lastDailyRun: new Date(REAL_NOW).toDateString() },
  settings: { calendarView: 'Week', eventReminders: [10], showBusyToSupervisors: false },
  emailTemplates: M.EMAIL_TEMPLATES.map((t, i) => ({ id: 'ET-' + (i + 1), ...t, enabled: true })),
  seq: 90000, sessionUserId: null, activeCall: null, pendingLog: null, pendingConvert: null,
})
const codes = { ...BOOK_CODES, u_is6: ['INS500090', 'INS500091'] }
for (const [id, name, mhf, role, reportsTo, extra] of TEAM) S.users.push({ id, name, mhf_id: mhf, employeeId: mhf, email: workEmail(name), role, reportsTo, serverAccess: 'Both', ...userExtras(id, role, reportsTo), active: true, availability: 'Present', dataCodes: codes[id] ? [...codes[id]] : [], switches: { ...M.DEFAULT_SWITCHES[role] }, ...(extra || {}), ...leaverFields(id, START) })
// the unregistered seed must have the very same people (shared user directory, BRG-010)
if (JSON.stringify(U0.users.map((u) => [u.id, u.mhf_id, u.role, u.reportsTo, u.active])) !== JSON.stringify(S.users.map((u) => [u.id, u.mhf_id, u.role, u.reportsTo, u.active]))) throw new Error('The unregistered seed has a different user list: regenerate it first (npm run seed:unregistered).')
const RMS = S.users.filter((u) => u.role === 'IS' && u.active)
const byId = (id) => S.users.find((u) => u.id === id)

// ---------------------------------------------------------------- platform feed (transactions)
const tp = new Map() // cid -> { cid, pan, name, mobiles, platformFamilyId, advisorMhfId, registeredAt, investments: [] }
const PRODUCTS = [['MF Equity', 34], ['MF Debt', 18], ['FD', 14], ['NCD', 8], ['RBI Bond', 6], ['MF SIF', 5], ['Capital Gain Bond', 3], ['MF Gift City', 2]]
const AMOUNTS = { 'MF Equity': [[25000, 18], [50000, 20], [100000, 22], [200000, 18], [500000, 12], [1000000, 7], [2500000, 3]], 'MF Debt': [[100000, 20], [250000, 25], [500000, 25], [1000000, 20], [2500000, 10]], FD: [[100000, 25], [250000, 25], [500000, 25], [1000000, 15], [2500000, 10]], NCD: [[100000, 30], [250000, 30], [500000, 25], [1000000, 15]], 'RBI Bond': [[50000, 30], [100000, 35], [500000, 25], [1000000, 10]], 'MF SIF': [[500000, 40], [1000000, 40], [2500000, 20]], 'Capital Gain Bond': [[500000, 40], [1000000, 40], [5000000, 20]], 'MF Gift City': [[500000, 50], [1000000, 50]] }
const txAmount = () => { const p = weighted(PRODUCTS); return { product: p, amount: weighted(AMOUNTS[p]) } }
const txTime = (day) => atTime(day, 10, 0) + int(0, 330) * 60000 + int(0, 59) * 1000

// ---------------------------------------------------------------- BA records
function person(first, last, rel, key, entity, isPrimary, cid) {
  const [city, state] = pick(M.CITIES)
  const female = FIRST_F.includes(first)
  const p = {
    key, first_name: first, middle_name: '', last_name: last, gender: female ? 'Female' : 'Male', language: pick(M.LANGUAGES.slice(0, 7)),
    relationship: rel, pan: pan(entity), date_of_birth: '', panVerified: true, cid,
    contacts: [{ id: 'c' + ++subSeq, type: 'Residence', mobile: mobile(), is_whatsapp: chance(0.85) }, ...(chance(0.4) ? [{ id: 'c' + ++subSeq, type: 'Office', mobile: mobile(), is_whatsapp: false }] : [])],
    emails: chance(0.9) ? [{ id: 'e' + ++subSeq, email: `${first.toLowerCase()}.${last.toLowerCase()}${int(1, 99)}@examplemail.in` }] : [],
    addresses: [{ id: 'a' + ++subSeq, type: 'Office', address: `${int(1, 220)}, ${pick(STREETS)}`, city, pin: String(int(110001, 799999)), state, country: 'India' }],
    product: M.PRODUCT_INTEREST.filter(() => chance(0.3)).map((x) => x.key).slice(0, 3), extra: {}, city, state,
  }
  p.extra = { pan: p.pan, nationality: 'Indian' }
  return p
}
/** Business entity card and ARN/EUIN: filled for BAs that have been through onboarding; blank for a BA that has just registered
 *  (B2B_03 §17 default: the card starts blank at registration; ARN comes from the Pool data). */
function entityCard(p, entity, filled, arnNo) {
  const firm = entity !== 'Individual' || chance(0.25) ? `${pick(LAST)} ${pick(FIRM_SUFFIX)}` : ''
  p.extra = { ...p.extra, arn: arnNo || arn() }
  if (filled) Object.assign(p.extra, { entity_type: entity, firm_name: firm, arn_valid_till: new Date(addMonths(REAL_NOW, int(2, 30))).toISOString().slice(0, 10), euin: chance(0.8) ? `E${int(100000, 999999)}` : '', client_count_range: weighted([[CLIENT_COUNT[0], 25], [CLIENT_COUNT[1], 35], [CLIENT_COUNT[2], 22], [CLIENT_COUNT[3], 12], [CLIENT_COUNT[4], 6]]), aum_elsewhere_range: weighted([[AUM_ELSE[0], 20], [AUM_ELSE[1], 35], [AUM_ELSE[2], 28], [AUM_ELSE[3], 12], [AUM_ELSE[4], 5]]), preferred_calling_time: pick(['Morning', 'Afternoon', 'Evening', 'Any']) })
  else Object.assign(p.extra, { entity_type: '', firm_name: '' })
}
const nameOf = (c) => `${c.members[0].first_name} ${c.members[0].last_name}`
const addAct = (c, at, actor, type, text, extra = {}) => S.activities.push({ id: S.nextId('A'), clientId: c.id, at, actor, type, text, ...extra })

/** Everything a BA record needs, from its transaction history. `tx` is the platform history ([] = none yet). */
function buildBA({ rm, code, regAt, tx, entity, firstLast = null, members = null, originalSource, filled, handoverId = null, familyId = null, arnNo = null }) {
  const cid = nextCid()
  const female = chance(0.2); const first = firstLast?.[0] || pick(female ? FIRST_F : FIRST_M); const last = firstLast?.[1] || pick(LAST)
  const memberList = members || (() => {
    const l = [person(first, last, 'Primary', 'p', entity, true, cid)]
    if (chance(0.22)) { const n = int(1, 2); for (let i = 0; i < n; i++) l.push(person(pick(chance(0.3) ? FIRST_F : FIRST_M), last, pick(REL), 'm' + (i + 1), entity, false, nextCid())) }
    return l
  })()
  memberList[0].cid = cid // the record id is the primary's CID
  memberList.forEach((m, i) => { if (i > 0 && !m.clientId) m.clientId = `CRM-LEAD-2026-${++memSeq}` })
  entityCard(memberList[0], entity, filled, arnNo)
  const hid = handoverId || `HND-${ymd(regAt)}-${String(++hndSeq).padStart(4, '0')}`
  const c = {
    id: cid, cid, familyId: familyId || `FAM-${++famSeq}`, platformFamilyId: `PF-${++pfSeq}`, stage: 'Investor', members: memberList, verifiedKeys: memberList.map((m) => m.key),
    poolState: null, inactiveUntil: null, batchOf: null, assignedTo: rm?.id || null, sourceIs: rm?.id || null, dataCode: code || null, prevDataCode: null,
    takeoverDate: regAt, lastCallAt: null, callStatus: null, unassignedSince: null, totalCalls: 0, source: 'Prospect B2B', importDate: regAt, originalSource: originalSource || pick(SOURCES),
    movedFrom: null, movedOn: null, movedBy: null, msgWindowUntil: null, replyWindowUntil: null, counters: { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 },
    ownershipHistory: rm ? [{ userId: rm.id, dataCode: code, from: regAt, to: null }] : [], documents: [], createdAt: regAt, handoverIds: [hid],
    registeredAt: regAt, registeredFromStage: 'Lead',
  }
  applyTx(c, tx, regAt)
  memberList.forEach((m) => { tp.set(m.cid, { cid: m.cid, pan: m.pan, name: `${m.first_name} ${m.last_name}`, mobiles: (m.contacts || []).map((x) => x.mobile), platformFamilyId: c.platformFamilyId, advisorMhfId: rm?.mhf_id || null, registeredAt: regAt, selfRegistered: false, investments: m.key === 'p' ? tx : [] }) })
  S.clients.push(c)
  return c
}
/** Set the investment fields from a transaction list (what the platform lookup gives at registration, D02 §5.2.4). */
function applyTx(c, tx, regAt) {
  const sorted = [...tx].sort((a, b) => a.date - b.date)
  const last = sorted[sorted.length - 1]
  const total = sorted.reduce((s, x) => s + x.amount, 0)
  c.totalInvested = total || null
  if (!last) { Object.assign(c, { invStatus: 'Prospect', invClockStart: regAt, lastInvDate: null, lastInvProduct: null, lastInvAmount: null, aum: 0, invested: null }); return }
  const aum = Math.round(total * range(0.55, 1.45) / 1000) * 1000
  // status at the opening moment (the replay moves it on from there)
  Object.assign(c, { invStatus: START - last.date < 6 * 30.44 * DAY ? 'Active' : 'Inactive', invClockStart: last.date, lastInvDate: last.date, lastInvProduct: last.product, lastInvAmount: last.amount, aum, invested: Math.min(total, aum) })
}
const monthsBefore = (t, m) => addMonths(t, -m)
/** Transaction history ending at `lastTx`, going back no further than `from`; `rate` = transactions a month. */
function history(lastTx, from, rate) {
  const out = [{ date: lastTx, ...txAmount() }]
  let t = lastTx
  for (let i = 0; i < 40; i++) { t -= Math.round(-Math.log(1 - r()) * (30 / rate) * DAY); if (t < from + DAY) break; out.push({ date: sod(t) + (txTime(0) - sod(txTime(0))), ...txAmount() }) }
  return out.reverse()
}

// ---------------------------------------------------------------- opening book
S.activities.length = 0
const origin = [] // manifest: how each BA came to be, for the link step
const ONBOARD = 8 * DAY // product owner 28 Dec 2026: 1-1 Intro and Portal Training come before the first transaction
function openingBA(rm, cls) {
  const code = rm ? pick(rm.dataCodes) : null
  const entity = weighted(ENTITY)
  let regAt, tx = [], unassignedSince = null
  if (cls === 'New') {
    regAt = START - int(3, 85) * DAY + int(9, 17) * 3600000
    if (chance(0.45)) { const lastTx = Math.min(START - DAY, regAt + int(10, 60) * DAY); if (lastTx > regAt + 9 * DAY) tx = history(txTime(sod(lastTx)), regAt + ONBOARD, 1) }
  } else if (cls === 'Active') {
    const lastTx = START - int(2, 175) * DAY; regAt = lastTx - int(40, 1000) * DAY
    tx = history(txTime(sod(lastTx)), regAt + ONBOARD, range(0.7, 3))
  } else if (cls === 'Inactive') {
    const lastTx = START - int(188, 350) * DAY; regAt = lastTx - int(40, 900) * DAY
    tx = history(txTime(sod(lastTx)), regAt + ONBOARD, range(0.4, 1.5))
  } else { // Queue
    unassignedSince = START - int(1, 60) * DAY + int(8, 20) * 3600000
    if (chance(0.15)) { regAt = unassignedSince - 90 * DAY - int(1, 25) * DAY } else { const lastTx = unassignedSince - 365 * DAY - int(1, 15) * DAY; regAt = lastTx - int(40, 800) * DAY; tx = history(txTime(sod(lastTx)), regAt + ONBOARD, range(0.3, 1.2)) }
  }
  const c = buildBA({ rm, code, regAt, tx, entity, filled: cls !== 'New' && !(cls === 'Queue' && !tx.length) })
  if (cls === 'Queue') {
    const prev = pick(RMS.concat(byId('u_is6')))
    Object.assign(c, { stage: 'Unassigned', assignedTo: null, unassignedSince, prevDataCode: prev.dataCodes[0] || null, prevOwner: prev.id, sourceIs: prev.id, dataCode: prev.dataCodes[0] || null, invStatus: tx.length ? 'Inactive' : 'Prospect' })
    c.ownershipHistory = [{ userId: prev.id, dataCode: prev.dataCodes[0], from: regAt, to: unassignedSince }]
    addAct(c, unassignedSince, null, 'stage', 'Moved to Unassigned Investors (system)')
  }
  // history: the registration line, and the earlier calls as a count (opening balance)
  const owner = c.assignedTo || c.sourceIs
  const conv = byId(c.sourceIs)
  const d = new Date(regAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  addAct(c, regAt, null, 'stage', `Received from Prospect B2B on ${d}. Converted by ${conv?.name} (${conv?.mhf_id}).`)
  const k = int(1, 12); c.totalCalls = k; c.opening = { calls: k }
  const lastCall = cls === 'Queue' ? unassignedSince - int(5, 120) * DAY : START - (cls === 'Inactive' ? int(5, 120) : cls === 'New' ? int(1, 30) : int(1, 45)) * DAY
  c.lastCallAt = Math.max(lastCall, regAt + 3600000) + 36000000 % DAY; if (c.lastCallAt >= START) c.lastCallAt = START - 3600000
  c.callStatus = weighted([['Followup', 22], ['Interested', 14], ['Passive Communication', 34], ['Disconnected', 12], ['Not Interested', 18]])
  c.opening.lastCallAt = c.lastCallAt
  addAct(c, c.lastCallAt, owner, 'owner', `Carried in from the previous system: ${k} earlier call${k > 1 ? 's' : ''}`)
  if (cls !== 'Queue') {
    if (['Followup', 'Interested'].includes(c.callStatus) && chance(0.65)) addEvent(c, owner, blockSlot(nextOpenDay(START + int(0, DAYS - 3) * DAY)), c.lastCallAt + 600000, true)
    if (chance(0.1)) S.notes.push({ id: S.nextId('NT'), clientId: c.id, title: pick(['Team size', 'Platform used today', 'Best time to call', 'Key products']), content: pick(['Equity SIPs are the main business.', 'Two employees handle operations.', 'Prefers a call after 5 pm.', 'Mostly FD and NCD.']), createdBy: owner, createdAt: c.lastCallAt, updatedAt: c.lastCallAt, pinnedHome: false, pinnedClient: false })
  }
  OBS.opening(c, tx, regAt, cls) // onboarding checklist (1-1 Intro, Portal Training)
  origin.push({ cid: c.cid, familyId: c.familyId, platformFamilyId: c.platformFamilyId, handoverId: c.handoverIds[0], ownerId: c.assignedTo, registeredAt: regAt, queue: cls === 'Queue', fromRecordId: null })
  return c
}
function addEvent(c, owner, start, createdAt, opening = false, extra = {}) {
  const e = { id: S.nextId('EV'), clientId: c.id, type: 'Call Follow-up', title: pick(['Follow-up: product mix', 'Call back: portal login help', 'Review last month transactions', 'Discuss new product launch', 'Follow-up: reactivation', 'Check pending documents']), allDay: false, start, end: start + 1800000, clientNames: [nameOf(c)], attendees: [owner], description: '', createdBy: owner, createdAt, reminders: [10], ...(opening ? { opening: true } : {}), ...extra }
  S.events.push(e); return e
}

const MS = makeMeets({ S, MT, C, FAKE, setTime, r, pick, int, chance, weighted, siteKey: 'investor', start: START, days: DAYS })
const OBS = makeOnboarding({ S, MT, OB, FAKE, MS, setTime, int, chance, pick, weighted, start: START, now: REAL_NOW })
for (const rm of S.users.filter((u) => u.role === 'IS' && !LEFT_EARLIER.has(u.id))) {
  if (JOINED[rm.id]) continue // joins during the window; gets BAs from the Queue after joining
  const n = rm.active ? int(185, 255) : 60
  for (let i = 0; i < n; i++) openingBA(rm, weighted([['New', 7], ['Active', 50], ['Inactive', 43]]))
}
for (let i = 0; i < 300; i++) openingBA(null, 'Queue')

// opening deals (planned business): a mix of settled, rejected, expired and still scheduled
const AMC_LIST = Object.keys(M.AMCS)
function dealRows() {
  const rows = []
  for (let i = 0, n = chance(0.35) ? 2 : 1; i < n; i++) {
    const p = pick(['MF Equity', 'MF Equity', 'MF Debt', 'FD', 'NCD', 'RBI Bond', 'MF SIF', 'Capital Gain Bond', 'MF Gift City'])
    const row = { product: p, amount: weighted(AMOUNTS[p]) }
    if (p.startsWith('MF')) { const amc = pick(AMC_LIST); Object.assign(row, { amc, scheme: pick(M.AMCS[amc]) }) }
    if (p === 'FD') Object.assign(row, { company: pick(M.FD_COMPANIES), tenure: pick(M.FD_TENURES) })
    if (p === 'NCD') Object.assign(row, { issuer: pick(M.NCD_ISSUERS) })
    rows.push(row)
  }
  return rows
}
function openingDeal(c, st) {
  const owner = c.assignedTo
  const start = st === 'Scheduled' ? atTime(START + int(0, DAYS - 2) * DAY, int(10, 17), pick([0, 30])) : atTime(START - int(3, 70) * DAY, int(10, 17), pick([0, 30]))
  const rows = dealRows(); const total = rows.reduce((s, x) => s + x.amount, 0)
  const created = Math.min(start - int(1, 14) * DAY, START - 3600000)
  const d = { id: S.nextId('DL'), clientId: c.id, allDay: false, start, end: start + 3600000, rows, total, status: st, finalAmount: st === 'Completed' ? Math.round(total * range(0.7, 1.1) / 1000) * 1000 : null, remark: st === 'Completed' ? pick(['BA placed the business through the platform.', 'Closed after the second call.']) : st === 'Rejected' ? pick(['BA postponed the plan.', 'Client changed the product.']) : '', createdBy: owner, updatedAt: st === 'Scheduled' ? created : start + 3600000, opening: true }
  S.deals.push(d); addAct(c, created, owner, 'deal', `has created the deal (₹${total.toLocaleString('en-IN')})`, { dealId: d.id })
}
for (const c of S.clients.filter((x) => x.stage === 'Investor' && x.assignedTo && x.invStatus !== 'Prospect')) {
  if (c.invStatus === 'Active' && chance(0.14)) openingDeal(c, weighted([['Scheduled', 35], ['Completed', 35], ['Rejected', 10], ['Expired', 20]]))
  else if (c.invStatus === 'Inactive' && chance(0.04)) openingDeal(c, pick(['Scheduled', 'Rejected', 'Expired']))
}

// ---------------------------------------------------------------- registrations during the window (from unregistered Leads)
const uCalls = new Map(); for (const x of U0.calls) { if (!uCalls.has(x.clientId)) uCalls.set(x.clientId, []); uCalls.get(x.clientId).push(x) }
const candidates = U0.clients.filter((c) => c.stage === 'Lead' && c.assignedTo && users_active(c.assignedTo) && (uCalls.get(c.id) || []).some((x) => x.status === 'Connected' && x.subStatus === 'Followup'))
function users_active(id) { return !!S.users.find((u) => u.id === id && u.active && u.role === 'IS') }
const regPlan = []
{
  const taken = new Set()
  const sorted = candidates.map((c) => ({ c, last: Math.max(...uCalls.get(c.id).map((x) => x.at + x.duration * 1000)) })).filter((x) => x.last > START + 3 * DAY && x.last < REAL_NOW - 6 * 3600000).sort((a, b) => a.last - b.last)
  const want = Math.round(RMS.length * 4 * DAYS / 30) // an activation RM registers about 4 BAs a month
  for (let i = 0; i < want && sorted.length; i++) { const idx = Math.floor((i + r()) * sorted.length / want); const x = sorted[Math.min(idx, sorted.length - 1)]; if (taken.has(x.c.id)) continue; taken.add(x.c.id); regPlan.push({ rec: x.c, T: x.last + int(60, 150) * 60000 }) }
  regPlan.sort((a, b) => a.T - b.T)
}
function registerFromLead(plan) {
  const { rec, T } = plan
  const rm = byId(rec.assignedTo); const code = rm.dataCodes[0]
  setTime(T); S.sessionUserId = null
  const hid = `HND-${ymd(T)}-${String(++hndSeq).padStart(4, '0')}`
  const members = rec.members.map((m, i) => {
    const cid = nextCid(); const entity = rec.members[0].extra?.entity_type || 'Individual'
    const p = { ...JSON.parse(JSON.stringify(m)), key: i === 0 ? 'p' : 'm' + i, cid, panVerified: true, pan: m.pan || pan(entity) }
    p.extra = { ...(m.extra || {}), pan: p.pan, nationality: 'Indian' }
    usedPan.add(p.pan); delete p.investor
    return p
  })
  const entity = rec.members[0].extra?.entity_type || 'Individual'
  const c = buildBA({ rm, code, regAt: T, tx: [], entity, members, originalSource: rec.source, filled: false, handoverId: hid, familyId: rec.familyId, arnNo: rec.members[0].extra?.arn || null })
  c.registeredFromStage = 'Lead'; c.source = 'Prospect B2B'; c.importDate = T
  const d = new Date(T).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  addAct(c, T, null, 'stage', `Received from Prospect B2B on ${d}. Converted by ${rm.name} (${rm.mhf_id}).`)
  OBS.register(c)
  S.notifications.push({ id: S.nextId('N'), to: rm.id, code: 'INV-REG', text: `${nameOf(c)} has been registered as a BA and added to your Registered BA list. Click to view.`, link: { path: '/investors' }, filterIds: [c.id], at: T, read: false, tab: 'All' })
  origin.push({ cid: c.cid, familyId: c.familyId, platformFamilyId: c.platformFamilyId, handoverId: hid, ownerId: rm.id, registeredAt: T, queue: false, fromRecordId: rec.id })
  return c
}

// ---------------------------------------------------------------- the replay
const handled = new Set(); const stats = { calls: 0, connected: 0, deals: 0, tx: 0, wa: 0, emails: 0, reg: 0 }
const NC = [['Ringing', 38], ['Busy', 12], ['Switched Off', 16], ['Out of Coverage', 8], ['Reject', 8], ['Congestion', 4], ['Out of Circle', 4], ['Invalid Number', 3]]
const COMMENTS = {
  Followup: ['Asked to call after the market close; will share the month-end numbers.', 'Wants help with a failed transaction; promised a call back.', 'Needs the new product note; call again once it is sent.', 'Looking at a bigger FD placement next month.'],
  Interested: ['Interested in the new NCD issue for two clients.', 'Wants to place a debt fund SIP batch; asked for a plan.', 'Will bring a corporate FD investor; asked for rates.', 'Interested in the SIF product; wants a short training.'],
  'Passive Communication': ['Shared the weekly market update; no business this week.', 'Informed about the portal downtime; BA acknowledged.', 'Courtesy call; BA is travelling and will call back.', 'Told about the new commission circular.'],
  Disconnected: ['Call dropped, will try again.', 'Line was breaking; connected for a few seconds only.'],
  'Not Interested': ['No new business planned this quarter.', 'Moving most clients to another platform.', 'Asked us not to call about products.'],
}
const OUTCOMES = { New: [['Followup', 30], ['Interested', 14], ['Passive Communication', 28], ['Disconnected', 12], ['Not Interested', 16]], Active: [['Followup', 18], ['Interested', 16], ['Passive Communication', 38], ['Disconnected', 12], ['Not Interested', 16]], Inactive: [['Followup', 22], ['Interested', 9], ['Passive Communication', 26], ['Disconnected', 14], ['Not Interested', 29]] }
const firstWord = (s) => s.split(' ')[0]
function chooseMobile(c) { const pb = C.phoneBook(c); const prim = pb.find((p) => p.key === 'p' && p.numbers.length); const person = prim && chance(0.8) ? prim : pick(pb.filter((p) => p.numbers.length)); return person ? { mobile: pick(person.numbers), name: person.name } : null }

async function doBaCall(rm, c, t) {
  if (c.stage !== 'Investor' || c.assignedTo !== rm.id) return null
  const who = chooseMobile(c); if (!who) return null
  setTime(t)
  try { C.startCall(c, who.mobile, who.name) } catch (e) { return null }
  stats.calls++
  const cls = c.invStatus === 'Prospect' ? 'New' : c.invStatus
  const hr = new Date(t).getHours(); const hourF = hr < 15 ? 1 : 1.08
  if (!chance(Math.min(0.93, (cls === 'Inactive' ? 0.6 : 0.78) * PROF[rm.id].connect * hourF))) { setTime(t + int(18, 45) * 1000); C.endCall({ connected: false, reason: weighted(NC) }); return t + 45000 }
  stats.connected++
  const dur = Math.round(Math.max(30, 90 + (r() + r() + r() - 1.5) * 360)); const end = t + dur * 1000
  setTime(end); C.endCall({ connected: true })
  if (await MS.meetCall(c, who, end)) return end // a call about an upcoming bulk meet (outcome "Bulk meet" + response)
  const outcome = weighted((OUTCOMES[cls] || OUTCOMES.Active).map(([o, w]) => [o, o === 'Followup' || o === 'Interested' ? w * PROF[rm.id].followup : w]))
  if (['Followup', 'Interested'].includes(outcome)) {
    const start = blockSlot(nextOpenDay(sod(end) + weighted([[1, 28], [2, 22], [3, 14], [5, 14], [7, 14], [14, 8]]) * DAY))
    W.createEvent({ type: 'Call Follow-up', title: pick(['Follow-up: product mix', 'Call back: portal login help', 'Review last month transactions', 'Discuss new product launch', 'Follow-up: reactivation']), clientId: c.id, clientNames: [nameOf(c)], allDay: false, start, end: start + 1800000, description: '' })
  }
  const res = C.saveCallLog({ outcome, clientNameSel: who.name, comment: pick(COMMENTS[outcome]) })
  if (res?.offerDeal && chance(0.6)) {
    const start = atTime(nextOpenDay(sod(end) + int(2, 25) * DAY), int(10, 17), pick([0, 30]))
    try { setTime(end + int(60, 400) * 1000); W.createDeal(c.id, { allDay: false, start, end: start + 3600000, rows: dealRows() }); stats.deals++ } catch (e) { /* a deal an hour from another one */ }
  }
  if (['Followup', 'Interested', 'Passive Communication'].includes(outcome)) {
    if (chance(0.45)) { const wa = C.waNumbers(c)[0]; if (wa) { setTime(end + int(30, 900) * 1000); const tpl = pick(GENERAL_WA); try { C.sendWhatsApp(c, wa.mobile, { template: tpl.name, body: tpl.body.replace('{name}', firstWord(wa.name)) }); stats.wa++ } catch (e) { /* not on WhatsApp */ } } }
    if (chance(0.08)) { const em = C.emailRecipients(c).client[0]; if (em) { setTime(end + int(60, 1200) * 1000); const tpl = M.EMAIL_TEMPLATES.find((x) => x.name === 'meeting_followup') || M.EMAIL_TEMPLATES[0]; try { C.sendEmail(c, em.email, { template: tpl.name, subject: tpl.subject, body: tpl.body.replace('{name}', firstWord(em.name)) }); stats.emails++ } catch (e) { /* blocked */ } } }
  }
  await MS.maybeAddInterest(c, ['Followup', 'Interested', 'Passive Communication'].includes(outcome))
  LS.maybeSubscribe(c, res?.log?.id, ['Interested', 'Passive Communication'].includes(outcome))
  if (chance(0.1)) { setTime(end + int(20, 240) * 1000); W.createNote({ title: pick(['Business this month', 'Login issue', 'Team size', 'Product interest']), content: pick(['Equity SIPs are the main business.', 'Asked for a portal training.', 'Plans to add two sub-brokers.', 'Mostly FD and NCD.']), clientId: c.id }) }
  return end
}

async function baCalls(rm, ds, cap) {
  S.sessionUserId = rm.id
  const sat = new Date(ds).getDay() === 6
  const mineAll = S.clients.filter((c) => c.stage === 'Investor' && c.assignedTo === rm.id && c.takeoverDate < ds)
  const due = S.events.filter((e) => e.type === 'Call Follow-up' && !e.cancelled && e.createdBy === rm.id && e.start < ds + DAY && e.start >= ds - 6 * DAY && !handled.has(e.id) && S.clientById(e.clientId)?.stage === 'Investor' && S.clientById(e.clientId)?.assignedTo === rm.id).sort((a, b) => a.start - b.start)
  const upcoming = new Set(S.events.filter((e) => !e.cancelled && e.start >= ds + DAY && e.type === 'Call Follow-up').map((e) => e.clientId))
  const rem = (c) => L.remDays(c)
  const pool = mineAll.filter((c) => !upcoming.has(c.id) && (c.lastCallAt || 0) < ds - 5 * DAY).map((c) => {
    const k = c.invStatus === 'Prospect' ? (rem(c) <= 40 ? 0 : 2) : c.invStatus === 'Inactive' ? (rem(c) <= 60 ? 1 : 2) : (ds - (c.lastCallAt || 0) > 25 * DAY ? 3 : 4)
    return { c, k: k + r() * 1.6 }
  }).sort((a, b) => a.k - b.k).map((x) => x.c)
  const st = rmDay(rm.id, ds); if (st === 'off') return 0
  const f = PROF[rm.id].volume * seasonFactor(ds) * (st === 'half' ? 0.5 : st)
  const meetQ = MS.queueFor(rm.id, ds) // BAs waiting for a call about an upcoming bulk meet
  let pi = 0; let made = 0; const cap2 = Math.round((sat ? 14 : int(21, 29)) * f)
  for (const [h1, m1, h2, m2] of (st === 'half' ? BA_BLOCKS.slice(0, 1) : BA_BLOCKS)) {
    let t = atTime(ds, h1, m1) + int(0, 4) * 60000; const stop = Math.min(atTime(ds, h2, m2) - 11 * 60000, cap) // the longest call is 10.5 min: it must end inside the block
    while (made < cap2 && t < stop) {
      let c = null
      while (due.length && !c) { const e = due[0]; if (e.start > t) break; /* called at, never before, the booked time (the dashboard counts an earlier call as not done) */ due.shift(); handled.add(e.id); const cc = S.clientById(e.clientId); if (cc.stage === 'Investor' && cc.assignedTo === rm.id && !(cc.lastCallAt > e.createdAt + 60000 && cc.lastCallAt > e.start - DAY) && chance(0.96)) c = cc }
      if (!c) { while (meetQ.length) { const x = meetQ.shift(); if (x.stage === 'Investor' && x.assignedTo === rm.id) { c = x; break } } }
      if (!c) { while (pi < pool.length) { const x = pool[pi++]; if (x.stage === 'Investor' && x.assignedTo === rm.id) { c = x; break } } }
      if (!c) break
      const end = await doBaCall(rm, c, t); if (end == null) continue
      made++; t = end + int(40, 220) * 1000
    }
  }
  return made
}

/** Platform feed for the day: each BA transacts with its own rhythm; applied at 19:00 as the nightly feed (like pullInvestments). */
function platformDay(ds, cap) {
  const feedAt = Math.min(atTime(ds, 19, 0), cap); setTime(feedAt)
  for (const c of S.clients) {
    if (c.stage !== 'Investor' || !c.assignedTo || c.takeoverDate > ds + DAY) continue
    const p = c.invStatus === 'Prospect' ? 1 / 45 : c.invStatus === 'Inactive' ? 0.006 : (c.rate ??= range(0.7, 3) / 30)
    const dom = new Date(ds).getDate(); const sip = dom <= 10 ? 1.35 : dom >= 26 ? 1.1 : 0.85
    if (!chance(p * sip * seasonFactor(ds)) || isSun(ds) || holidayName(ds)) continue
    const date = txTime(ds); if (date > feedAt || date < c.takeoverDate) continue
    if (c.invStatus === 'Prospect' && !(c.onboarding?.portal.state === 'Done' && c.onboarding.portal.at < date)) continue // onboarded before the first transaction (product owner 28 Dec 2026)
    const x = { date, ...txAmount() }; stats.tx++
    tp.get(c.cid)?.investments.push(x)
    if (!c.lastInvDate || x.date >= c.lastInvDate) Object.assign(c, { lastInvDate: x.date, lastInvProduct: x.product, lastInvAmount: x.amount, invClockStart: x.date, reassignedUntil: null })
    c.aum = (c.aum || 0) + x.amount; c.totalInvested = (c.totalInvested || 0) + x.amount; c.invested = (c.invested || 0) + x.amount
    c.invStatus = 'Active'
    S.activities.push({ id: S.nextId('A'), clientId: c.id, at: feedAt, actor: null, type: 'stage', text: `Investment on the Transaction Platform: ${x.product}, ₹${Number(x.amount).toLocaleString('en-IN')}.` })
  }
}

const TASK_TITLES = ['Call Inactive BAs close to the Queue', 'Follow up New BAs with no transaction yet', 'Check pending portal training for new BAs', 'Review Interested BAs without a deal', 'Prepare reactivation list for next week']
const PROF = Object.fromEntries(S.users.map((u) => [u.id, rmProfile(u.id)]))
MS.setup()
const LS = makeLnd({ S, LND, W, M, setTime, pick, int, chance, weighted, siteKey: 'investor', start: START, days: DAYS, atTime, seedTracks: seedLndTracks, settingsOf: lndSettingsOf })
await LS.setup()
for (let d = 0; d <= DAYS; d++) { // day DAYS is today, up to the moment of generation
  const ds = START + d * DAY; const cap = REAL_NOW - 5 * 60000
  setTime(atTime(ds, 8, 0)); S.sessionUserId = 'u_admin'
  L.runClocks(true)
  if (d === 3) { setTime(atTime(ds, 8, 45)); S.sessionUserId = 'u_admin'; L.executeTransfer('u_is6', { codes: { INS500090: 'u_is2', INS500091: 'u_is5' } }) }
  if (d % 30 === 9 && !isSun(ds) && !holidayName(ds)) { // every month Admin gives Queue BAs to RMs ("Bonus BAs"): fresh clock (INV-009)
    setTime(atTime(ds, 8, 50)); S.sessionUserId = 'u_admin'
    const q = S.clients.filter((c) => c.stage === 'Unassigned').sort((a, b) => b.unassignedSince - a.unassignedSince)
    const takers = RMS.filter((u) => rmDay(u.id, ds) !== 'off').sort(() => r() - 0.5).slice(0, 9); if (JOINED.u_is12 && rmDay('u_is12', ds) !== 'off' && !takers.some((u) => u.id === 'u_is12')) takers.push(byId('u_is12'))
    for (const rm of takers) { const take = q.splice(0, int(8, 16)); if (take.length) L.assignUnassigned(take.map((x) => x.id), rm.id, rm.dataCodes[0]) }
  }
  if (d === Math.floor(DAYS * 0.5)) { setTime(atTime(ds, 15, 0)); S.sessionUserId = 'u_admin'; const ids = S.clients.filter((c) => c.stage === 'Unassigned' && !c.totalInvested && c.totalCalls >= 3 /* worked earlier */).slice(0, 6).map((c) => c.id); if (ids.length) L.adminJunk(ids, 'Registered by mistake; number and firm not traceable') }
  for (const plan of regPlan.filter((p) => p.T >= ds && p.T < ds + DAY && p.T < cap)) { registerFromLead(plan); stats.reg++ }
  if (!isSun(ds) && !holidayName(ds)) {
    let total = 0
    MS.refreshCache()
    for (const rm of RMS) total += await baCalls(rm, ds, cap)
    await OBS.day(ds, cap)
    await MS.closeUpTo(Math.min(atTime(ds, 23, 59), cap))
    OBS.afterMeets(Math.min(atTime(ds, 23, 59), cap))
    LS.day(d, ds, cap)
    // deals that came due today: Completed (the BA placed the business), Rejected, or left to expire (DEAL-009)
    setTime(Math.min(atTime(ds, 19, 5), cap))
    for (const dl of S.deals.filter((x) => x.status === 'Scheduled' && x.end < fmt.now() && x.end >= ds)) {
      const c = S.clientById(dl.clientId); if (c.stage !== 'Investor') continue
      S.sessionUserId = dl.createdBy
      const o = weighted([['Completed', 58], ['Rejected', 17], ['Leave', 25]])
      try {
        if (o === 'Completed') W.updateDeal(dl, { status: 'Completed', allDay: dl.allDay, start: dl.start, end: dl.end, rows: dl.rows, finalAmount: Math.round(dl.total * range(0.7, 1.1) / 1000) * 1000, remark: pick(['BA placed the business through the platform.', 'Closed after one more call.']) })
        else if (o === 'Rejected') W.updateDeal(dl, { status: 'Rejected', allDay: dl.allDay, start: dl.start, end: dl.end, rows: dl.rows, finalAmount: null, remark: pick(['BA postponed the plan.', 'Client changed the product.']) })
      } catch (e) { /* the deal stays Scheduled and expires */ }
    }    platformDay(ds, cap)
    process.stdout.write(`\rreplay day ${d + 1}/${DAYS}  BA calls so far ${stats.calls}   `)
  }
  // tasks from the TLs
  for (let k = 0; k < 2 && d < DAYS - 2 && !isSun(ds) && !holidayName(ds) && chance(k ? 0.3 : 0.6); k++) {
    const rm = pick(RMS.filter((u) => rmDay(u.id, ds) !== 'off')); if (!rm) break; const tl = byId(rm.reportsTo); S.sessionUserId = tl.id; setTime(atTime(ds, 9, 20))
    const task = W.createTask({ title: pick(TASK_TITLES), description: '', priority: pick(['Low', 'Medium', 'High']), assignedTo: rm.id, due: atTime(ds + int(2, 6) * DAY, 18, 0) })
    if (task.due < REAL_NOW && chance(0.65)) { S.sessionUserId = rm.id; setTime(Math.min(task.due - int(1, 40) * 3600000, REAL_NOW - 60000)); W.updateTask(task, chance(0.85) ? { status: 'Completed', remark: pick(['Done and shared with the team lead.', 'Completed as asked.']) } : { status: 'Rejected', remark: 'Not possible this week, moved to next week.' }) }
  }
}
process.stdout.write('\n')
await OBS.fillUpcoming() // recurring Portal Training (product owner 28 Dec 2026)

// ---------------------------------------------------------------- finish
Date.now = realDateNow; S.sessionUserId = null
setTime(REAL_NOW); Date.now = () => REAL_NOW
L.runClocks(true)
for (const rm of RMS) { S.sessionUserId = rm.id; L.generateWarnings(rm.id) }
S.sessionUserId = null; Date.now = realDateNow
// a meet link that took its person into the meet was delivered (28 Dec 2026: no "attended" without a link that reached them)
const MEET_JOINED = new Set((S.meetInvites || []).filter((i) => i.attendance?.attended).map((i) => i.id))
for (const m of S.wa) { if (m.direction !== 'Sent' || m.status === 'Not on WhatsApp') continue; m.status = REAL_NOW - m.at < 15 * 60000 ? 'Sent' : MEET_JOINED.has(m.meetInviteId) ? weighted([['Read', 45], ['Delivered', 55]]) : weighted([['Read', 36], ['Delivered', 52], ['Sent', 4], ['Failed', 8]]) }
for (const m of S.wa.slice()) {
  if (m.direction !== 'Sent' || !['Read', 'Delivered'].includes(m.status) || !chance(0.3)) continue
  const at = m.at + int(10, 360) * 60000; if (at > REAL_NOW) continue
  const c = S.clientById(m.clientId)
  S.wa.push({ id: S.nextId('WA'), clientId: m.clientId, stage: m.stage, mobile: m.mobile, at, direction: 'Received', type: 'Free Text', template: null, body: pick(['Thanks, please share the details.', 'Okay, will call you back.', 'Please send the product note.', 'Will place the business tomorrow.']), status: 'Received', sentBy: c.assignedTo })
  c.replyWindowUntil = Math.max(c.replyWindowUntil || 0, at + 24 * 3600000)
}
S.wa.sort((a, b) => a.at - b.at)
for (const m of S.emails) m.status = REAL_NOW - m.at < 15 * 60000 ? 'Sent' : MEET_JOINED.has(m.meetInviteId) ? weighted([['Opened', 50], ['Delivered', 50]]) : weighted([['Opened', 40], ['Delivered', 48], ['Sent', 4], ['Bounced', 8]])
S.activities.sort((a, b) => a.at - b.at); S.calls.sort((a, b) => a.at - b.at)
// a few past sends to the product update lists (after the status rewrite above, which would change theirs)
Date.now = () => simT
console.log('product updates:', JSON.stringify(sendProductUpdates({ S, BC: await svc('services/broadcasts.js'), LND, setTime, now: REAL_NOW })))
Date.now = realDateNow
S.f2Outbox = [] // the unregistered seed already carries each family's current owner (written by the link step)
for (const c of S.clients) delete c.rate

// ---------------------------------------------------------------- write
// ---- Profile section (profiles.mjs): about 90% of BAs; a BA registered from a Lead keeps the Lead's profile
fillProfiles(S.clients, 0.9, { from: U0.clients, origin })

OBS.finish()
console.log('onboarding:', JSON.stringify(OBS.stats))
console.log('meeting records:', JSON.stringify(seedMeetingRecords({ S, FAKE, site: 'investor', now: REAL_NOW })))
MS.writePart(path.join(ROOT, 'services/meet-sim/seed/part-investor.json'))
console.log('meets:', JSON.stringify(MS.stats))
console.log('L&D:', JSON.stringify(LS.stats))
const state = JSON.parse(JSON.stringify(S))
for (const k of ['sessionUserId', 'activeCall', 'pendingLog', 'pendingConvert']) delete state[k]
state.meta = { generatedAt: U0.meta.generatedAt, windowStart: START, windowDays: DAYS, seed: SEED, generator: 'scripts/seedgen/sim-registered.mjs', unregisteredSeed: path.basename(UNREG) }
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(state))
const advisors = S.users.map((u) => ({ mhfId: u.mhf_id, name: u.name }))
const legacy = JSON.parse(fs.readFileSync(path.join(ROOT, 'services/tp-sim/seed.json'), 'utf8'))
fs.mkdirSync(path.dirname(TP_OUT), { recursive: true })
fs.writeFileSync(TP_OUT, JSON.stringify({ _note: 'Generated by scripts/seedgen/sim-registered.mjs. Absolute dates.', advisors, examples: legacy.examples, clients: [...tp.values()].map((x) => ({ ...x, investments: x.investments.sort((a, b) => a.date - b.date) })) }))
fs.writeFileSync(MANIFEST, JSON.stringify(origin))
const by = (st) => state.clients.filter((c) => c.stage === st).length
const inv = state.clients.filter((c) => c.stage === 'Investor')
const cnt = (s) => inv.filter((c) => c.invStatus === s).length
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB), ${TP_OUT.replace(ROOT, '.')}, ${MANIFEST.replace(ROOT, '.')}`)
console.log(`BAs ${state.clients.length}: held by RMs ${inv.length} (New ${cnt('Prospect')}, Active ${cnt('Active')}, Inactive ${cnt('Inactive')}), Inactive BA Queue ${by('Unassigned')}, Junk ${by('Junk')}`)
console.log(`calls ${state.calls.length} (connected ${stats.connected}), events ${state.events.length}, deals ${state.deals.length} (${['Scheduled', 'Completed', 'Rejected', 'Expired'].map((s) => `${s} ${state.deals.filter((x) => x.status === s).length}`).join(', ')}), transactions in window ${stats.tx}, registrations in window ${stats.reg}`)
console.log(`WhatsApp ${state.wa.length}, emails ${state.emails.length}, notes ${state.notes.length}, tasks ${state.tasks.length}, activities ${state.activities.length}, notifications ${state.notifications.length}`)
