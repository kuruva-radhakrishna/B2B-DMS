// bridge: the ONLY door between Prospect DMS and Investor DMS. Six flows, nothing more:
//   F1 Investor handover (P -> I), F1-ack (I -> P), F2 Family log (I -> P), F3 Number check (P asks; I and tp-sim answer),
//   F4 Busy blocks (both ways), F5 Investor figures (P asks, I answers: dashboard counts and amounts per employee ID).
// Every message: own Admin switch, content stripped to the allowed fields (and the stripping logged), append-only
// audit log with a SHA-256 hash of the content and a hash chain so an edited line is detectable.
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadEnv, dataDirOf, serve, send, readBody, readJson, writeJson, renameRetry, appendJsonl, readJsonl, sha256 } from '../lib/common.mjs'

const env = loadEnv()
const DIR = path.dirname(fileURLToPath(import.meta.url))
const DATA = dataDirOf('bridge')
const STATE = path.join(DATA, 'bridge-state.json')
const AUDIT = path.join(DATA, 'audit.jsonl')
const FAMLOG = path.join(DATA, 'family-log.jsonl')
const CONTRACT = path.join(DIR, 'contract', 'handover-contract.json')
fs.mkdirSync(DATA, { recursive: true })

const FLOWS = {
  F1: 'F1 Investor handover', F1_ACK: 'F1-ack Handover acknowledgement', F2: 'F2 Family log', F3: 'F3 Number check', F4: 'F4 Busy blocks',
  F5: 'F5 Investor figures',
}
// B2B: no family concept (P2a): F2 (family log) is OFF by default; its routes and audit code stay in place
const DEFAULT_OFF = new Set(['F2'])
const onOff = (v, flow) => String(v || (DEFAULT_OFF.has(flow) ? 'off' : 'on')).toLowerCase() !== 'off'
function freshState() {
  const switches = {}
  for (const k of Object.keys(FLOWS)) switches[k] = { on: onOff(env['FLOW_' + k], k), status: 'Pending compliance sign-off', changedAt: null, changedBy: null }
  return { switches, handovers: {}, busy: { prospect: [], investor: [] }, famSeq: 0, auditSeq: 0, lastChain: '' }
}
let S = readJson(STATE, null) || freshState()
// a flow added later (F5) starts from .env on a bridge that already has a saved state
for (const k of Object.keys(FLOWS)) S.switches[k] ||= { on: onOff(env['FLOW_' + k], k), status: 'Pending compliance sign-off', changedAt: null, changedBy: null }
let famLog = readJsonl(FAMLOG)
const save = () => writeJson(STATE, S)
save()

// ---------------- audit ----------------
function audit(e) {
  const entry = { seq: ++S.auditSeq, at: new Date().toISOString(), ...e }
  entry.prevChain = S.lastChain
  entry.chain = sha256(S.lastChain + JSON.stringify(entry))
  S.lastChain = entry.chain
  appendJsonl(AUDIT, entry)
  save()
  return entry
}
/** Re-computes the chain; any edited, removed or reordered line breaks it. */
function verifyChain() {
  let prev = ''
  for (const e of readJsonl(AUDIT)) {
    const { chain, ...rest } = e
    if (rest.prevChain !== prev || sha256(prev + JSON.stringify(rest)) !== chain) return { ok: false, brokenAt: e.seq }
    prev = chain
  }
  return { ok: true }
}

// ---------------- callers ----------------
const callerOf = (req) => (req.headers['x-api-key'] === env.P_API_KEY ? 'P' : req.headers['x-api-key'] === env.I_API_KEY ? 'I' : null)
const actorOf = (req) => String(req.headers['x-actor'] || 'unknown').slice(0, 60)
// DECISION-26 (default, confirm): in the demo the website states the user's role; in production the bridge takes it
// from the company directory / SSO token. The website key still limits each caller to its own routes.
const isAdmin = (req) => req.headers['x-actor-role'] === 'Admin'
const SITE = { P: 'Prospect DMS', I: 'Investor DMS' }
const SITE_NAME = { P: 'Unregistered', I: 'Registered' } // names used in the shared user directory

