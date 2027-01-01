// User Management service, one copy for both websites (B2B_09). Each website passes in its own store and the few things that
// differ (what a person holds, how a handover moves this website's records).
//
// ONE USER LIST (USR-013). The list lives in the bridge's shared directory (services/bridge/server.mjs, /directory). Each website
// keeps a copy in db.users for its pickers and filters and, every few seconds, reads the changes from the bridge and applies
// them. An Admin's edit on either website is written to the bridge first (with a version check) and then appears on both.
// Fields that belong to one website only stay as they are (the Registered website's `dataCodes`).
//
// HANDOVER ACROSS BOTH SERVERS (§13.6). Records live in each website's own store, so each website moves its own part: the
// Admin's website validates and applies its part, asks the other website through the bridge to apply the other part, and only
// then deactivates the person. If any step fails, everything applied is reverted ("all or nothing"). If the other website
// does not answer, nothing moves.
import { reactive } from 'vue'
import { SWITCH_KEYS, SWITCHES, effectiveSwitches, overridesFor, typeOf, hasBookCode, RANK_LABEL, diffUser, reportsToError, downlineIds, serverAllows, normaliseUsers, nextUserId, generatePassword, canSignIn, branchUsers, ipUsers, DEFAULT_BRANCHES, BRANCHES_ON, IPV4_RE, PAN_TAKEN, isoDay, exitError, joiningError, handoverLeadError, NEW_ID, teamIdOf, teamLabel, teamOptionIds, defaultTeamOf, staleTeams } from './rules.js'
import { ALL_SCREENS, screenValues, screenOverrides, screensOffOf, isScreenKey } from './screens.js'
import { overLimit, planError, impact, toPool } from './handover.js'