// ---------------- shared user directory (B2B_09): one list of users for both websites ----------------
const DIRFILE = path.join(DATA, 'directory.json')
let D = readJson(DIRFILE, null) || { seq: 0, users: {}, teams: [], defaults: {}, audit: [], notices: [], noticeSeq: 0, bookSeq: 500000, handovers: {}, holdings: { Unregistered: null, Registered: null } }
const saveDir = () => writeJson(DIRFILE, D)
// 2 Jan 2027: "Create Prospect" is off for VP and President by default (B2B_09 §9); users saved earlier still had it on.
// Someone Admin switched on by hand (an override), or a default Admin changed, stays as it is.
{
  let fixed = 0
  for (const u of Object.values(D.users)) {
    if (!['VP', 'President'].includes(u.role) || !u.switches?.create_prospect || typeof u.overrides?.create_prospect === 'boolean' || D.defaults?.[u.role]?.create_prospect === true) continue
    u.switches = { ...u.switches, create_prospect: false }; u._ver = (u._ver || 0) + 1; u._seq = ++D.seq; fixed++
  }
  if (fixed) saveDir()
}
const HAS_BOOK = new Set(['IS', 'TL', 'VP', 'President']) // Activation + Onboarding ranks hold Book Codes
// Branch is switched off (product owner, 28 Dec 2026): branch edits are not accepted; values already stored are left alone
// and ignored by the websites. Turn on together with BRANCHES_ON in packages/core-ui/src/users/rules.js.
const BRANCHES_ON = false
const USER_FIELDS = ['id', 'name', 'mhf_id', 'employeeId', 'email', 'mobile', 'role', 'reportsTo', 'team', 'teamOf', 'serverAccess', 'availability', 'active', 'switches', 'overrides', 'selfBookCode', 'createdAt', 'deactivatedAt', 'deactivationReason', 'handoverId', 'userId', 'pan', ...(BRANCHES_ON ? ['branch'] : []), 'disableLogin', 'ipCheck', 'ipAddresses', 'screensOff', 'dateOfJoining', 'dateOfExit']
function cleanUser(u) {
  const o = {}; for (const k of USER_FIELDS) if (u[k] !== undefined) o[k] = u[k]
  if (/^\d{6}$/.test(o.userId || '')) D.userIdSeq = Math.max(D.userIdSeq || 100000, Number(o.userId))
  const n = /^INS(\d+)$/.exec(o.selfBookCode || ''); if (n) D.bookSeq = Math.max(D.bookSeq, Number(n[1])) // the next code is always above every code seen
  return o
}
const handoverView = (h) => ({ id: h.id, userId: h.userId, mode: h.mode, reason: h.reason, by: h.by, at: h.at, initiator: h.initiator, plans: h.plans, parts: h.parts, status: h.status, error: h.error })

function deny(req, res, url, why) {
  audit({ flow: '-', direction: '-', route: `${req.method} ${url.pathname}`, caller: SITE[callerOf(req)] || 'unknown', actor: actorOf(req), hash: null, result: 'forbidden', note: why })
  send(res, 403, { error: 'Forbidden: ' + why })
}
function flowOff(req, res, url, flow) {
  audit({ flow, direction: '-', route: `${req.method} ${url.pathname}`, caller: SITE[callerOf(req)], actor: actorOf(req), hash: null, result: 'blocked: flow switched off' })
  send(res, 503, { error: `${FLOWS[flow]} is switched off by Admin.`, flowOff: true })
}

// ---------------- stripping ----------------
const contract = () => JSON.parse(fs.readFileSync(CONTRACT, 'utf8'))
function pick(obj, allowed, where, stripped) {
  const out = {}
  for (const [k, v] of Object.entries(obj || {})) { if (allowed.includes(k)) out[k] = v; else stripped.push(where + k) }
  return out
}
function stripHandover(body) {
  const c = contract(); const stripped = []
  const out = pick(body, [...c.meta, ...c.group], '', stripped)
  out.members = (Array.isArray(out.members) ? out.members : []).map((m, i) => {
    const p = pick(m, c.person, `members[${i}].`, stripped)
    for (const [list, fields] of Object.entries(c.personLists)) if (Array.isArray(p[list])) p[list] = p[list].map((x, j) => pick(x, fields, `members[${i}].${list}[${j}].`, stripped))
    return p
  })
  out.contractVersion = c.contractVersion
  return { out, stripped }
}
const FAM_FIELDS = ['familyId', 'advisorMhfId', 'status', 'investedLast18Months', 'updatedAt']
const BUSY_FIELDS = ['userMhfId', 'start', 'end', 'allDay']
const ACK_FIELDS = ['status', 'reasonCode', 'at']
// F5: number fields only (the same lists as services/r-api/figures.mjs)
const F5_SERIES = ['calls', 'conn', 'talk', 'won', 'wonAmt', 'decided', 'rej', 'exp', 'sched', 'wa', 'email', 'lost']
const F5_NOW = ['investors', 'active', 'inactive', 'prospect', 'pipelineAmt', 'pipelineN', 'wk', 'nextWk', 'in30', 'later', 'wkAmt', 'nextWkAmt', 'in30Amt', 'laterAmt',
  'dealsToday', 'dealsToUpdate', 'fuToday', 'fuOverdue', 'runningOut', 'nearUnassigned', 'soonInactive', 'notCalled60', 'missed', 'tasksDue']