// fields added with the BackOffice form; a bridge started before them drops them, so they are kept here (see put)
const EXTRA = ['teamOf', 'userId', 'pan', ...(BRANCHES_ON ? ['branch'] : []), 'disableLogin', 'ipCheck', 'ipAddresses', 'screensOff', 'dateOfJoining', 'dateOfExit']
const FIELDS = ['name', 'mhf_id', 'employeeId', 'email', 'mobile', 'role', 'reportsTo', 'serverAccess', 'availability', 'active', 'switches', 'overrides', 'selfBookCode', 'createdAt', 'deactivatedAt', 'deactivationReason', 'handoverId', ...EXTRA]
const TICK_MS = 8000; const HOLD_MS = 20000; const STALE_MS = 90000; const WAIT_MS = 25000
const other = (site) => (site === 'Unregistered' ? 'Registered' : 'Unregistered')
const siteName = { Unregistered: 'Prospect B2B', Registered: 'Registered B2B' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clone = (v) => JSON.parse(JSON.stringify(v))
export class UserError extends Error {}

/**
 * d = {
 *   db: () => store, site: 'Unregistered' | 'Registered', bridge: (method, path, body) => Promise<{ok,status,data,down}>,
 *   notify(to, code, text, link), now(), limit: 1500,
 *   holdings(ids|null) -> { [userId]: { prospects, leads, pl, poolBatch, pendingReg, tasks, approvals, codes:[{code,bas,new,active,inactive}], tracks:[{id,title}], hosted:[{id,label}], queue } }
 *   apply(plan, ctx) -> undo(): moves this website's part, throws UserError (nothing moved) if it can't
 *   record(entry): writes the handover into this website's RM Mapping history
 * }
 */
export function createUserMgmt(d) {
  const info = reactive({ ok: null, seq: 0, noticeSeq: 0, defaults: {}, branches: clone(DEFAULT_BRANCHES), ips: [], bridgeOld: false, handovers: [], audit: [], holdingsAt: { Unregistered: null, Registered: null }, remote: {}, lastError: '' })
  const db = () => d.db()
  let known = null // user ids the directory has told us about (first full read)
  let timer = null; let holdTimer = null; let ticking = false
  const undos = new Map() // handover id -> undo function of the part this website applied for another website

  const strip = (u) => { const o = {}; for (const k of FIELDS) if (u[k] !== undefined) o[k] = clone(u[k]); o.id = u.id; return o }
  /** Old users (before B2B) lack some fields: give them defaults, never change a value that exists. */
  function normalise(u) {
    if (!u.serverAccess) u.serverAccess = 'Both'
    if (!u.overrides) u.overrides = {}
    return u
  }
  function applyDirUser(du) {
    const list = db().users; let u = list.find((x) => x.id === du.id)
    if (u && u._ver === du._ver) return
    if (!u) { u = { ...strip(du) }; if (d.site === 'Registered' && hasBookCode(u.role)) u.dataCodes = u.selfBookCode ? [u.selfBookCode] : []; list.push(u); u = list[list.length - 1] }
    else for (const k of FIELDS) { if (du[k] !== undefined) u[k] = clone(du[k]); else if (k === 'deactivatedAt' || k === 'deactivationReason' || k === 'handoverId') delete u[k] }
    // a Book Code that is new for this person (created, or a new Self code after reactivation) is held by them on the Registered website
    if (d.site === 'Registered' && du.selfBookCode && hasBookCode(du.role) && !(u.dataCodes || []).includes(du.selfBookCode) && !(db().users.some((x) => x.id !== u.id && (x.dataCodes || []).includes(du.selfBookCode)))) u.dataCodes = [...(u.dataCodes || []), du.selfBookCode]
    u._ver = du._ver; normalise(u); normaliseUsers(list)
  }
  function deliver(notices) {
    const ns = db().notifications; if (!ns) return
    for (const n of notices) {
      if (ns.some((x) => x.dirSeq === n.seq)) continue
      if (!db().users.some((u) => u.id === n.to)) continue
      d.notify(n.to, n.code || 'USR', n.text, n.path ? { path: n.path } : null, null, { dirSeq: n.seq })
    }
  }
  const maxBookNo = () => Math.max(500000, ...db().users.flatMap((u) => [u.selfBookCode, ...(u.dataCodes || [])]).map((c) => Number(/^INS(\d+)$/.exec(c || '')?.[1] || 0)))

  // ------------------------------------------------------------ reading the directory
  async function tick() {
    if (ticking || !db()) return; ticking = true
    try {
      const r = await d.bridge('GET', `/directory?since=${known ? info.seq : 0}&noticeSince=${info.noticeSeq}`)
      info.ok = r.ok; if (!r.ok) return
      const x = r.data
      if (x.empty || !known) {
        // first writer wins: a website whose directory is empty publishes its own list; a user only this website knows is added too
        const have = new Set(x.users.map((u) => u.id))
        const missing = x.empty ? db().users : db().users.filter((u) => !have.has(u.id) && x.seq === 0)
        if (missing.length) await d.bridge('POST', '/directory/seed', { users: missing.map((u) => strip(normalise(u))), maxBookNo: maxBookNo() })
        if (x.empty) { const r2 = await d.bridge('GET', '/directory?since=0&noticeSince=0'); if (r2.ok) Object.assign(x, r2.data) }
      }
      // the Branch (switched off: BRANCHES_ON) and IP Address masters are shared; this website keeps a copy for when the bridge is away
      const dir = (db().settings.userDir ||= { noticeSeq: null })
      info.bridgeOld = x.branches === undefined
      if (!info.bridgeOld) {
        dir.branches = x.branches.length ? x.branches : clone(DEFAULT_BRANCHES); dir.ips = x.ips || []
      }
      info.branches = clone(dir.branches || DEFAULT_BRANCHES); info.ips = clone(dir.ips || [])
      for (const du of x.users) applyDirUser(du)
      normaliseUsers(db().users)
      // a person this website knows but the directory does not (added by a seed after the directory was made) is published too
      if (!known) {
        known = new Set(x.users.map((u) => u.id))
        const extra = db().users.filter((u) => !known.has(u.id))
        if (extra.length && !x.empty) await d.bridge('POST', '/directory/seed', { users: extra.map((u) => strip(normalise(u))), maxBookNo: maxBookNo() })
      }
      info.seq = x.seq; info.defaults = x.defaults || {}; info.holdingsAt = x.holdingsAt || info.holdingsAt
      const st = (db().settings.userDir ||= { noticeSeq: null })
      if (st.noticeSeq == null) st.noticeSeq = x.noticeSeq // a website that has just started does not replay old notices
      else if (x.notices.length) { deliver(x.notices); st.noticeSeq = x.noticeSeq }
      info.noticeSeq = st.noticeSeq
      info.handovers = x.handovers
      for (const u of db().users) normalise(u)
      await serveHandovers(x.handovers)
    } catch (e) { info.ok = false; info.lastError = String(e?.message || e) } finally { ticking = false }
  }
  async function publishHoldings() {
    try { const by = d.holdings(null); await d.bridge('PUT', `/directory/holdings/${d.site}`, { byUser: by }) } catch { /* next time */ }
  }
  function start() {
    if (timer) return
    normaliseUsers(db().users) // at once: the login page and the lists need the fields before the first directory read
    const dir = db().settings.userDir; if (dir?.branches) info.branches = clone(dir.branches); if (dir?.ips) info.ips = clone(dir.ips)
    setTimeout(tick, 300)
    timer = setInterval(tick, TICK_MS)
    setTimeout(publishHoldings, 3000)
    holdTimer = setInterval(publishHoldings, HOLD_MS)
  }

  // ------------------------------------------------------------ another website asked this one to apply its part
  async function serveHandovers(list) {
    for (const h of list) {
      const part = h.parts?.[d.site]; if (!part) continue
      if (h.status === 'Requested' && part.status === 'Pending' && !undos.has(h.id)) {
        const claim = await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/claim`)
        if (!claim.ok) continue
        let undo
        try { undo = d.apply(h.plans[d.site], { fromId: h.userId, handoverId: h.id, byId: h.by, reason: h.reason, kind: h.mode === 'deactivate' ? 'Deactivation handover' : 'Hand over only', remote: true }) } catch (e) {
          await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/result`, { ok: false, error: String(e?.message || e) }); continue
        }
        undos.set(h.id, undo)
        const r = await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/result`, { ok: true, summary: h.plans[d.site].summary || null })
        if (!r.ok) { undo(); undos.delete(h.id) } // the Admin's website gave up meanwhile: put it back
      } else if (h.status === 'Reverting' && part.status === 'Applied') {
        const claim = await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/claim`)
        if (!claim.ok) continue
        const undo = undos.get(h.id)
        if (!undo) { await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/result`, { ok: false, error: `${siteName[d.site]} could not revert (the page was reloaded). Check ${h.userId}'s records.` }); continue }
        try { undo() } catch { /* best effort: reported below */ }
        undos.delete(h.id)
        await d.bridge('POST', `/directory/handovers/${encodeURIComponent(h.id)}/result`, { reverted: true })
      } else if (['Completed', 'Cancelled', 'Reverted', 'Failed'].includes(h.status)) undos.delete(h.id)
    }
  }

  // ------------------------------------------------------------ writing users
  const reach = () => { if (info.ok === false) throw new UserError("The bridge can't be reached. Nothing has changed. Please try again later.") }
  async function put(body) {
    const r = await d.bridge('PUT', '/directory/users', { maxBookNo: maxBookNo(), ...body })
    if (r.status === 409 && r.data?.error === 'changed') { const by = r.data.by ? ` by ${r.data.by}` : ''; await tick(); throw new UserError(`This user was changed${by}${r.data.at ? ' at ' + new Date(r.data.at).toLocaleTimeString('en-IN') : ''}. Please reload. Nothing of your edit was saved.`) }
    if (!r.ok) throw new UserError(r.status === 403 ? 'Only Admin can change users.' : /PAN/.test(r.data?.error || '') ? PAN_TAKEN : r.down ? "The bridge can't be reached. Nothing has changed. Please try again later." : `Not saved (${r.data?.error || r.status}).`)
    for (const du of r.data.users) {
      const sent = body.changes?.find((c) => c.user.id === du.id)?.user
      applyDirUser(sent ? { ...Object.fromEntries(EXTRA.filter((k) => sent[k] !== undefined).map((k) => [k, sent[k]])), ...du } : du)
    }
    info.seq = Math.max(info.seq, r.data.seq)
    return r.data
  }
  const me = () => db().me
  // Team (product owner, 28 Dec 2026): `teamOf` = the leader's user id. A record saved before the field existed counts as
  // the team it was derived into, so the audit shows a real before and after.
  const byIdIn = (list) => (id) => list.find((u) => u.id === id)
  const withTeam = (u, list = db().users) => ({ ...u, teamOf: teamIdOf(byIdIn(list), u) })
  const teamName = (id) => teamLabel(db().users.find((u) => u.id === id)) // for audit rows
  /** After reports-to changes: everyone listed whose stored team leader is no longer above them moves to the default team of
   *  the new chain. Edits `changes` / `audit` in place. `after` = the user list as it will be. */
  function fixTeams(after, ids, changes, audit, extra = {}) {
    for (const { user, teamOf } of staleTeams(after, ids)) {
      const cur = db().users.find((u) => u.id === user.id); const was = user.teamOf // read first: \`user\` may be the object changed below
      let c = changes.find((x) => x.user.id === user.id)
      if (!c) { c = { user: strip(cur), expectVer: cur._ver || null }; changes.push(c) }
      c.user.teamOf = teamOf
      audit.push({ by: me().id, byName: me().name, userId: user.id, type: 'Team', field: 'Team', old: teamLabel(after.find((u) => u.id === was)), new: teamLabel(after.find((u) => u.id === teamOf)), ...extra })
    }
  }
  const auditRows = (userId, rows, extra = {}) => rows.map((r) => ({ by: me()?.id, byName: me()?.name, userId, type: r.type, field: r.field, old: r.old, new: r.new, ...extra }))
  const noticeAccess = (u) => ({ to: u.id, code: 'USR-ACCESS', text: 'Your access has been updated by Admin. Changes apply from your next action.' })

  /** Holdings used by section 11.3 checks and the Holdings tab: this website live, the other website as last published. */
  function holdingsOf(id) {
    const mine = d.holdings([id])[id] || null; const theirs = info.remote[other(d.site)]?.byUser?.[id] || null
    return { [d.site]: mine, [other(d.site)]: theirs }
  }
  /** Everyone's holdings on both websites at once (Employee Tree, Users list): this website live, the other as last published. */
  function holdingsAll() { return { [d.site]: d.holdings(null), [other(d.site)]: info.remote[other(d.site)]?.byUser || {} } }
  async function loadRemote() {
    const r = await d.bridge('GET', '/directory/holdings')
    if (!r.ok) { info.ok = false; return false }
    info.remote = r.data.holdings || {}
    const at = info.remote[other(d.site)]?.at
    return !!at && Date.now() - at < STALE_MS
  }
  /** Everything a person holds on both servers. Throws when the other website can't be reached (§13.6). */
  async function holdingsBoth(id) {
    const fresh = await loadRemote()
    if (!fresh) throw new UserError(`${siteName[other(d.site)]} can't be reached. Nothing has changed. Please open it and try again.`)
    return holdingsOf(id)
  }
  const sumHold = (h) => ({
    prospects: h.Unregistered?.prospects || 0, leads: h.Unregistered?.leads || 0, pendingReg: h.Unregistered?.pendingReg || 0, poolBatch: h.Unregistered?.poolBatch || 0,
    codes: h.Registered?.codes || [], tasks: (h.Unregistered?.tasks || 0) + (h.Registered?.tasks || 0), approvals: (h.Unregistered?.approvals || 0) + (h.Registered?.approvals || 0),
    tracks: [...(h.Unregistered?.tracks || []).map((t) => ({ ...t, site: 'Unregistered' })), ...(h.Registered?.tracks || []).map((t) => ({ ...t, site: 'Registered' }))],
    hosted: [...(h.Unregistered?.hosted || []), ...(h.Registered?.hosted || [])], queue: (h.Unregistered?.queue || 0) + (h.Registered?.queue || 0),
  })
  const plOf = (id) => { const x = (d.site === 'Unregistered' ? d.holdings([id])[id] : info.remote.Unregistered?.byUser?.[id]); return x?.pl || 0 }

  /** Why a change to type, rank, reports-to or server access can't be saved yet (§11.3): [] when it can. */
  async function changeBlockers(before, after) {
    const out = []; const users = db().users
    const typeChanged = typeOf(before.role) !== typeOf(after.role)
    const rankChanged = before.role !== after.role
    const accessLost = ['Unregistered', 'Registered'].filter((s) => serverAllows(before, s) && !serverAllows(after, s))
    if (!(typeChanged || rankChanged || accessLost.length)) return out
    let h = null
    try { h = sumHold(await holdingsBoth(before.id)) } catch (e) { return [e.message] }
    if (typeChanged && ['LND', 'Admin'].includes(typeOf(after.role)) && (h.prospects || h.leads || h.codes.some((c) => c.bas))) out.push(`${before.name} holds ${h.prospects} Prospects, ${h.leads} Leads and ${h.codes.reduce((s, c) => s + c.bas, 0)} BAs. Hand them over first (Deactivate wizard, Hand over only).`)
    if (accessLost.includes('Unregistered') && (h.prospects || h.leads)) out.push(`Removing Unregistered access is blocked while ${before.name} holds ${h.prospects + h.leads} Prospects and Leads.`)
    if (accessLost.includes('Registered') && h.codes.some((c) => c.bas)) out.push(`Removing Registered access is blocked while ${before.name} holds BAs.`)
    if (typeChanged && typeOf(before.role) === 'LND' && h.tracks.length) out.push(`${before.name} runs ${h.tracks.length} learning track(s). Give each a new L&D owner first.`)
    if (h.hosted.length && (['TL', 'VP', 'President', 'LND', 'LNDL', 'Admin'].includes(before.role) && !['TL', 'VP', 'President', 'LND', 'LNDL', 'Admin'].includes(after.role))) out.push(`${before.name} hosts ${h.hosted.length} future meet occurrence(s). Each needs a new host first.`)
    const reports = users.filter((u) => u.reportsTo === before.id && u.active)
    const bad = reports.filter((u) => reportsToError(users.map((x) => (x.id === before.id ? { ...x, ...after } : x)), u, before.id))
    if (bad.length && (rankChanged || typeChanged)) out.push(`${bad.length} direct report(s) would no longer report to a higher sub type (${bad.slice(0, 3).map((u) => u.name).join(', ')}). Choose a new Lead User for each first.`)
    return out
  }

  /** Creates (isNew) or edits a person. `f` = the form values; switches arrive as a complete { key: bool } set. */
  const masters = () => ({ branches: info.branches, ips: info.ips, teamName })
  async function saveUser(f, { isNew = false, applyDefaults = false, requestedBy = {} } = {}) {
    reach()
    if (!me() || me().role !== 'Admin') throw new UserError('Only Admin can change users.')
    const table = info.defaults
    const cur = isNew ? null : db().users.find((u) => u.id === f.id)
    const next = { ...strip(cur || {}), ...strip(f) }
    next.name = String(f.name ?? '').trim(); next.email = String(f.email ?? '').trim(); next.employeeId = String(f.employeeId ?? '').trim()
    next.pan = String((!isNew && cur.pan) || next.pan || '').trim().toUpperCase() // BO-UC 4.1: PAN is not editable
    next.dateOfJoining = next.dateOfJoining || ''
    next.ipAddresses = next.ipCheck ? [...(next.ipAddresses || [])] : []
    if (next.role === 'Admin') next.reportsTo = null
    // switches and screens: what the form shows is the effective set; whatever differs from the default of the (new) sub type is an override
    const wanted = { ...f.switches }
    const roleChanged = cur && cur.role !== next.role
    const screens = f.screens || screenValues(next.role, cur?.overrides, table)
    next.overrides = (roleChanged && applyDefaults) ? {} : { ...overridesFor(next.role, wanted, table), ...screenOverrides(next.role, screens, table) }
    next.switches = effectiveSwitches({ ...next }, table)
    next.screensOff = screensOffOf(next, table)
    if (isNew) {
      next.id = f.id || 'u_' + String(f.mhf_id).toLowerCase(); next.active = true; next.createdAt = d.now(); delete next.deactivatedAt
      next.userId = nextUserId(db().users)
    } else next.userId = cur.userId // read-only, never reused (UM-001)
    // team: own id, or someone above (a new person's "own team" arrives as NEW_ID until the id is known)
    const others = db().users.filter((u) => u.id !== next.id); const after = [...others, next]
    if (next.teamOf === NEW_ID) next.teamOf = next.id
    next.teamOf = next.teamOf || defaultTeamOf(byIdIn(after), next)
    if (!teamOptionIds(after, next).includes(next.teamOf)) {
      if (isNew || f.teamOf !== cur.teamOf || next.reportsTo !== cur.reportsTo) throw new UserError('Choose the team again: own team, or the team of someone above in the reports-to chain.')
      next.teamOf = defaultTeamOf(byIdIn(after), next)
    }
    if (db().users.some((u) => u.id !== next.id && u.pan === next.pan) && next.pan !== cur?.pan) throw new UserError(PAN_TAKEN)
    if (!isNew) {
      if (next.disableLogin && !cur.disableLogin && cur.id === me().id) throw new UserError('You cannot disable your own login.')
      const blockers = await changeBlockers(cur, next)
      if (blockers.length) throw new UserError(blockers.join(' '))
    }
    const rows = isNew ? [
      { type: 'Created', field: 'User', old: '', new: `${next.name} (${next.mhf_id}), ${RANK_LABEL[next.role]}` },
      { type: 'Login', field: 'Credentials', old: '', new: `User ID ${next.userId} and password sent to ${next.email} (simulated)` }, // UM-007: the password itself is never kept
    ] : diffUser(withTeam(cur), next, masters())
    if (!rows.length) return { changed: 0 }
    const typeRank = rows.some((r) => ['Type or Sub Type', 'Team', 'Server Access', 'Screen Access'].includes(r.type))
    const notices = []
    if (!isNew && typeRank) notices.push(noticeAccess(next))
    if (!isNew && cur.reportsTo !== next.reportsTo) notices.push(...reportsNotices(cur, next))
    const changes = [{ user: next, expectVer: isNew ? null : (cur._ver ?? 0) || null }]; const audit = auditRows(next.id, rows, requestedBy)
    if (!isNew && cur.reportsTo !== next.reportsTo) fixTeams(after, downlineIds(after, next.id), changes, audit, requestedBy)
    const res = await put({ changes, audit, notices })
    const user = db().users.find((u) => u.id === res.users[0].id)
    return { changed: rows.length, user, password: isNew ? generatePassword() : null }
  }

  // ------------------------------------------------------------ Branch and IP Address masters (UM-004, UM-005)
  async function saveMaster(kind, list, audit) {
    reach()
    if (!me() || me().role !== 'Admin') throw new UserError('Only Admin can change this list.')
    if (info.bridgeOld) throw new UserError('The bridge is running an older version. Restart it, then try again.')
    await put({ changes: [], [kind]: list, audit: [{ by: me().id, byName: me().name, userId: me().id, ...audit }] })
    info[kind] = list; (db().settings.userDir ||= { noticeSeq: null })[kind] = clone(list)
  }
  const newId = (prefix) => `${prefix}_${d.now().toString(36)}${Math.floor(Math.random() * 1000)}`
  async function saveBranch({ id = null, name }) {
    const v = String(name || '').trim()
    if (v.length < 2 || v.length > 60) throw new UserError('Branch name: 2 to 60 characters.')
    if (info.branches.some((b) => b.id !== id && b.name.toLowerCase() === v.toLowerCase())) throw new UserError(`${v} is already in the list.`)
    const old = info.branches.find((b) => b.id === id)
    const list = old ? info.branches.map((b) => (b.id === id ? { ...b, name: v } : { ...b })) : [...clone(info.branches), { id: newId('br'), name: v, active: true }]
    await saveMaster('branches', list, { type: 'Branch', field: old ? 'Renamed' : 'Added', old: old?.name || '', new: v })
  }
  async function setBranchActive(id, active) {
    const b = info.branches.find((x) => x.id === id); const n = branchUsers(db().users, id).length
    if (!active && n) throw new UserError(`${b.name} is used by ${n} active user(s). Move them to another branch first.`)
    await saveMaster('branches', info.branches.map((x) => (x.id === id ? { ...x, active } : { ...x })), { type: 'Branch', field: b.name, old: active ? 'Inactive' : 'Active', new: active ? 'Active' : 'Inactive' })
  }
  async function saveIp({ id = null, ip, label }) {
    const addr = String(ip || '').trim(); const name = String(label || '').trim()
    const old = info.ips.find((x) => x.id === id)
    if (!old && !IPV4_RE.test(addr)) throw new UserError('Enter an IPv4 address, for example 203.0.113.10.')
    if (!name) throw new UserError('A label is required.')
    if (!old && info.ips.some((x) => x.ip === addr)) throw new UserError(`${addr} is already in the list.`)
    const list = old ? info.ips.map((x) => (x.id === id ? { ...x, label: name } : { ...x })) : [...clone(info.ips), { id: newId('ip'), ip: addr, label: name, active: true }]
    await saveMaster('ips', list, { type: 'IP Address', field: old ? old.ip : 'Added', old: old?.label || '', new: old ? name : `${addr} (${name})` })
  }
  async function setIpActive(id, active) {
    const a = info.ips.find((x) => x.id === id); const n = ipUsers(db().users, id).length
    if (!active && n) throw new UserError(`${a.ip} is used by ${n} active user(s). Remove it from them first.`)
    await saveMaster('ips', info.ips.map((x) => (x.id === id ? { ...x, active } : { ...x })), { type: 'IP Address', field: a.ip, old: active ? 'Inactive' : 'Active', new: active ? 'Active' : 'Inactive' })
  }
  function reportsNotices(cur, next) {
    const users = db().users; const mgr = (id) => users.find((u) => u.id === id); const nm = mgr(next.reportsTo)?.name || '-'
    const out = [{ to: next.id, code: 'USR-MGR', text: `Your reporting manager is now ${nm}.` }]
    for (const id of [cur.reportsTo, next.reportsTo]) if (id) out.push({ to: id, code: 'USR-MGR', text: `${next.name} now reports to ${nm}.` })
    return out
  }
  /** Drag in the Employee Tree: '' if allowed, else the reason. */
  const moveError = (userId, managerId) => { const u = db().users.find((x) => x.id === userId); return u ? reportsToError(db().users, u, managerId) : 'Person not found.' }
  const moveSummary = (userId, managerId) => {
    const u = db().users.find((x) => x.id === userId); const old = db().users.find((x) => x.id === u.reportsTo); const m = db().users.find((x) => x.id === managerId)
    const below = downlineIds(db().users, userId).length
    return `Move ${u.name} (${RANK_LABEL[u.role]})${below ? ` and ${below} ${below === 1 ? 'person' : 'people'} below ${u.role === 'IS' ? 'them' : 'them'}` : ''} from ${old?.name || '-'} to ${m.name} (${RANK_LABEL[m.role]})? Records don't move. Visibility changes at once. Anyone who was in the team of a person no longer above them moves to the default team of the new chain. Approval requests already submitted keep their chain.`
  }
  async function moveUnder(userId, managerId) {
    reach()
    const err = moveError(userId, managerId); if (err) throw new UserError(err)
    const cur = db().users.find((x) => x.id === userId); const next = { ...strip(cur), reportsTo: managerId }
    const rows = diffUser(cur, next)
    const after = db().users.map((u) => (u.id === userId ? next : u))
    const changes = [{ user: next, expectVer: cur._ver || null }]; const audit = auditRows(userId, rows)
    fixTeams(after, [userId, ...downlineIds(after, userId)], changes, audit)
    await put({ changes, audit, notices: reportsNotices(cur, next) })
  }
  async function setAvailability(userId, value) {
    const cur = db().users.find((x) => x.id === userId)
    return saveUser({ ...strip(cur), availability: value, switches: { ...cur.switches } })
  }
  /** Edit defaults (§8.2): `{ role: { key: bool } }`. Users with their own setting for that item are not changed. */
  function defaultsPreview(role, key, value) {
    const users = db().users.filter((u) => u.role === role && u.active)
    const keep = users.filter((u) => typeof u.overrides?.[key] === 'boolean')
    return { affected: users.length - keep.length, own: keep.length }
  }
  async function saveDefault(role, key, value) {
    reach()
    const table = clone(info.defaults || {}); const old = (table[role] ||= {})[key]
    const was = old === undefined ? undefined : old
    table[role][key] = !!value
    const changes = db().users.filter((u) => u.role === role && typeof u.overrides?.[key] !== 'boolean').map((u) => { const nu = { ...strip(u) }; nu.switches = effectiveSwitches({ ...nu }, table); nu.screensOff = screensOffOf(nu, table); return { user: nu, expectVer: u._ver || null } })
    const screen = isScreenKey(key) && ALL_SCREENS.find((x) => x.id === key)
    const label = screen ? `${screen.siteLabel}: ${screen.label}` : SWITCHES.find((x) => x.key === key)?.label || key
    await put({ changes, defaults: table, audit: [{ by: me().id, byName: me().name, userId: me().id, type: 'Default changed', field: `${RANK_LABEL[role]}: ${label}`, old: was === undefined ? 'built-in' : was ? 'On' : 'Off', new: value ? 'On' : 'Off' }] })
    info.defaults = table
  }
  async function resetToDefaults(userId) {
    const cur = db().users.find((x) => x.id === userId)
    const next = { ...strip(cur), overrides: {} }; next.switches = effectiveSwitches(next, info.defaults); next.screensOff = screensOffOf(next, info.defaults)
    const rows = diffUser(cur, next, masters())
    await put({ changes: [{ user: next, expectVer: cur._ver || null }], audit: [...auditRows(userId, rows), { by: me().id, byName: me().name, userId, type: 'Override reset', field: 'Switches', old: '', new: 'Defaults restored' }] })
  }

  // ------------------------------------------------------------ reactivation (§14)
  async function reactivate(userId, { role, reportsTo, dateOfJoining, teamOf, serverAccess, requestedBy = {} } = {}) {
    reach()
    const cur = db().users.find((x) => x.id === userId); if (!cur) throw new UserError('Person not found.')
    // BO-UC 4.1: old data is kept, but Sub Type, Lead and Date of Joining are entered again and Date of Exit is cleared
    if (!role) throw new UserError('Choose the User Type and Sub Type.')
    const doj = joiningError(role, dateOfJoining, today())
    if (doj) throw new UserError(doj)
    // a reactivated person can sign in again: they are sent new login details below
    const next = { ...strip(cur), role, active: true, disableLogin: false, dateOfJoining: dateOfJoining || '', dateOfExit: '', reportsTo: role === 'Admin' ? null : reportsTo, serverAccess: serverAccess ?? cur.serverAccess }
    const after = db().users.map((u) => (u.id === userId ? next : u))
    next.teamOf = teamOf || cur.teamOf
    if (!teamOptionIds(after, next).includes(next.teamOf)) next.teamOf = defaultTeamOf(byIdIn(after), next)
    delete next.deactivatedAt; delete next.deactivationReason
    if (role !== cur.role) next.overrides = {}
    next.switches = effectiveSwitches(next, info.defaults); next.screensOff = screensOffOf(next, info.defaults)
    const err = role === 'Admin' ? '' : reportsToError(db().users, next, next.reportsTo)
    if (err) throw new UserError(err)
    // the Self Book Code: still with the person (it held no BAs) -> used again; handed to someone else -> a new Self code
    let newCode = hasBookCode(role) && !cur.selfBookCode
    if (hasBookCode(role) && cur.selfBookCode) {
      const held = (await holdingsBoth(userId))[`Registered`]?.codes?.some((c) => c.code === cur.selfBookCode) || (db().users.find((x) => x.id === userId)?.dataCodes || []).includes(cur.selfBookCode)
      if (!held) newCode = true
    }
    const rows = [{ type: 'Reactivated', field: 'Status', old: 'Inactive', new: 'Active' }, { type: 'Login', field: 'Credentials', old: '', new: `Login details emailed to ${next.email} (simulated)` }, ...diffUser(withTeam(cur), next, masters())]
    const notices = next.reportsTo ? [{ to: next.reportsTo, code: 'USR-REACT', text: `${cur.name} (${cur.mhf_id}) has been reactivated and reports to you.` }] : []
    await put({ changes: [{ user: next, expectVer: cur._ver || null, }], audit: auditRows(userId, rows, requestedBy), notices, ...(newCode ? { changes: [{ user: next, expectVer: cur._ver || null, newBookCode: true }] } : {}) })
  }

  // ------------------------------------------------------------ deactivation and hand over (§13)
  const isReceiver = (u, id, forStage) => !!u && u.active && u.id !== id && typeOf(u.role) === 'AO' && (forStage === 'any' || serverAllows(u, forStage))
  /** Receivers offered in the wizard: Active Activation + Onboarding users other than the person (Absent ones are marked). */
  const receivers = (fromId, stage = 'any') => db().users.filter((u) => isReceiver(u, fromId, stage)).map((u) => ({ id: u.id, name: u.name, mhf_id: u.mhf_id, absent: u.availability === 'Absent', pl: plOf(u.id) }))
  /** Checks that can be made before anything moves (§13.2 to §13.5): '' or the reason. */
  function wizardError(fromId, totals, plan, extra) {
    const e = planError(totals, plan, fromId); if (e) return e
    const users = db().users
    for (const k of ['prospects', 'leads']) for (const r of plan[k]) if (r.userId && !isReceiver(users.find((u) => u.id === r.userId), fromId, 'Unregistered')) return 'A receiver of Prospects or Leads must be an Active Activation + Onboarding user with access to Prospect B2B.'
    for (const u of Object.values(plan.codes)) if (u && !isReceiver(users.find((x) => x.id === u), fromId, 'Registered')) return 'A receiver of a Book Code must be an Active Activation + Onboarding user with access to Registered B2B.'
    const over = overLimit(plan, plOf, d.limit)
    if (over.length) { const u = users.find((x) => x.id === over[0].userId); return `${u.name} would hold ${over[0].after} Prospects and Leads, above the limit of ${d.limit}. Change the allocation.` }
    for (const t of extra.tracks || []) if (!t.to || !isReceiverLnd(users.find((x) => x.id === t.to), fromId)) return `Choose an Active L&D user to own the track "${t.title}".`
    for (const r of extra.reports || []) { const err = handoverLeadError(users, fromId, r.id, r.to); if (err) return `${users.find((x) => x.id === r.id).name}: ${err}` }
    return ''
  }
  const isReceiverLnd = (u, id) => !!u && u.active && u.id !== id && typeOf(u.role) === 'LND'

  /**
   * Confirm (§13.6). `req` = { userId, mode: 'deactivate' | 'handover', reason, totals, plan, tracks: [{ id, site, title, to }], reports: [{ id, to }], expect }.
   * Everything is checked again at this moment; the result is all or nothing. Returns the summary.
   */
  async function runHandover(req) {
    reach()
    if (!me() || me().role !== 'Admin') throw new UserError('Only Admin can deactivate users.')
    const users = db().users; const from = users.find((u) => u.id === req.userId)
    if (!from) throw new UserError('Person not found.')
    if (req.mode === 'deactivate' && (from.id === me().id)) throw new UserError('You cannot deactivate yourself.')
    if (req.mode === 'deactivate' && from.role === 'Admin' && users.filter((u) => u.role === 'Admin' && u.active).length < 2) throw new UserError("The last Active Admin can't be deactivated.")
    if (!String(req.reason || '').trim()) throw new UserError('A reason is required.')
    const doe = req.mode === 'deactivate' ? exitError(req.dateOfExit, from.dateOfJoining) : ''
    if (doe) throw new UserError(doe)
    // 1. holdings are still the same on both servers (§13.6)
    const h = sumHold(await holdingsBoth(from.id))
    const same = []
    if (h.prospects !== req.totals.prospects) same.push(`Prospects ${h.prospects} (was ${req.totals.prospects})`)
    if (h.leads !== req.totals.leads) same.push(`Leads ${h.leads} (was ${req.totals.leads})`)
    const codeKey = (cs) => cs.map((c) => `${c.code}:${c.bas}`).sort().join()
    if (codeKey(h.codes) !== codeKey(req.totals.codes)) same.push(`BAs ${h.codes.reduce((s, c) => s + c.bas, 0)} (was ${req.totals.codes.reduce((s, c) => s + c.bas, 0)})`)
    if (same.length) throw new UserError(`Holdings changed: ${same.join(', ')}. Please review the allocation.`)
    if (h.pendingReg) throw new UserError(`${h.pendingReg} records are awaiting registration. Wait for Registered B2B to accept them. If one has failed, open the client on Prospect B2B and use Retry or Revert.`)
    const bad = wizardError(from.id, req.totals, req.plan, req)
    if (bad) throw new UserError(bad)
    // 2. split the plan per website
    const id = `HO-${new Date(d.now()).toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`
    const ctxBase = { fromId: from.id, handoverId: id, byId: me().id, reason: req.reason, kind: req.mode === 'deactivate' ? 'Deactivation handover' : 'Hand over only' }
    const parts = {
      Unregistered: { prospects: req.plan.prospects, leads: req.plan.leads, releaseBatch: true, tracks: Object.fromEntries(req.tracks.filter((t) => t.site === 'Unregistered').map((t) => [t.id, t.to])), expect: { prospects: h.prospects, leads: h.leads, poolBatch: h.poolBatch }, summary: { prospects: req.totals.prospects, leads: req.totals.leads } },
      Registered: { codes: req.plan.codes, tracks: Object.fromEntries(req.tracks.filter((t) => t.site === 'Registered').map((t) => [t.id, t.to])), expect: { codes: Object.fromEntries(h.codes.map((c) => [c.code, c.bas])) }, summary: { bas: h.codes.reduce((s, c) => s + c.bas, 0) } },
    }
    const holds = holdingsOf(from.id)
    const nonEmpty = (s) => { const p = parts[s]; const x = holds[s]; return !!(x && (x.prospects || x.leads || x.poolBatch || x.codes?.length || x.tracks?.length)) || Object.keys(p.tracks).length > 0 }
    const remote = other(d.site)
    const mine = nonEmpty(d.site) ? parts[d.site] : null
    // 3. ask the other website to apply its part and wait for its answer
    let handover = null
    if (nonEmpty(remote)) {
      const r = await d.bridge('POST', '/directory/handovers', { id, userId: from.id, mode: req.mode, reason: req.reason, by: me().id, plans: { [remote]: parts[remote] } })
      if (!r.ok) throw new UserError(`${siteName[remote]} can't be reached. Nothing has changed. Please try again later.`)
      const t0 = Date.now()
      while (Date.now() - t0 < WAIT_MS) {
        await sleep(700)
        const s = await d.bridge('GET', `/directory?since=${info.seq}&noticeSince=${info.noticeSeq}`)
        handover = s.data?.handovers?.find((x) => x.id === id)
        if (handover && handover.status !== 'Requested') break
      }
      if (!handover || handover.status !== 'Applied') {
        await d.bridge('POST', `/directory/handovers/${encodeURIComponent(id)}/finish`, { outcome: 'Cancelled', error: handover?.error || 'no answer' })
        throw new UserError(handover?.status === 'Failed' ? `${siteName[remote]} could not apply its part: ${handover.error}. Nothing has changed.` : `${siteName[remote]} did not answer. Nothing has changed. Please try again later.`)
      }
    }
    // 4. this website's part
    let undo = null
    try { if (mine) undo = d.apply(mine, ctxBase) } catch (e) {
      if (handover) await d.bridge('POST', `/directory/handovers/${encodeURIComponent(id)}/finish`, { outcome: 'Cancelled', error: String(e?.message || e) })
      throw new UserError(`${e?.message || e} Nothing has changed.`)
    }
    // 5. people: reports-to, hosts, status; audit and notices
    const imp = impact(req.totals, req.plan)
    const notices = []
    for (const [uid, x] of Object.entries(imp)) notices.push({ to: uid, code: 'N-27', path: x.prospects || x.leads ? '/prospects' : '/investors', text: `You have received ${x.prospects} Prospects, ${x.leads} Leads and ${x.bas} BAs from ${from.name}. Click to view.` })
    const newOwners = {}; for (const t of req.tracks) if (t.to) newOwners[t.to] = (newOwners[t.to] || 0) + 1
    for (const [uid, n] of Object.entries(newOwners)) notices.push({ to: uid, code: 'USR-TRACK', text: `You now run ${n} learning track${n === 1 ? '' : 's'} previously run by ${from.name}.` })
    const changes = []
    const nextFrom = { ...strip(from) }
    if (req.mode === 'deactivate') { Object.assign(nextFrom, { active: false, dateOfExit: req.dateOfExit, deactivatedAt: d.now(), deactivationReason: req.reason, handoverId: id }); if (from.reportsTo) notices.push({ to: from.reportsTo, code: 'USR-DEACT', text: `${from.name} (${from.mhf_id}) has been deactivated by Admin. Their records were handed over.` }) }
    changes.push({ user: nextFrom, expectVer: from._ver || null })
    const audit = [{ by: me().id, byName: me().name, userId: from.id, type: req.mode === 'deactivate' ? 'Deactivated with handover' : 'Hand over only', field: 'Status', old: 'Active', new: req.mode === 'deactivate' ? 'Inactive' : 'Active', reason: req.reason, handoverId: id }]
    if (req.mode === 'deactivate') audit.push({ by: me().id, byName: me().name, userId: from.id, type: 'Profile', field: 'Date of Exit', old: from.dateOfExit || '', new: req.dateOfExit, reason: req.reason, handoverId: id })
    for (const r of req.reports) {
      const u = users.find((x) => x.id === r.id)
      changes.push({ user: { ...strip(u), reportsTo: r.to }, expectVer: u._ver || null })
      audit.push({ by: me().id, byName: me().name, userId: u.id, type: 'Reports-to', field: 'Reports To', old: from.id, new: r.to, reason: req.reason, handoverId: id })
      notices.push({ to: u.id, code: 'USR-MGR', text: `Your reporting manager is now ${users.find((x) => x.id === r.to)?.name}.` })
    }
    for (const [uid, x] of Object.entries(imp)) audit.push({ by: me().id, byName: me().name, userId: from.id, type: 'Handover', field: 'Moved to ' + (users.find((u) => u.id === uid)?.name || uid), old: '', new: `Prospects ${x.prospects}, Leads ${x.leads}, BAs ${x.bas}${x.codes.length ? ' (' + x.codes.join(', ') + ')' : ''}`, reason: req.reason, handoverId: id })
    const pool = toPool(req.plan); if (pool.prospects || pool.leads) audit.push({ by: me().id, byName: me().name, userId: from.id, type: 'Handover', field: 'Returned to the Pool', old: '', new: `Prospects ${pool.prospects}, Leads ${pool.leads}`, reason: req.reason, handoverId: id })
    // people whose Lead changed (and those below them) leave the team of anyone no longer above them
    const after = users.map((u) => changes.find((c) => c.user.id === u.id)?.user || u)
    fixTeams(after, req.reports.flatMap((r) => [r.id, ...downlineIds(after, r.id)]), changes, audit, { reason: req.reason, handoverId: id })
    try { await put({ changes, audit: audit.map((a) => ({ ...a, ...req.requestedBy })), notices }) } catch (e) {
      try { undo?.() } catch { /* reported by the message below */ }
      if (handover) await d.bridge('POST', `/directory/handovers/${encodeURIComponent(id)}/finish`, { outcome: 'Cancelled', error: String(e?.message || e) })
      throw new UserError(`${e.message}`)
    }
    if (handover) await d.bridge('POST', `/directory/handovers/${encodeURIComponent(id)}/finish`, { outcome: 'Completed' })
    return { id, imp, pool }
  }

  const today = () => isoDay(d.now())

  async function loadAudit() {
    const r = await d.bridge('GET', '/directory/audit')
    if (r.ok) info.audit = r.data.items
    return info.audit
  }

  return { info, today, start, tick, saveUser, saveBranch, setBranchActive, saveIp, setIpActive, canSignIn, moveError, moveSummary, moveUnder, setAvailability, defaultsPreview, saveDefault, resetToDefaults, reactivate,
    holdingsOf, holdingsAll, holdingsBoth, sumHold, loadRemote, receivers, wizardError, runHandover, loadAudit, changeBlockers, plOf, UserError }
}