const F5_OUTCOME = /^[A-Za-z][\w ()/&'-]{0,39}$/ // a call outcome name from the Investor DMS list (e.g. "Not Interested")

// ---------------- routes ----------------
const P = ['P'], I = ['I'], BOTH = ['P', 'I']
const route = (method, re, who, flow, fn) => [method, re, async (req, res, m, url) => {
  const caller = callerOf(req)
  if (!caller || !who.includes(caller)) return deny(req, res, url, `${SITE[caller] || 'this caller'} may not call ${method} ${url.pathname}`)
  if (flow && !S.switches[flow].on) return flowOff(req, res, url, flow)
  return fn(req, res, m, url, caller)
}]
const adminRoute = (method, re, fn) => [method, re, async (req, res, m, url) => {
  if (!callerOf(req) || !isAdmin(req)) return deny(req, res, url, 'Admin of either website only')
  return fn(req, res, m, url)
}]

async function forward(url, items) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.BRIDGE_LOOKUP_KEY }, body: JSON.stringify({ items }), signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error(`${url} answered ${r.status}`)
  return (await r.json()).answers
}

const routes = [
  ['GET', /^\/health$/, (req, res) => send(res, 200, { ok: true, service: 'bridge' })],

  // ---- F1 Investor handover ----
  route('POST', /^\/handover$/, P, 'F1', async (req, res, m, url) => {
    const body = await readBody(req)
    const key = String(body.idempotencyKey || '')
    if (!/^HND-\d{8}-\d+$/.test(key)) return send(res, 400, { error: 'idempotencyKey must look like HND-yyyymmdd-seq' })
    const existing = S.handovers[key]
    if (existing && !(existing.status === 'Rejected' && req.headers['x-retry'] === '1')) {
      audit({ flow: 'F1', direction: 'Prospect DMS → bridge', route: 'POST /handover', caller: 'Prospect DMS', actor: actorOf(req), hash: existing.hash, result: 'duplicate: first result returned', ref: key })
      return send(res, 200, { handoverId: key, status: existing.status, reasonCode: existing.reasonCode || null, duplicate: true })
    }
    const { out, stripped } = stripHandover(body)
    out.handoverId = key
    const hash = sha256(out)
    S.handovers[key] = { handoverId: key, payload: out, hash, status: 'Delivered', reasonCode: null, receivedAt: new Date().toISOString(), ackAt: null, attempts: (existing?.attempts || 0) + 1, members: out.members.length, contractVersion: out.contractVersion }
    save()
    audit({ flow: 'F1', direction: 'Prospect DMS → bridge', route: 'POST /handover', caller: 'Prospect DMS', actor: actorOf(req), hash, result: existing ? 'accepted for retry' : 'accepted', ref: key, stripped: stripped.length ? stripped : undefined, members: out.members.length })
    send(res, 200, { handoverId: key, status: 'Delivered', hash, stripped })
  }),
  route('GET', /^\/handover\/inbox$/, I, 'F1', (req, res) => {
    const items = Object.values(S.handovers).filter((h) => h.status === 'Delivered').map((h) => ({ ...h.payload, _hash: h.hash, _attempts: h.attempts }))
    if (items.length) audit({ flow: 'F1', direction: 'bridge → Investor DMS', route: 'GET /handover/inbox', caller: 'Investor DMS', actor: actorOf(req), hash: sha256(items.map((i) => i._hash).join()), result: `delivered ${items.length}`, ref: items.map((i) => i.handoverId).join(' ') })
    send(res, 200, { items })
  }),
  route('GET', /^\/handover\/([^/]+)\/status$/, P, 'F1_ACK', (req, res, m) => {
    const h = S.handovers[decodeURIComponent(m[1])]
    if (!h) return send(res, 404, { error: 'unknown handover' })
    send(res, 200, { handoverId: h.handoverId, status: h.status, reasonCode: h.reasonCode, at: h.ackAt })
  }),
  route('POST', /^\/handover\/([^/]+)\/ack$/, I, 'F1_ACK', async (req, res, m, url) => {
    const id = decodeURIComponent(m[1]); const h = S.handovers[id]
    if (!h) return send(res, 404, { error: 'unknown handover' })
    const stripped = []; const ack = pick(await readBody(req), ACK_FIELDS, '', stripped)
    if (!['Accepted', 'Rejected'].includes(ack.status)) return send(res, 400, { error: 'status must be Accepted or Rejected' })
    const hash = sha256({ handoverId: id, ...ack })
    if (h.status === ack.status) { audit({ flow: 'F1_ACK', direction: 'Investor DMS → bridge', route: 'POST /handover/:id/ack', caller: 'Investor DMS', actor: actorOf(req), hash, result: 'duplicate ack', ref: id }); return send(res, 200, { ok: true, duplicate: true }) }
    h.status = ack.status; h.reasonCode = ack.reasonCode || null; h.ackAt = ack.at || new Date().toISOString()
    // DECISION-24 (default, confirm): data minimisation - once Investor DMS has answered, the bridge keeps only the hash.
    h.payload = null
    save()
    audit({ flow: 'F1_ACK', direction: 'Investor DMS → bridge', route: 'POST /handover/:id/ack', caller: 'Investor DMS', actor: actorOf(req), hash, result: ack.status + (ack.reasonCode ? ` (${ack.reasonCode})` : ''), ref: id, stripped: stripped.length ? stripped : undefined })
    send(res, 200, { ok: true })
  }),

  // ---- F2 Family log ----
  route('POST', /^\/family-log$/, I, 'F2', async (req, res) => {
    const body = await readBody(req)
    const mode = body.mode === 'snapshot' ? 'snapshot' : 'change'
    const stripped = []
    const entries = (body.entries || []).map((e, i) => pick(e, FAM_FIELDS, `entries[${i}].`, stripped))
      .filter((e) => e.familyId && ['Assigned', 'Unassigned'].includes(e.status))
    const snapshotId = mode === 'snapshot' ? 'SNAP-' + Date.now() : null
    const added = entries.map((e) => ({ seq: ++S.famSeq, mode, snapshotId, ...e, investedLast18Months: e.investedLast18Months === 'Yes' ? 'Yes' : 'No' }))
    for (const a of added) appendJsonl(FAMLOG, a)
    famLog.push(...added); save()
    audit({ flow: 'F2', direction: 'Investor DMS → bridge', route: 'POST /family-log', caller: 'Investor DMS', actor: actorOf(req), hash: sha256(added), result: `${mode}: ${added.length} entr${added.length === 1 ? 'y' : 'ies'}`, ref: added.length === 1 ? added[0].familyId : snapshotId || undefined, stripped: stripped.length ? stripped : undefined })
    send(res, 200, { ok: true, count: added.length, lastSeq: S.famSeq })
  }),
  route('GET', /^\/family-log$/, P, 'F2', (req, res, m, url) => {
    const since = Number(url.searchParams.get('since') || 0)
    const items = famLog.filter((e) => e.seq > since)
    if (items.length) audit({ flow: 'F2', direction: 'bridge → Prospect DMS', route: 'GET /family-log', caller: 'Prospect DMS', actor: actorOf(req), hash: sha256(items), result: `delivered ${items.length}` })
    send(res, 200, { items, lastSeq: S.famSeq })
  }),

  // ---- F3 Number check ----
  route('POST', /^\/number-check$/, P, 'F3', async (req, res) => {
    const body = await readBody(req)
    const items = [...new Set((body.items || []).map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 20000)
    let a1, a2
    try { [a1, a2] = await Promise.all([forward(`http://127.0.0.1:${env.I_API_PORT}/lookup`, items), forward(`http://127.0.0.1:${env.TP_SIM_PORT}/tp/lookup`, items)]) } catch (e) {
      audit({ flow: 'F3', direction: 'Prospect DMS → bridge', route: 'POST /number-check', caller: 'Prospect DMS', actor: actorOf(req), hash: sha256(items), result: 'failed: an answering system is unreachable', count: items.length })
      return send(res, 502, { error: 'Number check is not available right now.' })
    }
    const answers = items.map((item, i) => ({ item, exists: a1[i]?.exists === 'Yes' || a2[i]?.exists === 'Yes' ? 'Yes' : 'No' }))
    const yes = answers.filter((a) => a.exists === 'Yes').length
    audit({ flow: 'F3', direction: 'Prospect DMS ⇄ Investor DMS + tp-sim', route: 'POST /number-check', caller: 'Prospect DMS', actor: actorOf(req), hash: sha256(answers), result: `answered ${items.length} (${yes} Yes)`, count: items.length })
    send(res, 200, { answers })
  }),

  // ---- F5 Investor figures (product owner, 27 Nov 2026) ----
  // Prospect DMS shows an "Investor DMS" part on its dashboard. It asks for the people in its reader's view (employee
  // IDs) and the period's days; Investor DMS answers numbers per person. The bridge passes on only the allowed number
  // fields, and "lost" (moved to Unassigned) only when the reader is Admin.
  route('POST', /^\/investor-figures$/, P, 'F5', async (req, res) => {
    const body = await readBody(req)
    const users = [...new Set((body.users || []).map(String).filter((x) => /^[\w-]{1,20}$/.test(x)))].slice(0, 1000)
    const edges = (body.edges || []).map(Number).filter(Number.isFinite).slice(0, 400)
    const num = (o) => ({ from: Number(o?.from) || 0, to: Number(o?.to) || 0 })
    if (edges.length < 2) return send(res, 400, { error: 'edges: at least two times are needed' })
    let a
    try {
      const r = await fetch(`http://127.0.0.1:${env.I_API_PORT}/figures`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.BRIDGE_LOOKUP_KEY }, body: JSON.stringify({ users, edges, prev: num(body.prev), today: num(body.today), all: !!body.all }), signal: AbortSignal.timeout(8000) })
      if (!r.ok) throw new Error(`r-api answered ${r.status}`)
      a = await r.json()
    } catch {
      audit({ flow: 'F5', direction: 'Prospect DMS ⇄ Investor DMS', route: 'POST /investor-figures', caller: 'Prospect DMS', actor: actorOf(req), hash: null, result: 'failed: Investor DMS is unreachable', count: users.length })
      return send(res, 502, { error: 'Investor DMS figures are not available right now.' })
    }
    const stripped = []; const admin = isAdmin(req)
    const series = F5_SERIES.filter((k) => admin || k !== 'lost')
    const nums = (o, keys, where) => { const out = pick(o, keys, where, stripped); for (const k of Object.keys(out)) out[k] = Array.isArray(out[k]) ? out[k].map((v) => Number(v) || 0) : Number(out[k]) || 0; return out }
    const outcomes = (o, where) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => { const ok = F5_OUTCOME.test(k) && Number.isFinite(Number(v)); if (!ok) stripped.push(where + k); return ok }).slice(0, 30).map(([k, v]) => [k, Number(v)]))
    const figures = (x, who, withNow = true) => ({ series: nums(x.series, series, `${who}.series.`), prev: nums(x.prev, series, `${who}.prev.`), ...(withNow ? { now: nums(x.now, F5_NOW, `${who}.now.`) } : {}),
      week: nums(x.week, ['calls', 'conn', 'talkBins'], `${who}.week.`) /* talkBins: counts of connected calls by talk time */, outcomes: outcomes(x.outcomes, `${who}.outcomes.`) })
    const people = {}
    for (const [mhf, x] of Object.entries(a.people || {})) {
      if (!users.includes(mhf)) { stripped.push(`people.${mhf}`); continue }
      people[mhf] = figures(x, mhf)
    }
    const out = { asOf: Number(a.asOf) || Date.now(), people }
    // the company's total over every active IS (only for the "Money Honey average" of the comparison): no person in it
    if (body.all && a.all) out.all = { ...figures(a.all, 'all', false), n: Number(a.all.n) || 0 }
    audit({ flow: 'F5', direction: 'Investor DMS → bridge → Prospect DMS', route: 'POST /investor-figures', caller: 'Prospect DMS', actor: actorOf(req), hash: sha256(out), result: `answered ${Object.keys(people).length} of ${users.length} people`, count: users.length, stripped: stripped.length ? stripped.slice(0, 20) : undefined })
    send(res, 200, out)
  }),

  // ---- F4 Busy blocks ----
  ...[['prospect', P, 'Prospect DMS'], ['investor', I, 'Investor DMS']].flatMap(([side, who, site]) => [
    route('PUT', new RegExp(`^/busy/${side}$`), who, 'F4', async (req, res) => {
      const body = await readBody(req); const stripped = []
      const blocks = (body.blocks || []).map((b, i) => pick(b, BUSY_FIELDS, `blocks[${i}].`, stripped)).filter((b) => b.userMhfId && b.start && b.end)
      S.busy[side] = blocks; save()
      audit({ flow: 'F4', direction: `${site} → bridge`, route: `PUT /busy/${side}`, caller: site, actor: actorOf(req), hash: sha256(blocks), result: `published ${blocks.length} block(s)`, stripped: stripped.length ? stripped.slice(0, 20) : undefined })
      send(res, 200, { ok: true, count: blocks.length })
    }),
  ]),
  ...[['investor', P], ['prospect', I]].map(([side, who]) => route('GET', new RegExp(`^/busy/${side}$`), who, 'F4', (req, res, m, url) => {
    const user = url.searchParams.get('user'); const from = Number(url.searchParams.get('from') || 0); const to = Number(url.searchParams.get('to') || 8e15)
    send(res, 200, { blocks: S.busy[side].filter((b) => (!user || b.userMhfId === user) && b.end >= from && b.start <= to) })
  })),

  // ---- Shared user directory (B2B_09 §2, USR-013): ONE list of users for both websites. Company data, not a flow: no
  // switch. Reads: both websites. Writes (users, teams, defaults, handover requests): Admin of either website. Each
  // website keeps its own copy of the list for its pickers and applies what it reads here (packages/core-ui/src/users/service.js).
  route('GET', /^\/directory$/, BOTH, null, (req, res, m, url) => {
    const since = Number(url.searchParams.get('since') || 0); const nSince = Number(url.searchParams.get('noticeSince') || 0)
    const me = SITE_NAME[callerOf(req)]
    send(res, 200, {
      seq: D.seq, noticeSeq: D.noticeSeq, empty: !Object.keys(D.users).length,
      users: Object.values(D.users).filter((u) => u._seq > since), teams: D.teams, defaults: D.defaults,
      branches: D.branches || [], ips: D.ips || [], // Branch and IP Address masters
      notices: D.notices.filter((n) => n.seq > nSince),
      handovers: Object.values(D.handovers).filter((h) => ['Requested', 'Applied', 'Reverting'].includes(h.status) || Date.now() - h.at < 600000).map(handoverView),
      holdingsAt: { Unregistered: D.holdings.Unregistered?.at || null, Registered: D.holdings.Registered?.at || null }, me,
    })
  }),
  route('POST', /^\/directory\/seed$/, BOTH, null, async (req, res) => {
    const body = await readBody(req); let added = 0
    for (const u of Array.isArray(body.users) ? body.users : []) {
      if (!u?.id || D.users[u.id]) continue
      D.users[u.id] = { ...cleanUser(u), _ver: 1, _seq: ++D.seq }; added++
    }
    if (added && Array.isArray(body.teams) && !D.teams.length) D.teams = body.teams.map(String).slice(0, 200)
    D.bookSeq = Math.max(D.bookSeq, Number(body.maxBookNo) || 0)
    if (added) saveDir()
    send(res, 200, { ok: true, added, seq: D.seq })
  }),
  route('GET', /^\/directory\/holdings$/, BOTH, null, (req, res) => send(res, 200, { holdings: D.holdings })),
  route('PUT', /^\/directory\/holdings\/(Unregistered|Registered)$/, BOTH, null, async (req, res, m, url, caller) => {
    if (SITE_NAME[caller] !== m[1]) return deny(req, res, url, `${SITE[caller]} may publish only its own holdings`)
    const body = await readBody(req)
    D.holdings[m[1]] = { at: Date.now(), byUser: body.byUser && typeof body.byUser === 'object' ? body.byUser : {} }
    saveDir(); send(res, 200, { ok: true })
  }),
  adminRoute('PUT', /^\/directory\/users$/, async (req, res, m, url) => {
    const body = await readBody(req); const changes = Array.isArray(body.changes) ? body.changes : []
    // optimistic version check (B2B_09 §17): nothing is saved unless every user is still at the version the Admin read
    for (const c of changes) {
      const cur = D.users[c.user?.id]
      if (c.expectVer == null ? !!cur : !cur || cur._ver !== c.expectVer) return send(res, 409, { error: 'changed', userId: c.user?.id, by: cur?._by || null, at: cur?._at || null })
    }
    // a PAN belongs to one person (UM-002)
    const panTaken = changes.find((c) => c.user?.pan && Object.values(D.users).some((u) => u.id !== c.user.id && u.pan === c.user.pan && D.users[c.user.id]?.pan !== c.user.pan))
    if (panTaken) return send(res, 400, { error: 'This PAN already exist in the system' })
    D.bookSeq = Math.max(D.bookSeq, Number(body.maxBookNo) || 0)
    const out = []
    for (const c of changes) {
      const cur = D.users[c.user.id]; const next = { ...(cur || {}), ...cleanUser(c.user) }
      // a new person's User ID is never one that was given before (UM-001)
      if (!cur && (!next.userId || Object.values(D.users).some((u) => u.userId === next.userId))) next.userId = String(D.userIdSeq = (D.userIdSeq || 100000) + 1)
      if ((!cur && HAS_BOOK.has(next.role) && !next.selfBookCode) || c.newBookCode) next.selfBookCode = `INS${++D.bookSeq}` // a code is never reused (B2B_09 §7, §14)
      next._ver = (cur?._ver || 0) + 1; next._seq = ++D.seq; next._by = actorOf(req); next._at = Date.now()
      D.users[next.id] = next; out.push(next)
    }
    for (const a of Array.isArray(body.audit) ? body.audit : []) D.audit.push({ seq: D.audit.length + 1, at: Date.now(), by: String(a.by || ''), byName: String(a.byName || ''), userId: String(a.userId || ''), type: String(a.type || ''), field: String(a.field || ''), old: String(a.old ?? ''), new: String(a.new ?? ''), reason: String(a.reason || ''), handoverId: a.handoverId ? String(a.handoverId) : '', requestedByName: String(a.requestedByName || '').slice(0, 100), requestedByEmail: String(a.requestedByEmail || '').slice(0, 200), site: SITE_NAME[callerOf(req)] })
    for (const n of Array.isArray(body.notices) ? body.notices : []) if (n?.to && n.text) D.notices.push({ seq: ++D.noticeSeq, to: String(n.to), text: String(n.text).slice(0, 400), code: String(n.code || 'USR'), path: n.path ? String(n.path) : null, at: Date.now() })
    if (D.notices.length > 2000) D.notices.splice(0, D.notices.length - 2000)
    if (Array.isArray(body.teams)) D.teams = body.teams.map(String).slice(0, 200)
    if (body.defaults && typeof body.defaults === 'object') D.defaults = body.defaults
    if (BRANCHES_ON && Array.isArray(body.branches)) D.branches = body.branches.slice(0, 500)
    if (Array.isArray(body.ips)) D.ips = body.ips.slice(0, 1000)
    saveDir()
    audit({ flow: '-', direction: SITE[callerOf(req)] + ' → bridge', route: 'PUT /directory/users', caller: SITE[callerOf(req)], actor: actorOf(req), hash: sha256(out.map((u) => u.id + ':' + u._ver)), result: `directory: ${out.length} user(s) saved`, ref: out.map((u) => u.mhf_id).slice(0, 5).join(' ') })
    send(res, 200, { users: out, seq: D.seq, noticeSeq: D.noticeSeq })
  }),
  adminRoute('GET', /^\/directory\/audit$/, (req, res) => send(res, 200, { items: D.audit.slice().reverse() })),
  // Deactivation handover across both servers (B2B_09 §13.6): the Admin's website asks the other website to apply its part
  // and waits for the answer; nothing is final until both have answered (see core-ui users/service.js).
  adminRoute('POST', /^\/directory\/handovers$/, async (req, res) => {
    const b = await readBody(req); const initiator = SITE_NAME[callerOf(req)]
    if (!b.id || D.handovers[b.id]) return send(res, 400, { error: 'handover id missing or used' })
    const parts = {}; for (const s of ['Unregistered', 'Registered']) if (s !== initiator && b.plans?.[s]) parts[s] = { status: 'Pending', summary: null, error: null }
    D.handovers[b.id] = { id: String(b.id), userId: String(b.userId), mode: b.mode === 'handover' ? 'handover' : 'deactivate', reason: String(b.reason || '').slice(0, 400), by: String(b.by || ''), at: Date.now(), initiator, plans: b.plans || {}, parts, status: Object.keys(parts).length ? 'Requested' : 'Applied', error: null }
    saveDir()
    audit({ flow: '-', direction: SITE[callerOf(req)] + ' → bridge', route: 'POST /directory/handovers', caller: SITE[callerOf(req)], actor: actorOf(req), hash: sha256(D.handovers[b.id].plans), result: `handover ${b.id} requested`, ref: String(b.id) })
    send(res, 200, handoverView(D.handovers[b.id]))
  }),
  // the first open tab of a website to claim its part applies it; any other tab of that website gets 409 and leaves it alone
  route('POST', /^\/directory\/handovers\/([^/]+)\/claim$/, BOTH, null, (req, res, m, url, caller) => {
    const h = D.handovers[decodeURIComponent(m[1])]; if (!h) return send(res, 404, { error: 'unknown handover' })
    const part = h.parts[SITE_NAME[caller]]; if (!part) return deny(req, res, url, `${SITE[caller]} has no part in this handover`)
    const what = h.status === 'Reverting' ? 'revertClaimed' : 'claimed'
    if (part[what]) return send(res, 409, { error: 'already claimed' })
    part[what] = true; saveDir(); send(res, 200, { ok: true })
  }),
  route('POST', /^\/directory\/handovers\/([^/]+)\/result$/, BOTH, null, async (req, res, m, url, caller) => {
    const h = D.handovers[decodeURIComponent(m[1])]; if (!h) return send(res, 404, { error: 'unknown handover' })
    const site = SITE_NAME[caller]; const part = h.parts[site]; if (!part) return deny(req, res, url, `${SITE[caller]} has no part in this handover`)
    const b = await readBody(req)
    if (b.reverted) { part.status = 'Reverted'; if (Object.values(h.parts).every((p) => p.status === 'Reverted' || p.status === 'Failed')) h.status = 'Reverted' }
    else if (!b.ok && part.status === 'Applied') return send(res, 200, handoverView(h)) // a second tab of the same website: the first one's answer stands
    else if (!b.ok) { part.status = 'Failed'; part.error = String(b.error || 'failed').slice(0, 300); if (['Requested', 'Applied'].includes(h.status)) { h.status = 'Failed'; h.error = part.error } }
    else {
      if (h.status !== 'Requested') return send(res, 409, { error: 'not waiting for this part any more', status: h.status })
      part.status = 'Applied'; part.summary = b.summary && typeof b.summary === 'object' ? b.summary : null
      if (Object.values(h.parts).every((p) => p.status === 'Applied')) h.status = 'Applied'
    }
    saveDir(); send(res, 200, handoverView(h))
  }),
  adminRoute('POST', /^\/directory\/handovers\/([^/]+)\/finish$/, async (req, res, m) => {
    const h = D.handovers[decodeURIComponent(m[1])]; if (!h) return send(res, 404, { error: 'unknown handover' })
    const b = await readBody(req)
    if (b.outcome === 'Completed') h.status = 'Completed'
    else if (h.status === 'Requested') { h.status = 'Cancelled'; h.error = String(b.error || 'cancelled') }
    else if (['Applied', 'Failed'].includes(h.status) && Object.values(h.parts).some((p) => p.status === 'Applied')) { h.status = 'Reverting'; h.error = String(b.error || h.error || 'reverted') }
    else { h.status = 'Cancelled'; h.error = String(b.error || h.error || 'cancelled') }
    saveDir(); send(res, 200, handoverView(h))
  }),

  // ---- read-only for both websites: DECISION-25 (default, confirm) - switch states and the contract are not secret,
  // every screen needs them (manual fallback page, field list in the wizard). Changing a switch and the audit log stay Admin-only.
  route('GET', /^\/switches$/, BOTH, null, (req, res) => send(res, 200, { switches: S.switches, flows: FLOWS })),
  route('GET', /^\/contract$/, BOTH, null, (req, res) => send(res, 200, contract())),

  // ---- Admin of either website ----
  adminRoute('PUT', /^\/switches$/, async (req, res) => {
    const b = await readBody(req)
    const sw = S.switches[b.flow]; if (!sw) return send(res, 400, { error: 'unknown flow' })
    const before = { ...sw }
    if (typeof b.on === 'boolean') sw.on = b.on
    if (['Pending compliance sign-off', 'Approved'].includes(b.status)) sw.status = b.status
    sw.changedAt = new Date().toISOString(); sw.changedBy = actorOf(req); save()
    audit({ flow: b.flow, direction: '-', route: 'PUT /switches', caller: SITE[callerOf(req)], actor: actorOf(req), hash: sha256(sw), result: `switch ${before.on ? 'on' : 'off'} → ${sw.on ? 'on' : 'off'}; ${before.status} → ${sw.status}` })
    send(res, 200, { switches: S.switches })
  }),
  adminRoute('GET', /^\/audit$/, (req, res, m, url) => {
    const flow = url.searchParams.get('flow')
    const items = readJsonl(AUDIT).filter((e) => !flow || e.flow === flow).reverse()
    send(res, 200, { items, chain: verifyChain() })
  }),
  adminRoute('GET', /^\/audit\.csv$/, (req, res) => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const head = ['Seq', 'Date Time (UTC)', 'Flow', 'Direction', 'Route', 'Caller', 'Actor', 'Result', 'Reference', 'Content SHA-256', 'Stripped fields', 'Chain hash']
    const rows = readJsonl(AUDIT).map((e) => [e.seq, e.at, e.flow, e.direction, e.route, e.caller, e.actor, e.result, e.ref, e.hash, (e.stripped || []).join(' '), e.chain])
    send(res, 200, '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n'), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="bridge-audit-log.csv"' })
  }),
  adminRoute('GET', /^\/handovers$/, (req, res) => send(res, 200, { items: Object.values(S.handovers).map(({ payload, ...h }) => h) })),
  adminRoute('GET', /^\/family-log\/all$/, (req, res) => send(res, 200, { items: famLog.slice().reverse() })),
  ['POST', /^\/reset$/, (req, res) => {
    // demo reset (npm run reset:all); audit history is archived, never edited
    if (fs.existsSync(AUDIT)) renameRetry(AUDIT, path.join(DATA, `audit-archived-${Date.now()}.jsonl`))
    if (fs.existsSync(FAMLOG)) renameRetry(FAMLOG, path.join(DATA, `family-log-archived-${Date.now()}.jsonl`))
    S = freshState(); famLog = []; save()
    if (fs.existsSync(DIRFILE)) renameRetry(DIRFILE, path.join(DATA, `directory-archived-${Date.now()}.json`)) // the websites re-seed the user list from their own seeds
    D = { seq: 0, users: {}, teams: [], defaults: {}, audit: [], notices: [], noticeSeq: 0, bookSeq: 500000, handovers: {}, holdings: { Unregistered: null, Registered: null } }; saveDir()
    send(res, 200, { ok: true })
  }],
]

// Anything else: 403 and logged
for (const method of ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']) routes.push([method, /.*/, (req, res, m, url) => deny(req, res, url, 'route not allowed')])

serve({ name: 'bridge', port: env.BRIDGE_PORT, host: env.HOST, routes, onRequest: (req, res, url) => {
  // /reset only from this machine
  if (url.pathname === '/reset' && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) { send(res, 403, { error: 'local only' }); return false }
  return true
} })
