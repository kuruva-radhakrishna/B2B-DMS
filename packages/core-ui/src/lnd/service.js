// L&D module rules (B2B_08 L&D Module; LND-001..009): learning tracks, enrolments, WhatsApp step delivery
// (simulated), escalation tasks and product update subscriptions. ONE copy for both websites: each website calls
// createLnd(ctx) in services/lnd.js and hands over its own store, access rules and messaging. Nothing here knows the
// website's name; ctx.site ('Registered' | 'Unregistered') is the server a track belongs to.
//
// Data (all in the website's store, added with defaults in stores/db.js):
//   (content)        documents and links are in the Document Repository, tests in Quiz (28 Dec 2026: no L&D Library; ./content.js)
//   lndTracks        learning tracks: working steps + frozen published versions
//   lndEnrolments    one per person per track, with a result row per step
//   lndSubscriptions product update opt-ins and opt-outs, never deleted
// Derived, not stored (GEN-017): progress, counts and pass rates are computed from the step results.
import {
  HOUR, DAY, STEP_KINDS, DEFAULT_ATTEMPTS, LINK_CHECK_DAYS, VALID_WARN_DAYS,
  OPEN_STATUSES, DONE_STEP, REPLY_YES, REPLY_MORE, REPLY_HELP, REPLY_DONE, OWN_TESTS, SCORED, KIND_INFO, stepCfg, quickOf, isScored, LND_SWITCH, isLndRole,
  lndSettingsOf, inSendWindow, nextSendTime, nextWorkingDayDue, progressOf, currentIndex, bestScore, isOutOfDate, stepDone, SUB_SOURCES, END_REASONS,
} from './rules.js'
import { contentItem, contentItems, contentReady } from './content.js'
import { stepMessage, reminderMessage, moreTimeAck, helpAck, helpAgain, scoreAsk, autoScoreNote, resultMessage, nextOnMessage, completedMessage, stoppedMessage, stepStory } from './messages.js'
import { library, quizzes, loadLibrary, loadQuizzes, api as hub } from '../content/hub.js'

export function createLnd(d) {
  const db = d.db
  const now = () => Date.now()
  const fail = (m) => { throw new d.RuleError(m) }
  const meId = () => db().sessionUserId
  const me = () => db().me
  const nameOf = (id) => db().userById(id)?.name || ''
  const st = () => lndSettingsOf(db().settings?.lnd)
  const fmt = (t) => new Date(t).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  const isAdmin = () => me()?.role === 'Admin'
  const isLnd = () => isLndRole(me()?.role)
  const isLead = () => me()?.role === 'LNDL'
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`
  const log = (obj, what) => { (obj.history = obj.history || []).push({ at: now(), by: meId(), what }) }

  // ================================================================ permissions (B2B_08 §15)
  /** Admin, or an L&D user holding the "Manage L&D content & Tracks" switch (USR-004). */
  const canManage = () => isAdmin() || (isLnd() && d.hasSwitch(LND_SWITCH))
  const canPublishTracks = () => isAdmin() || isLead() // publish, new version, archive: Lead and Admin ([TO CONFIRM] Trainer cannot)
  const canPauseTrack = (t) => isAdmin() || isLead() || (isLnd() && t.owner === meId())
  const canSeeProduct = () => isAdmin() || isLead() || (isLnd() && d.hasSwitch(LND_SWITCH))
  const canSeeAllEnrolments = () => isAdmin() || isLead()
  /** Stand-ins for the person, the quiz system and Zoom: Admin and L&D Lead (demo buttons), or no signed-in user (webhook, job, seed). */
  const canSimulate = () => !meId() || isAdmin() || isLead()
  const checkStandIn = () => { if (!canSimulate()) fail('Only Admin or an L&D Lead can simulate this.') }

  // ================================================================ content (B2B_08 §3; 28 Dec 2026: Repository + Quiz)
  const itemById = (id) => contentItem(id)
  const trackById = (id) => db().lndTracks.find((x) => x.id === id) || null
  /** Items a track step may use: Active, tagged for this server, never Internal, not out of date, link opening. */
  function stepChoices(kind) {
    const k = { doc: 'Document', link: 'Link', quiz: 'Test' }[KIND_INFO[kind]?.source] || null
    if (!k) return []
    return contentItems(k).filter((x) => x.status === 'Active' && x.teamAudience !== 'B2C' && x.tags.includes(d.site) && !x.tags.includes('Internal') && !isOutOfDate(x, now()) && x.linkOk !== false)
  }
  /**
   * Daily job on the Repository and Quiz (N-L08): re-check links every 7 days, tell the owner a link stopped opening, and
   * warn the owner 7 days before Valid till and again when it has passed. Each website tells only about the items added
   * on it, so nobody is told twice. What was already told is kept in this website's settings.
   */
  function contentJobs() {
    if (typeof window === 'undefined' || !library.value.loaded || library.value.error) return // the seed replay has no hub
    const t = now(); const set = db().settings; set.lnd = set.lnd || {}
    const told = set.lnd.told || {}
    const tell = (x, key, text, to) => {
      if (told[key]) return
      const who = (x.owner || x.uploadedBy || x.by)?.mhfId
      const user = db().users.find((u) => u.mhf_id === who); if (!user) return
      set.lnd.told = { ...set.lnd.told, [key]: t }; told[key] = t
      d.notify(user.id, 'N-L08', text, to)
    }
    const here = library.value.site
    const check = (x, name, to) => {
      if (x.site !== here || x.archivedAt || !x.validTill) return
      if (x.validTill <= t) tell(x, `${x.id}:expired:${x.validTill}`, `${name} is out of date since ${fmt(x.validTill)}.`, to)
      else if (x.validTill - t <= VALID_WARN_DAYS * DAY) tell(x, `${x.id}:warn:${x.validTill}`, `${name} goes out of date on ${fmt(x.validTill)}.`, to)
    }
    for (const x of library.value.docs) {
      const to = { path: '/documents', query: { doc: x.id } }
      if (x.url && (!x.lastChecked || t - x.lastChecked >= LINK_CHECK_DAYS * DAY)) hub.checkLink(x.id, t).catch(() => {})
      if (x.url && x.notOpeningSince && x.site === here) tell(x, `${x.id}:link:${x.notOpeningSince}`, `${x.name} is not opening since ${fmt(x.notOpeningSince)}.`, to)
      check(x, x.name, to)
    }
    for (const q of quizzes.value.items) check(q, q.title, { path: '/quiz', query: { play: q.id } })
  }

  // ================================================================ Tracks (B2B_08 §4, §5)
  const stepsOf = (track, v) => (track.versions.find((x) => x.v === v) || {}).steps || track.steps
  function newTrackId() {
    const s = db().settings; s.lnd = s.lnd || {}
    s.lnd.trackSeq = (s.lnd.trackSeq || 30) + 1
    return `TR-${String(s.lnd.trackSeq).padStart(6, '0')}`
  }
  const editable = (t) => t.status === 'Draft' || !!t.editing
  function saveTrack(f, id = null) {
    if (!canManage()) fail('Only Admin and L&D users with the "Manage L&D content & Tracks" switch can build tracks.')
    if (!f.title?.trim()) fail('Title is mandatory.')
    if (!f.language) fail('Language is mandatory.')
    if (!id) {
      const t = { id: newTrackId(), title: f.title.trim(), site: d.site, category: f.category || '', products: [...(f.products || [])], language: f.language, description: (f.description || '').trim(), owner: f.owner || meId(), whoMayEnrol: f.whoMayEnrol || 'lnd-owners', completionMarker: (f.completionMarker || '').trim(), completionMessage: (f.completionMessage || '').trim().slice(0, 300), status: 'Draft', version: 0, steps: [], versions: [], editing: false, createdAt: now(), createdBy: meId(), history: [] }
      log(t, 'Created as a Draft'); db().lndTracks.push(t); return t
    }
    const t = trackById(id); if (!t) fail('This track was not found.')
    if (t.status === 'Archived') fail('An archived track cannot be changed. Copy it into a new Draft.')
    const loose = { title: f.title.trim(), description: (f.description || '').trim(), owner: f.owner || t.owner, completionMarker: (f.completionMarker || '').trim(), completionMessage: (f.completionMessage || '').trim().slice(0, 300) }
    Object.assign(t, loose)
    if (editable(t)) Object.assign(t, { category: f.category || '', products: [...(f.products || [])], language: f.language, whoMayEnrol: f.whoMayEnrol || t.whoMayEnrol })
    log(t, 'Changed the details'); return t
  }
  function checkEditable(t) { if (!canManage()) fail('You cannot change tracks.'); if (!editable(t)) fail('Steps of a published version cannot be changed. Choose New version.') }
  /**
   * One step as stored (product owner 29 Dec 2026: everything a step sends is set on the step): its kind and content, the
   * title and description shown to the person, when it goes, its buttons, its reminder (on / after how many days / words
   * / every how many days / how many), "Need more time" days, test and session settings.
   */
  function cleanStep(s, base = {}) {
    const k = KIND_INFO[s.kind]; if (!k) fail('Choose the kind of step.')
    if (!String(s.title || '').trim()) fail('The step needs a title.')
    const num = (v, lo, hi, dflt = null) => (v === '' || v == null ? dflt : Math.min(hi, Math.max(lo, Math.round(Number(v)) || 0)))
    const c = stepCfg(s, st()); const r = s.reminder || {}
    const step = {
      ...base, kind: s.kind, title: String(s.title).trim().slice(0, 120), description: String(s.description || '').trim().slice(0, 300),
      itemId: ['doc', 'link', 'quiz'].includes(k.source) ? s.itemId || null : null,
      url: k.source === 'url' ? String(s.url || '').trim() : '',
      meetId: k.source === 'meet' ? String(s.meetId || '').trim() : '',
      delayDays: num(s.delayDays, 0, 365, 0),
      buttons: { more: !!(s.buttons?.more ?? k.more), help: !!(s.buttons?.help ?? true) },
      reminder: { on: r.on ?? c.remOn, days: num(r.days, 1, 60, c.remDays), text: String(r.text ?? c.remText ?? '').trim().slice(0, 200), repeatDays: num(r.repeatDays, 1, 30, c.repeatDays), max: num(r.max, 1, 5, c.max) },
      moreTimeDays: num(s.moreTimeDays, 1, 30, c.moreDays),
      passScore: isScored(s.kind) ? num(s.passScore, 1, 100) : null,
      attempts: s.kind === 'External Test' ? num(s.attempts, 1, 10, DEFAULT_ATTEMPTS) : null,
      ifNotPassed: isScored(s.kind) ? s.ifNotPassed || 'Retake' : null,
      noShowLimit: s.kind === '1-Many Session' ? num(s.noShowLimit, 1, 5, c.noShowLimit) : null,
      holdDays: k.source === 'rm' ? num(s.holdDays, 1, 30, c.holdDays) : null, // 1-1 Session: the RM's task is due in this many days
    }
    if (k.source === 'rm') { step.buttons = { more: false, help: false }; step.reminder = { ...step.reminder, on: false } }
    delete step.prompt; delete step.promptDays // the reminder holds them now
    if (OWN_TESTS.includes(step.kind) && step.passScore == null && step.itemId) step.passScore = itemById(step.itemId)?.passScore ?? null
    return step
  }
  function addStep(trackId, s) {
    const t = trackById(trackId); checkEditable(t)
    const step = cleanStep(s, { id: db().nextId('STP'), order: t.steps.length + 1 })
    t.steps.push(step); return step
  }
  function updateStep(trackId, stepId, patch) {
    const t = trackById(trackId); checkEditable(t)
    const i = t.steps.findIndex((x) => x.id === stepId); if (i < 0) fail('This step was not found.')
    const s = t.steps[i]
    t.steps[i] = cleanStep({ ...s, ...patch }, { id: s.id, order: s.order })
    return t.steps[i]
  }
  /** Older tracks: a Repository link step was "External Link" with an item; it is "Link" now (29 Dec 2026). */
  function normaliseTracks() {
    for (const t of db().lndTracks) for (const list of [t.steps, ...t.versions.map((v) => v.steps)]) for (const s of list || []) if (s.kind === 'External Link' && s.itemId && !s.url) s.kind = 'Link'
  }
  const validUrl = (u) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(String(u || ''))
  /** Sample messages of a step for the editor (no one enrolled yet): a sample name, sample links. */
  function sampleStory(track, def, i, n, prevDef = null) {
    const link = linkOf(def, 'EN-SAMPLE', i) || (KIND_INFO[def.kind]?.source === 'url' ? 'https://…' : '')
    return stepStory({ track, def, i, n, link, session: def.kind === '1-Many Session' ? meetInfo(def.meetId) : null, doc: docOf(def), st: st(), prevDone: prevDef ? stepCfg(prevDef, st()).done : null })
  }
  function removeStep(trackId, stepId) { const t = trackById(trackId); checkEditable(t); t.steps = t.steps.filter((x) => x.id !== stepId); t.steps.forEach((s, i) => { s.order = i + 1 }) }
  function moveStep(trackId, stepId, dir) {
    const t = trackById(trackId); checkEditable(t)
    const i = t.steps.findIndex((x) => x.id === stepId); const j = i + dir
    if (j < 0 || j >= t.steps.length) return
    ;[t.steps[i], t.steps[j]] = [t.steps[j], t.steps[i]]; t.steps.forEach((s, k) => { s.order = k + 1 })
  }
  /** The checks before publishing (B2B_08 §5.2). `warn` are warnings, not blocks. */
  function publishCheck(t) {
    const block = []; const warn = []
    if (!t.steps.length) block.push('The track needs at least one step.')
    t.steps.forEach((s, i) => {
      const n = `Step ${i + 1} (${s.title})`; const k = KIND_INFO[s.kind]
      if (!k) { block.push(`${n}: choose the kind of step.`); return }
      const c = stepCfg(s, st())
      if (SCORED.includes(s.kind) && !(Number(s.passScore) > 0 && Number(s.passScore) <= 100)) block.push(`${n}: set a pass score between 1 and 100.`)
      if (c.remOn && !c.remText && !k.remind) block.push(`${n}: write the reminder words.`)
      if (k.source === 'meet') {
        const m = meetInfo(s.meetId)
        if (!s.meetId) block.push(`${n}: choose the 1-Many meet.`)
        else if (!m.found) warn.push(`${n}: "${s.meetId}" is not a meet on this server.`)
        else if (!m.next) warn.push(`${n}: "${m.title}" has no session coming up.`)
        return
      }
      if (k.source === 'rm') return // 1-1 Session: the RM holds it; nothing to pick
      if (k.source === 'url') { if (!validUrl(s.url)) block.push(`${n}: type the full web address, starting with https://.`); return }
      if (!contentReady()) { block.push(`${n}: the content is still loading from the Content Hub.`); return }
      const it = itemById(s.itemId)
      if (!it) { block.push(`${n}: choose ${k.source === 'quiz' ? 'a quiz' : k.source === 'link' ? 'a link from the Document Repository' : 'a document from the Document Repository'}.`); return }
      if (it.status !== 'Active') block.push(`${n}: "${it.title}" is archived.`)
      if (it.teamAudience === 'B2C' || !it.tags.includes(d.site) || it.tags.includes('Internal')) block.push(`${n}: "${it.title}" has the wrong audience tag for this server.`)
      if (isOutOfDate(it, now())) block.push(`${n}: "${it.title}" is out of date.`)
      if (it.kind === 'Link' && it.linkOk === false) block.push(`${n}: the link is not opening.`)
    })
    return { block, warn }
  }
  function publishTrack(id, { moveCurrent = false } = {}) {
    if (!canPublishTracks()) fail('Only an L&D Lead or Admin can publish a track.')
    const t = trackById(id); if (!editable(t)) fail('This track has nothing new to publish.')
    const { block } = publishCheck(t); if (block.length) fail(block[0])
    t.version++
    const frozen = t.steps.map((s) => ({ ...s, itemVersion: s.itemId ? itemById(s.itemId)?.version : null }))
    t.versions.push({ v: t.version, at: now(), by: meId(), steps: frozen })
    t.steps = frozen.map((s) => ({ ...s })); t.status = 'Published'; t.editing = false
    log(t, `Published version ${t.version}`)
    let moved = 0
    if (moveCurrent && t.version > 1) for (const en of db().lndEnrolments.filter((x) => x.trackId === t.id && OPEN_STATUSES.includes(x.status) && x.trackVersion < t.version)) { moveToVersion(en, t); moved++ }
    return { track: t, moved }
  }
  /** A moved enrolee continues from the first step of the new version not completed, matched by content item (B2B_08 §5.3). */
  function moveToVersion(en, t) {
    const done = new Set(en.steps.filter((s) => s.status === 'Completed').map((s) => stepsOf(t, en.trackVersion).find((x) => x.id === s.stepId)?.itemId).filter(Boolean))
    const next = stepsOf(t, t.version)
    en.steps = next.map((s) => { const was = en.steps.find((x) => stepsOf(t, en.trackVersion).find((y) => y.id === x.stepId)?.itemId === s.itemId && x.status === 'Completed'); return was && s.itemId && done.has(s.itemId) ? { ...was, stepId: s.id } : blankStep(s) })
    en.trackVersion = t.version
    const i = currentIndex(en); if (i >= 0) en.steps[i].dueAt = now() + (Number(next[i].delayDays) || 0) * DAY
    elog(en, `Moved to version ${t.version}`)
  }
  function newVersion(id) {
    if (!canPublishTracks()) fail('Only an L&D Lead or Admin can start a new version.')
    const t = trackById(id); if (!['Published', 'Paused'].includes(t.status)) fail('Only a published track has versions.')
    t.editing = true; t.steps = (t.versions[t.versions.length - 1]?.steps || t.steps).map((s) => ({ ...s, id: db().nextId('STP') })); log(t, 'Started a new version as a Draft'); return t
  }
  function discardDraft(id) { const t = trackById(id); if (!t.editing) return; t.editing = false; t.steps = (t.versions[t.versions.length - 1]?.steps || []).map((s) => ({ ...s })); log(t, 'Discarded the new version draft') }
  function pauseTrack(id, reason) {
    const t = trackById(id); if (!canPauseTrack(t)) fail('You cannot pause this track.')
    if (t.status !== 'Published') fail('Only a published track can be paused.')
    if (!reason?.trim()) fail('Give a reason.')
    t.status = 'Paused'; t.pausedReason = reason.trim(); log(t, `Paused: ${reason.trim()}`)
    const live = db().lndEnrolments.filter((x) => x.trackId === t.id && OPEN_STATUSES.includes(x.status))
    const byOwner = new Map()
    for (const en of live) for (const uid of [d.clientById(en.clientId)?.assignedTo, en.enrolledBy]) if (uid && uid !== meId()) byOwner.set(uid, (byOwner.get(uid) || 0) + 1)
    for (const [uid, n] of byOwner) d.notify(uid, 'N-L07', `${t.title} has been paused by ${nameOf(meId())}. Messages to ${n} of your people are on hold.`, { path: '/lnd/tracks', query: { track: t.id } })
  }
  /** Resume restarts sending the published version (B2B_08 §5.4). Publish rights and the §5.2 checks apply to it. */
  function resumeTrack(id) {
    const t = trackById(id); if (!t || !canPauseTrack(t)) fail('You cannot resume this track.')
    if (t.status !== 'Paused') fail('Only a paused track can be resumed.')
    const { block } = publishCheck({ ...t, steps: stepsOf(t, t.version) }); if (block.length) fail(block[0]) // the live steps, not a new-version draft
    t.status = 'Published'; t.pausedReason = ''; log(t, 'Resumed')
  }
  function archiveTrack(id) {
    if (!canPublishTracks()) fail('Only an L&D Lead or Admin can archive a track.')
    const t = trackById(id)
    if (db().lndEnrolments.some((x) => x.trackId === t.id && OPEN_STATUSES.includes(x.status))) fail('This track has Active enrolments. End them first (reason "Track retired").')
    t.status = 'Archived'; log(t, 'Archived'); return t
  }
  function copyTrack(id) {
    if (!canManage()) fail('You cannot build tracks.')
    const t = trackById(id)
    const c = saveTrack({ ...t, title: `${t.title} (copy)` })
    for (const s of (t.versions[t.versions.length - 1]?.steps || t.steps)) addStep(c.id, s)
    return c
  }
  /** Warnings shown on a track: a step that uses an archived item, an out-of-date item or a link that stopped opening (§13.5). */
  function trackWarnings(t) {
    const w = []
    for (const [i, s] of stepsOf(t, t.version || 0).entries()) {
      const it = itemById(s.itemId); if (!it) continue
      if (it.status === 'Archived') w.push(`Step ${i + 1} uses an archived item.`)
      if (isOutOfDate(it, now())) w.push(`Step ${i + 1} uses an item that is out of date.`)
      if (it.kind === 'Link' && it.linkOk === false) w.push(`Step ${i + 1}: the link has not been opening since ${fmt(it.notOpeningSince)}.`)
    }
    return w
  }

  // ================================================================ enrolment (B2B_08 §6)
  const primaryOf = (c) => c?.members?.[0] || null
  const tickedNumbers = (c) => (primaryOf(c)?.contacts || []).filter((x) => x.is_whatsapp && !x.pendingAdd && x.mobile).map((x) => x.mobile)
  const enrolmentsOfClient = (id) => db().lndEnrolments.filter((x) => x.clientId === id)
  const blankStep = (s) => ({ stepId: s.id, status: 'Not sent', sentAt: null, openedAt: null, completedAt: null, dueAt: null, promptAt: null, remindAt: null, reminders: 0, attempts: [], noShows: 0, replies: [], remark: '' })
  const stepDef = (en, i) => stepsOf(trackById(en.trackId), en.trackVersion)[i]
  const elog = (en, what) => { (en.events = en.events || []).push({ at: now(), by: meId(), what }) }
  const actLog = (en, text) => { const c = d.clientById(en.clientId); if (c) db().addActivity(c.id, 'learning', text, { actor: meId() || null }); elog(en, text) }

  /** Who may enrol on this track (§6.1, LND-004). */
  function canEnrolOn(t) {
    if (t.status !== 'Published') return false
    if (isAdmin() || isLnd()) return true
    return t.whoMayEnrol === 'lnd-owners'
  }
  /** Why this record cannot be enrolled on this track, or null. */
  function enrolBlock(t, c) {
    if (!c) return 'Record not found.'
    const away = d.eligible(c); if (away) return away
    if (!(isAdmin() || isLnd()) && !d.visibleUserIds().includes(c.assignedTo)) return 'Not your record.'
    const m = primaryOf(c)
    if (m?.waOptOut) return 'Opted out of WhatsApp.'
    if (!tickedNumbers(c).length) return 'No ticked WhatsApp number.'
    if (db().lndEnrolments.some((x) => x.trackId === t.id && x.clientId === c.id && OPEN_STATUSES.includes(x.status))) return 'Already on this track.'
    return null
  }
  /** People the signed-in user could enrol (search by name, mobile or ID), each with the reason they would be skipped, if any. */
  function candidates(t, q = '', limit = 200) {
    const w = String(q).toLowerCase().split(/\s+/).filter(Boolean); const rows = []
    const wide = isAdmin() || isLnd(); const mine = wide ? null : new Set(d.visibleUserIds())
    for (const c of db().clients) {
      if (d.eligible(c)) continue
      if (mine && !mine.has(c.assignedTo)) continue
      const name = d.clientName(c)
      if (w.length) { const hay = `${name} ${primaryOf(c)?.contacts?.[0]?.mobile || ''} ${c.cid || ''} ${c.id}`.toLowerCase(); if (!w.every((x) => hay.includes(x))) continue }
      rows.push({ id: c.id, name, status: c.invStatus || c.stage, owner: nameOf(c.assignedTo), reason: enrolBlock(t, c) })
      if (rows.length >= limit) break
    }
    return rows
  }
  /** Enrol records on a published track. Returns { enrolled: [enrolment], skipped: [{ clientId, reason }] }. */
  function enrol(trackId, clientIds) {
    const t = trackById(trackId); if (!t || !canEnrolOn(t)) fail('You cannot enrol people on this track.')
    if (clientIds.length > st().batchMax) fail(`One action enrols at most ${st().batchMax} people.`)
    const enrolled = []; const skipped = []
    for (const id of clientIds) {
      const c = d.clientById(id); const why = enrolBlock(t, c)
      if (why) { skipped.push({ clientId: id, reason: why }); continue }
      const steps = stepsOf(t, t.version).map(blankStep)
      if (steps[0]) steps[0].dueAt = now() + (Number(stepsOf(t, t.version)[0].delayDays) || 0) * DAY
      const en = { id: db().nextId('EN'), trackId: t.id, trackVersion: t.version, clientId: c.id, memberKey: primaryOf(c).key, number: tickedNumbers(c)[0], status: 'Active', enrolledAt: now(), enrolledBy: meId(), steps, endedReason: '', endedAt: null, completedAt: null, helpTaskId: null, events: [] }
      db().lndEnrolments.push(en); enrolled.push(en)
      actLog(en, `enrolled in ${t.title} (version ${t.version})`)
    }
    const others = new Map()
    for (const en of enrolled) { const o = d.clientById(en.clientId)?.assignedTo; if (o && o !== meId()) others.set(o, (others.get(o) || 0) + 1) }
    for (const [uid, n] of others) d.notify(uid, 'N-L01', `${nameOf(meId())} enrolled ${n} of your people in ${t.title}. Click to view.`, { path: '/lnd/enrolments' })
    for (const en of enrolled) tickEnrolment(en)
    return { enrolled, skipped }
  }
  /** Can the signed-in user pause, resume, end or reply for this enrolment? Owner, seniors, L&D running the track, Admin. */
  function canManageEnrolment(en) {
    if (isAdmin() || isLead()) return true
    const t = trackById(en.trackId)
    if (isLnd()) return t?.owner === meId()
    return d.visibleUserIds().includes(d.clientById(en.clientId)?.assignedTo)
  }
  /** Enrolments the signed-in user sees: all for Admin and Lead; L&D Trainers their tracks; everyone else their own people's. */
  function visibleEnrolments() {
    return db().lndEnrolments.filter((en) => {
      if (canSeeAllEnrolments()) return true
      const t = trackById(en.trackId)
      if (isLnd()) return t?.owner === meId() || en.enrolledBy === meId()
      return d.visibleUserIds().includes(d.clientById(en.clientId)?.assignedTo)
    })
  }

  // ================================================================ delivery (B2B_08 §6.4-§7), simulated WhatsApp
  const personName = (en) => { const c = d.clientById(en.clientId); const m = c?.members?.find((x) => x.key === en.memberKey) || primaryOf(c); return m ? d.fullName(m) : 'Unknown' }
  const firstName = (en) => personName(en).split(' ')[0]
  /** "your RM, John Smith," for the person's messages (the record's owner, who gets the help task) */
  const rmName = (en) => { const n = nameOf(d.clientById(en.clientId)?.assignedTo); return n ? `your RM, ${n},` : 'your RM' }
  /** One open question per person at a time, across tracks (LND-005). */
  const ASKING = ['Awaiting reply', 'Awaiting score']
  const hasOpenPrompt = (en) => db().lndEnrolments.some((x) => x.id !== en.id && x.clientId === en.clientId && x.memberKey === en.memberKey && OPEN_STATUSES.includes(x.status) && x.steps.some((s) => ASKING.includes(s.status)))
  /** A step still waiting for the person (its message is out, it is not finished). */
  const OPEN_STEP = ['Sent', 'Opened', 'Awaiting reply', 'More time asked', 'Awaiting score']
  const cfgOf = (def) => stepCfg(def, st())

  // ---------------------------------------------------------------- 1-Many meets a session step can use
  const meetsHere = () => (d.meets ? d.meets() : db().meetCache || []).filter((m) => m.status !== 'cancelled')
  /** The meets a session step may pick: each series once (its next session), and single meets still to come. */
  function meetChoices() {
    const t = now(); const out = new Map()
    for (const m of meetsHere().sort((a, b) => a.start - b.start)) {
      const key = m.seriesId || m.meetId
      if (out.has(key)) continue
      const next = (m.seriesId ? meetsHere().filter((x) => x.seriesId === m.seriesId) : [m]).filter((x) => x.start > t).sort((a, b) => a.start - b.start)[0]
      if (!next && !m.seriesId) continue
      out.set(key, { id: key, title: m.topic, series: !!m.seriesId, next: next?.start || null, meetType: m.meetType || 'General' })
    }
    return [...out.values()]
  }
  /** A session step's meet: by series id, meet id, or (older steps) its name. */
  function meetInfo(meetId) {
    if (!meetId) return null
    const all = meetsHere(); const t = now()
    const hit = all.filter((m) => m.seriesId === meetId || m.meetId === meetId || m.topic === meetId)
    if (!hit.length) return { title: meetId, next: null, found: false }
    const next = hit.filter((m) => m.start > t).sort((a, b) => a.start - b.start)[0]
    return { title: hit[0].topic, next: next?.start || null, found: true }
  }

  // ---------------------------------------------------------------- the links a step's messages carry
  /** The step's link for this person: the page, the test, or the session's registration page. */
  function linkOf(def, enId, i) {
    const k = KIND_INFO[def.kind]?.source
    if (k === 'url') return def.url || ''
    if (k === 'link') return itemById(def.itemId)?.url || ''
    if (k === 'quiz') return `https://test.mhfs.example/t/${enId}-${i + 1}`
    if (k === 'meet') return `https://meet.mhfs.example/r/${enId}-${i + 1}`
    return ''
  }
  const docOf = (def) => { if (KIND_INFO[def.kind]?.source !== 'doc') return null; const it = itemById(def.itemId); return it ? { docId: it.id, name: it.fileName, mime: it.mime, size: it.size } : null }
  const msgCtx = (en, i) => { const def = stepDef(en, i); return { def, name: firstName(en), link: linkOf(def, en.id, i), session: def.kind === '1-Many Session' ? meetInfo(def.meetId) : null, st: st(), rm: rmName(en) } }

  /** Send one approved template to the person's ticked WhatsApp number. Returns the log entry, or null when no number works. */
  function sendWa(en, { template, body, quick = [], stepIndex = null, doc = null }) {
    const c = d.clientById(en.clientId); if (!c) return null
    const ticked = tickedNumbers(c) // MSG-006: ticked numbers only, the enrolment's number first while it stays ticked
    const numbers = [...ticked.filter((n) => n === en.number), ...ticked.filter((n) => n !== en.number)]
    for (const mobile of numbers) {
      const notOnWa = String(mobile).endsWith('0') // the simulated gateway: numbers ending in 0 are not on WhatsApp (D04 §13.6)
      const msg = { id: db().nextId('WA'), clientId: c.id, stage: c.stage, mobile, at: now(), direction: 'Sent', type: 'Template', template: template.name, body, quickReplies: quick, auto: true, sentBy: 'system', from: d.sender.wa, status: notOnWa ? 'Not on WhatsApp' : 'Sent', lnd: { enrolmentId: en.id, step: stepIndex }, ...(doc ? { doc } : {}) }
      db().wa.push(msg)
      if (notOnWa) { for (const m of c.members) for (const x of m.contacts || []) if (x.mobile === mobile) x.is_whatsapp = false; continue }
      en.number = mobile
      setTimeout(() => { msg.status = 'Delivered' }, 1500)
      return msg
    }
    const t = trackById(en.trackId)
    en.status = 'Paused'; en.pausedReason = 'No WhatsApp number'; actLog(en, 'paused: no WhatsApp number')
    d.notify([c.assignedTo, t?.owner], 'N-L06', `A ${t?.title} message could not be delivered to ${personName(en)} (not on WhatsApp). The enrolment is paused.`, { path: `/record/${c.id}`, query: { tab: 'data' } })
    return null
  }
  const send = (en, i, m) => sendWa(en, { template: m.template, body: m.body, quick: m.quick, stepIndex: i, doc: m.doc || null })

  /** The step's message, as sent and as previewed. */
  function stepMsg(en, i) {
    const t = trackById(en.trackId); const x = msgCtx(en, i)
    return stepMessage({ track: t, i, n: en.steps.length, doc: docOf(x.def), ...x })
  }
  const reminderMsg = (en, i, again = false) => (cfgOf(stepDef(en, i)).remOn || en.steps[i].status === 'More time asked' ? reminderMessage({ ...msgCtx(en, i), again }) : null)
  /** Older enrolments kept their timers in promptDueAt / testPromptAt / resendAt: one timer now, remindAt. */
  function normStep(s, def) {
    if (s.remindAt !== undefined) return s
    const c = cfgOf(def)
    s.remindAt = s.resendAt || s.promptDueAt || s.testPromptAt || (ASKING.includes(s.status) && s.promptAt ? s.promptAt + c.repeatDays * DAY : null) || null
    s.reminders = s.unanswered || s.nudges || 0
    return s
  }
  /**
   * What a step sends, for the enrolment's preview: the messages already sent for it (from the WhatsApp log), and what
   * is still to come with when it goes (when it can be known).
   */
  function previewStep(en, i) {
    const def = stepDef(en, i); const s = normStep(en.steps[i], def); const c = cfgOf(def)
    const sent = db().wa.filter((m) => m.lnd?.enrolmentId === en.id && m.lnd?.step === i && m.direction === 'Sent').sort((a, b) => a.at - b.at)
    const cur = currentIndex(en); const coming = []
    if (s.status === 'Not sent') {
      const at = i === cur ? nextStepAt(en) : null
      const prevDone = i > 0 ? cfgOf(stepDef(en, i - 1)).done : null
      coming.push({ kind: 'step', when: at, note: at ? null : i === cur ? 'when it is due' : `after step ${i} is done${Number(def.delayDays) ? `, then ${def.delayDays} days` : ''}${prevDone === REPLY_YES ? ` (at once when the person taps "${REPLY_YES}")` : ''}`, ...stepMsg(en, i) })
    }
    const waiting = s.status === 'Not sent' || OPEN_STEP.includes(s.status)
    if (waiting && s.status !== 'Awaiting score' && (c.remOn || s.status === 'More time asked') && (s.reminders || 0) < c.max) {
      const rem = reminderMessage({ ...msgCtx(en, i), again: (s.reminders || 0) > 0 })
      const at = i === cur ? promptAt(en) : null
      const cond = OWN_TESTS.includes(def.kind) ? 'only if the test is not taken by then' : def.kind === '1-Many Session' ? 'only if the person has not attended' : 'only if nothing is tapped'
      coming.push({ kind: 'reminder', when: at, note: at ? cond : `${s.status === 'More time asked' ? c.moreDays : c.remDays} days after the step, ${cond}`, ...rem })
    }
    return { sent, coming }
  }
  function sendStep(en, i) {
    const def = stepDef(en, i); const s = en.steps[i]; const c = cfgOf(def)
    const m = stepMsg(en, i)
    const msg = send(en, i, m)
    if (!msg) return false
    if (m.doc && typeof window !== 'undefined') hub.docSent(m.doc.docId, en.clientId)
    s.sentAt = now(); s.status = 'Sent'; s.reminders = 0
    s.remindAt = c.remOn ? now() + c.remDays * DAY : null
    actLog(en, `step ${i + 1} sent: ${def.title}`)
    if (KIND_INFO[def.kind]?.source === 'rm') sessionTask(en, i)
    return true
  }
  /** 1-1 Session (29 Dec 2026): the record's owner gets a task to hold the session; completing it completes the step. */
  function sessionTask(en, i) {
    const c = d.clientById(en.clientId); const t = trackById(en.trackId); const def = stepDef(en, i); const s = en.steps[i]
    if (!c?.assignedTo) { endMoved(en, d.leftReason(c) || 'has no owner (Inactive BA Queue)'); return null }
    const due = now() + cfgOf(def).holdDays * DAY
    const task = {
      id: db().nextId('TK'), title: `1-1 session: meet ${personName(en)} about ${def.title}`, status: 'To-Do', priority: 'Medium',
      description: `Learning track ${t.title}, step ${i + 1}: hold a one-on-one session with ${personName(en)}${def.description ? ` - ${def.description}` : ''}.\nThey were told you will call to fix a time. Mark this task Completed once the session is held: the track then moves on.\nOpen the record: #/record/${c.id}?tab=learning`,
      remark: '', due, assignedTo: c.assignedTo, createdBy: null, system: true, systemLabel: 'System (on behalf of the track owner)', trackOwner: t.owner,
      lnd: { enrolmentId: en.id, reason: 'session11', step: i }, createdAt: now(), updatedAt: now(),
    }
    db().tasks.push(task); s.taskId = task.id
    actLog(en, `1-1 session task created for ${nameOf(c.assignedTo)}`)
    d.notify(c.assignedTo, 'N-L02', `1-1 session: meet ${personName(en)} about ${def.title} (${t.title}). Due ${fmt(due)}.`, { path: '/tasks', query: { open: task.id } })
    return task
  }
  /** A reminder. Our own tests and sessions wait for the test system or Zoom; the others wait for a button. */
  function sendReminder(en, i) {
    const def = stepDef(en, i); const s = en.steps[i]; const c = cfgOf(def)
    const m = reminderMessage({ ...msgCtx(en, i), again: (s.reminders || 0) > 0 })
    if (!send(en, i, m)) return false
    s.reminders = (s.reminders || 0) + 1; s.promptAt = now(); s.remindAt = now() + c.repeatDays * DAY
    if (!OWN_TESTS.includes(def.kind) && def.kind !== '1-Many Session') s.status = 'Awaiting reply'
    else if (s.status === 'More time asked') s.status = 'Sent'
    actLog(en, `reminder ${s.reminders} sent for step ${i + 1}`)
    return true
  }
  function stepMessageBlocked(en) { return !inSendWindow(now(), st()) || hasOpenPrompt(en) }
  const escalateReason = (def) => (OWN_TESTS.includes(def.kind) ? 'untaken' : def.kind === '1-Many Session' ? 'noattend' : 'unanswered')

  /** Move one enrolment forward if something is due (the job calls this for every open enrolment). */
  function tickEnrolment(en) {
    if (!['Active', 'Waiting for help'].includes(en.status)) return
    const t = trackById(en.trackId); if (!t || ['Paused', 'Archived'].includes(t.status)) return
    const tm = now(); const i = currentIndex(en)
    if (i < 0) { completeEnrolment(en); return }
    if (en.status === 'Waiting for help') return // the owner's task decides (§8.3)
    const def = stepDef(en, i); const s = normStep(en.steps[i], def); const c = cfgOf(def)
    // a step goes only with its content: wait for the Content Hub, and never send one whose item is gone
    if (s.status === 'Not sent') { if (s.dueAt <= tm && !stepMessageBlocked(en) && contentOk(def)) sendStep(en, i); return }
    if (!s.remindAt || s.remindAt > tm || stepMessageBlocked(en)) return
    if (s.status === 'Awaiting score') { // the score question unanswered: asked once more, then the RM is asked to call
      if ((s.reminders || 0) >= 1) { s.remindAt = null; escalate(en, 'noscore'); return }
      if (send(en, i, scoreAsk({ def, name: firstName(en), mode: 'again' }))) { s.reminders = 1; s.promptAt = tm; s.remindAt = tm + c.repeatDays * DAY }
      return
    }
    if (!c.remOn && s.status !== 'More time asked') { s.remindAt = null; return }
    if ((s.reminders || 0) >= c.max) { s.remindAt = null; escalate(en, escalateReason(def)); return }
    sendReminder(en, i)
  }
  /** The step's content is there to send (a session needs only its meet). */
  const contentOk = (def) => { const k = KIND_INFO[def.kind]?.source; return k === 'rm' ? true : k === 'meet' ? !!def.meetId : k === 'url' ? !!def.url : !!itemById(def.itemId) }
  /** When the open step's reminder goes (null when none is waiting): its time moved into the send window. */
  function promptAt(en) {
    const i = currentIndex(en); const s = en.steps[i]
    if (!s || !OPEN_STEP.includes(s.status)) return null
    normStep(s, stepDef(en, i))
    return s.remindAt ? nextSendTime(Math.max(s.remindAt, now()), st()) : null
  }
  /** The background job and the Enrolments page call this: reconcile who left the server, then move what is due. */
  function runJobs() {
    reconcile()
    for (const en of db().lndEnrolments) if (OPEN_STATUSES.includes(en.status)) tickEnrolment(en)
    taskWatch(); contentJobs()
    if (typeof window !== 'undefined' && !contentReady()) loadContent()
  }
  let loading = false
  function loadContent() {
    if (loading) return
    loading = true
    Promise.all([loadLibrary(), loadQuizzes()]).finally(() => { loading = false })
  }
  /** Enrolments whose person left this track's server end as Moved (record returned to the Pool, registered as BA, moved to the Inactive BA Queue, Junk). */
  function reconcile() {
    normaliseTracks()
    for (const en of db().lndEnrolments) {
      if (!OPEN_STATUSES.includes(en.status)) continue
      const c = d.clientById(en.clientId); const why = d.leftReason(c)
      if (why) endMoved(en, why)
    }
  }
  function endMoved(en, why) {
    if (!OPEN_STATUSES.includes(en.status)) return
    const t = trackById(en.trackId)
    en.status = 'Moved'; en.endedAt = now(); en.endedReason = `Record ${why}`
    closeTask(en, 'The enrolment ended.')
    elog(en, `Moved: record ${why}`)
    const c = d.clientById(en.clientId); if (c) db().addActivity(c.id, 'learning', `learning track ${t?.title || ''} ended: record ${why}`, { actor: null })
    d.notify([en.enrolledBy, t?.owner].filter((x, i, a) => x && a.indexOf(x) === i), 'N-L09', `${personName(en)} left ${t?.title} because the record ${why}.`, { path: '/lnd/enrolments', query: { enrolment: en.id } })
  }

  // ---------------------------------------------------------------- the person's replies (simulated; production: the WhatsApp webhook)
  function logInbound(en, text) {
    const c = d.clientById(en.clientId)
    db().wa.push({ id: db().nextId('WA'), clientId: c.id, stage: c.stage, mobile: en.number, at: now(), direction: 'Received', type: 'Free Text', template: null, status: 'Received', body: text, sentBy: c.assignedTo, lnd: { enrolmentId: en.id } })
    c.replyWindowUntilWa = now() + 24 * HOUR // any WhatsApp message from the person opens the 24-hour custom reply window (MSG-004); email has its own
  }
  const BUTTONS = [REPLY_YES, REPLY_DONE, REPLY_MORE, REPLY_HELP]
  /**
   * The person taps a button, writes other text, or STOPs. `text` is the button or the words. Every button gets an answer
   * at once (product owner 28-29 Dec 2026). Demo: the Enrolments page and the Learning tab call this to simulate the reply.
   */
  function receiveReply(enId, text) {
    checkStandIn()
    const en = db().lndEnrolments.find((x) => x.id === enId); if (!en) fail('Enrolment not found.')
    if (!OPEN_STATUSES.includes(en.status)) fail('This enrolment is not open.')
    logInbound(en, text)
    if (/^\s*stop\s*$/i.test(text)) { optOut(en.clientId, en.memberKey, 'Reply'); return 'optout' }
    const i = currentIndex(en); const s = i >= 0 ? en.steps[i] : null
    const def = s ? stepDef(en, i) : null; const c = def ? cfgOf(def) : null
    if (s) normStep(s, def)
    const open = !!s && OPEN_STEP.includes(s.status)
    // External Test: a number is the score (product owner 29 Dec 2026)
    const num = String(text).match(/^\s*(\d{1,3})\s*(%|\/\s*100|percent)?\s*[.!]*\s*$/i)
    if (open && def.kind === 'External Test' && num) {
      if (Number(num[1]) > 100) { send(en, i, scoreAsk({ def, name: firstName(en), mode: 'range' })); return 'other' }
      s.replies.push({ at: now(), text }); recordScore(en.id, Number(num[1]), { self: true }); return 'score'
    }
    if (s?.status === 'Awaiting score' && ![REPLY_MORE, REPLY_HELP].includes(text)) { send(en, i, scoreAsk({ def, name: firstName(en), mode: 'number' })); return 'other' }
    // typed "Done", "Yes", "Next" mean the step's finishing button
    if (/^\s*(done|yes|next|yes,? send next|finished|completed?|taken)\s*[.!]*\s*$/i.test(text)) text = c?.done || REPLY_YES
    if (!BUTTONS.includes(text)) { elog(en, `Message from the person: "${text}"`); return 'other' } // other words stay for the RM (24-hour reply window)
    if (!open) {
      // a button on an older message while the next step is not out yet: when it comes; or that the RM is on it
      elog(en, `Button "${text}" with no step waiting`)
      const at = nextStepAt(en)
      if (en.status === 'Waiting for help') send(en, i, helpAgain({ name: firstName(en), rm: rmName(en) }))
      else if (at && s) send(en, i, nextOnMessage({ name: firstName(en), title: def.title, day: dayText(at) }))
      return 'other'
    }
    s.replies.push({ at: now(), text })
    if ((text === REPLY_YES || text === REPLY_DONE) && !c.done) {
      // our own test or a session: nothing to tap; say so (the score / attendance comes by itself)
      if (OWN_TESTS.includes(def.kind)) send(en, i, autoScoreNote({ def, name: firstName(en), link: linkOf(def, en.id, i) }))
      return 'other'
    }
    if (text === REPLY_YES || text === REPLY_DONE) {
      if (def.kind === 'External Test') { // we cannot see that website: ask for the score
        s.status = 'Awaiting score'; s.promptAt = now(); s.reminders = 0; s.remindAt = now() + c.repeatDays * DAY
        actLog(en, `says step ${i + 1} is taken; score asked`)
        send(en, i, scoreAsk({ def, name: firstName(en) }))
        return 'yes'
      }
      completeStep(en, i, '', { tell: true }); return 'yes'
    }
    if (text === REPLY_MORE) {
      s.status = 'More time asked'; s.reminders = 0; s.remindAt = now() + c.moreDays * DAY; actLog(en, `asked for more time on step ${i + 1}`)
      send(en, i, moreTimeAck({ def, name: firstName(en), link: linkOf(def, en.id, i) }))
      return 'more'
    }
    // Need help: the RM gets a task, the person is told who will call
    s.remindAt = null; if (s.status === 'Awaiting reply') s.status = 'Sent'
    actLog(en, `needs help with step ${i + 1}`)
    const task = escalate(en, 'help')
    if (task) send(en, i, helpAck({ def, name: firstName(en), rm: rmName(en) }))
    return 'help'
  }
  function completeStep(en, i, how = '', { tell = false } = {}) {
    const s = en.steps[i]; const def = stepDef(en, i)
    s.status = 'Completed'; s.completedAt = now(); s.remindAt = null
    actLog(en, `completed step ${i + 1}: ${def.title}${how ? ` (${how})` : ''}`)
    const next = en.steps[i + 1]
    if (!next) { completeEnrolment(en); return }
    // product owner 29 Dec 2026: "Yes, send next" is the person asking for it, so the next step skips its delay days and
    // goes at once, even outside quiet hours (it answers what they just did, like a test result). Other ways of finishing
    // a step (test passed, session attended, skipped) keep the track's delay.
    next.dueAt = tell ? now() : now() + (Number(stepDef(en, i + 1).delayDays) || 0) * DAY
    const nd = stepDef(en, i + 1)
    const live = !['Paused', 'Archived'].includes(trackById(en.trackId)?.status)
    if (tell && live && en.status === 'Active' && !hasOpenPrompt(en) && contentOk(nd)) sendStep(en, i + 1)
    else tickEnrolment(en)
    // if the step still could not go, the person is told when it comes, so the silence is not mistaken for a fault
    if (tell && next.status === 'Not sent') {
      const at = nextStepAt(en)
      if (at) send(en, i + 1, nextOnMessage({ name: firstName(en), title: nd.title, day: dayText(at) }))
    }
  }
  /** When the current step, not sent yet, will go: its due time moved into the send window (null when nothing is waiting). */
  function nextStepAt(en) {
    const i = currentIndex(en); const s = en.steps[i]
    if (!s || s.status !== 'Not sent' || !s.dueAt) return null
    return nextSendTime(Math.max(s.dueAt, now()), st())
  }
  /** The day only, never the time (product owner 29 Dec 2026): "later today", "tomorrow", "on Saturday", "on 5 Jan". */
  function dayText(t) {
    const day = (x) => { const d0 = new Date(x); d0.setHours(0, 0, 0, 0); return d0.getTime() }
    const diff = Math.round((day(t) - day(now())) / DAY)
    if (diff <= 0) return 'later today'
    if (diff === 1) return 'tomorrow'
    if (diff < 7) return `on ${new Date(t).toLocaleDateString('en-GB', { weekday: 'long' })}`
    return `on ${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
  }
  function completeEnrolment(en) {
    if (en.status === 'Completed') return
    const t = trackById(en.trackId)
    en.status = 'Completed'; en.completedAt = now(); closeTask(en, 'The enrolment is complete.')
    send(en, null, completedMessage({ track: t, name: firstName(en) }))
    actLog(en, `completed ${t.title}`)
    d.notify([d.clientById(en.clientId)?.assignedTo, en.enrolledBy].filter((x, i, a) => x && a.indexOf(x) === i), 'N-L04', `${personName(en)} has completed ${t.title}.`, { path: `/record/${en.clientId}`, query: { tab: 'learning' } })
  }
  /** A test score: from our test system (the demo button stands in for it), or for an External Test the number the person sent. */
  function recordScore(enId, score, { self = false } = {}) {
    checkStandIn()
    const en = db().lndEnrolments.find((x) => x.id === enId)
    const i = currentIndex(en); const def = i >= 0 ? stepDef(en, i) : null
    if (!def || !SCORED.includes(def.kind)) fail('The person is not on a test step.')
    if (def.kind === 'External Test' && !self) fail('An external test score comes from the person, as a WhatsApp reply.')
    const s = normStep(en.steps[i], def); const c = cfgOf(def)
    if (!OPEN_STEP.includes(s.status)) fail('This step is not waiting for a test result.')
    const allowed = def.kind === 'External Test' ? Number(def.attempts) || DEFAULT_ATTEMPTS : itemById(def.itemId)?.attempts || DEFAULT_ATTEMPTS
    if (s.attempts.length >= allowed) fail('No attempts left.')
    const sc = Math.max(0, Math.min(100, Math.round(Number(score))))
    s.attempts.push({ at: now(), score: sc, passed: sc >= (def.passScore ?? 0), ...(self ? { source: 'Told by the person' } : {}) })
    const best = bestScore(s); const pass = best >= (def.passScore ?? 0)
    const left = allowed - s.attempts.length
    actLog(en, `test score ${sc}%${self ? ' (told by the person)' : ''} on step ${i + 1} (pass ${def.passScore}%): ${pass ? 'passed' : 'not passed'}`)
    send(en, i, resultMessage({ def, name: firstName(en), score: sc, best, pass, left, link: linkOf(def, en.id, i) })) // results go at once, outside quiet hours too
    if (pass) { completeStep(en, i, `${best}%`); return { passed: true, left } }
    if (left <= 0) {
      const t = trackById(en.trackId)
      d.notify([d.clientById(en.clientId)?.assignedTo, t.owner], 'N-L03', `${personName(en)} did not pass ${def.title} in ${t.title} (${sc}%, pass ${def.passScore}%).`, { path: `/record/${en.clientId}`, query: { tab: 'learning' } })
      if (def.ifNotPassed === 'Continue') { s.status = 'Not passed'; s.completedAt = now(); s.remindAt = null; const next = en.steps[i + 1]; if (next) { next.dueAt = now() + (Number(stepDef(en, i + 1).delayDays) || 0) * DAY; tickEnrolment(en) } else completeEnrolment(en) }
      else { s.status = 'Sent'; s.remindAt = null; escalate(en, 'failed') }
    } else { s.status = 'Sent'; s.reminders = 0; s.remindAt = c.remOn ? now() + c.remDays * DAY : null }
    return { passed: false, left }
  }
  /** Zoom attendance for a 1-Many session step (B2B_07 §14.2); the demo button stands in for Zoom's report. */
  function recordAttendance(enId, attended) {
    checkStandIn()
    const en = db().lndEnrolments.find((x) => x.id === enId); const i = currentIndex(en); const def = i >= 0 ? stepDef(en, i) : null
    if (def?.kind !== '1-Many Session') fail('The person is not on a session step.')
    if (attended) { completeStep(en, i, 'attended'); return }
    const s = en.steps[i]; s.noShows++; actLog(en, `no-show on the session for step ${i + 1}`)
    if (s.noShows >= cfgOf(def).noShowLimit) escalate(en, 'noshow')
  }
  function skipStep(enId, reason) {
    const en = db().lndEnrolments.find((x) => x.id === enId); if (!canManageEnrolment(en) || !(isLnd() || isAdmin())) fail('Only L&D running the track or Admin can skip a step.')
    if (!reason?.trim()) fail('Give a reason.')
    const i = currentIndex(en); if (i < 0) return
    const s = en.steps[i]; s.status = 'Skipped'; s.remark = reason.trim(); s.completedAt = now(); actLog(en, `step ${i + 1} skipped: ${reason.trim()}`)
    closeSessionTask(en, 'The step was skipped.')
    const next = en.steps[i + 1]; if (next) { next.dueAt = now() + (Number(stepDef(en, i + 1).delayDays) || 0) * DAY; tickEnrolment(en) } else completeEnrolment(en)
  }

  // ---------------------------------------------------------------- enrolment actions
  function pauseEnrolment(enId, reason = 'Paused') {
    const en = db().lndEnrolments.find((x) => x.id === enId); if (!canManageEnrolment(en)) fail('You cannot pause this enrolment.')
    if (!['Active', 'Waiting for help'].includes(en.status)) fail('Only an open enrolment can be paused.')
    en.status = 'Paused'; en.pausedReason = reason; actLog(en, `paused: ${reason}`)
  }
  function resumeEnrolment(enId) {
    const en = db().lndEnrolments.find((x) => x.id === enId); if (!canManageEnrolment(en)) fail('You cannot resume this enrolment.')
    if (en.status !== 'Paused') fail('Only a paused enrolment can be resumed.')
    const t = trackById(en.trackId); const i = currentIndex(en)
    if (i >= 0 && OPEN_STEP.includes(en.steps[i].status)) { const s = normStep(en.steps[i], stepDef(en, i)); if (!s.remindAt && cfgOf(stepDef(en, i)).remOn) s.remindAt = now() } // the reminder goes at the next allowed time
    en.status = en.helpTaskId && db().tasks.find((x) => x.id === en.helpTaskId && ['To-Do', 'In Progress'].includes(x.status)) ? 'Waiting for help' : 'Active'; en.pausedReason = ''; actLog(en, 'resumed')
    // a 1-1 Session whose task was refused or is gone: the owner gets a fresh task
    if (i >= 0 && KIND_INFO[stepDef(en, i)?.kind]?.source === 'rm' && OPEN_STEP.includes(en.steps[i].status) && !db().tasks.some((x) => x.id === en.steps[i].taskId && ['To-Do', 'In Progress'].includes(x.status))) sessionTask(en, i)
    if (t) tickEnrolment(en)
  }
  function endEnrolment(enId, reason, remark = '') {
    const en = db().lndEnrolments.find((x) => x.id === enId); if (!canManageEnrolment(en)) fail('You cannot end this enrolment.')
    if (!OPEN_STATUSES.includes(en.status)) fail('This enrolment is already finished.')
    if (!END_REASONS.includes(reason)) fail('Choose a reason.')
    if (reason === 'Other' && !remark.trim()) fail('Add a remark.')
    en.status = 'Ended'; en.endedAt = now(); en.endedReason = reason === 'Other' ? `Other: ${remark.trim()}` : reason
    closeTask(en, 'The enrolment was ended.'); actLog(en, `ended: ${en.endedReason}`)
    if (!['Person asked to stop', 'Duplicate'].includes(reason)) send(en, null, stoppedMessage({ track: trackById(en.trackId), name: firstName(en) }))
  }
  /** Opt-out of WhatsApp: ends every open enrolment of the person as Opted out and stops product updates (§7.5). */
  function optOut(clientId, memberKey, source = 'User') {
    const c = d.clientById(clientId); const m = c?.members?.find((x) => x.key === memberKey) || primaryOf(c); if (!m) return
    // B2B_08 §7.5: the owner (or a senior) may record it on the Learning tab; a reply from the person is a stand-in
    if (!canSimulate() && !(source === 'User' && !isLnd() && d.visibleUserIds().includes(c.assignedTo))) fail('Only the owner, seniors, Admin or an L&D Lead can record an opt-out.')
    if (!m.waOptOut) m.waOptOut = { at: now(), source, by: source === 'User' ? meId() : null }
    for (const en of db().lndEnrolments.filter((x) => x.clientId === clientId && x.memberKey === (m.key) && OPEN_STATUSES.includes(x.status))) {
      const t = trackById(en.trackId)
      en.status = 'Opted out'; en.endedAt = now(); en.endedReason = `Opted out of WhatsApp (${source})`; closeTask(en, 'The person opted out.')
      actLog(en, `opted out of WhatsApp (${source})`)
      d.notify([c.assignedTo, t?.owner].filter((x, i, a) => x && a.indexOf(x) === i), 'N-L05', `${d.fullName(m)} opted out of WhatsApp messages. ${t?.title} has been stopped.`, { path: `/record/${c.id}`, query: { tab: 'learning' } })
    }
    db().addActivity(c.id, 'learning', `${d.fullName(m)} opted out of WhatsApp messages from L&D (${source})`, { actor: source === 'User' ? meId() : null })
  }
  /** Only an explicit opt-in recorded by the owner after a call (with the call ID) removes an opt-out (§7.5). */
  function recordWaOptIn(clientId, callId) {
    const c = d.clientById(clientId); const m = primaryOf(c)
    if (!m?.waOptOut) return
    // B2B_08 §7.5 and §15: the owner, seniors or Admin, after a call. L&D never.
    if (!isAdmin() && (isLnd() || !d.visibleUserIds().includes(c.assignedTo))) fail('Only the owner, seniors and Admin can record a new opt-in.')
    if (!callId) fail('Choose the connected call in which the person agreed.')
    const call = db().calls.find((x) => x.id === callId && x.clientId === clientId && x.status === 'Connected'); if (!call) fail('Choose a connected call with this person.')
    m.waOptOut = null; db().addActivity(c.id, 'learning', `recorded a new WhatsApp opt-in from call ${callId}`)
  }

  // ================================================================ escalation (B2B_08 §8, LND-006, OQ-33)
  const openTaskOf = (en) => (en.helpTaskId ? db().tasks.find((x) => x.id === en.helpTaskId && ['To-Do', 'In Progress'].includes(x.status)) : null)
  /** An open 1-1 Session task of this enrolment closes with it (ended, moved, opted out). */
  function closeSessionTask(en, note) { for (const s of en.steps) { const tk = s.taskId && db().tasks.find((x) => x.id === s.taskId && ['To-Do', 'In Progress'].includes(x.status)); if (tk) { tk.status = 'Rejected'; tk.remark = `${tk.remark ? `${tk.remark} ` : ''}Closed by the system: ${note}`; tk.updatedAt = now() } } }
  function closeTask(en, note) { closeSessionTask(en, note); const tk = openTaskOf(en); if (tk) { tk.status = 'Rejected'; tk.remark = `${tk.remark ? `${tk.remark} ` : ''}Closed by the system: ${note}`; tk.updatedAt = now() } }
  /** Create the system task for the record's owner. A BA in the Inactive BA Queue has no owner: the enrolment ends as Moved. */
  function escalate(en, reason) {
    const c = d.clientById(en.clientId); const t = trackById(en.trackId); const i = currentIndex(en)
    const why = d.leftReason(c)
    if (why || !c?.assignedTo) { endMoved(en, why || 'has no owner (Inactive BA Queue)'); return null }
    if (openTaskOf(en)) return openTaskOf(en)
    const help = reason === 'help'
    const def = stepDef(en, i); const cfg = def ? cfgOf(def) : null; const n = en.steps[i]?.reminders || 0
    const text = {
      help: 'The person replied "Need help".',
      unanswered: `No reply after ${plural(n, 'reminder', 'reminders')}.`,
      untaken: `The test is still not taken after ${plural(n, 'reminder', 'reminders')}.`,
      noattend: `The person has not attended the session after ${plural(n, 'reminder', 'reminders')}.`,
      noshow: `${plural(cfg?.noShowLimit || 2, 'No-show', 'No-shows')} on the session step.`,
      noscore: 'The person said the external test is taken but has not sent the score.',
      failed: 'The person did not pass the test and has no attempts left.',
    }[reason]
    const task = {
      id: db().nextId('TK'), title: `Learning help: call ${personName(en)} about ${t.title}, step ${i + 1}`, status: 'To-Do', priority: help ? 'High' : 'Medium',
      description: `${text}\nStep ${i + 1}: ${stepDef(en, i)?.title}. Open the record: #/record/${c.id}?tab=learning`, remark: '', due: nextWorkingDayDue(now(), st()),
      assignedTo: c.assignedTo, createdBy: null, system: true, systemLabel: 'System (on behalf of the track owner)', trackOwner: t.owner, lnd: { enrolmentId: en.id, reason },
      createdAt: now(), updatedAt: now(),
    } // exempt from TASK-001 and TASK-002: not linked to a record in the task list, and assigned across teams
    db().tasks.push(task); en.helpTaskId = task.id; en.status = 'Waiting for help'
    actLog(en, `escalation task created for ${nameOf(c.assignedTo)} (${{ help: 'Need help', noshow: 'No-shows', untaken: 'test not taken', noattend: 'session not attended', noscore: 'score not sent', failed: 'test not passed' }[reason] || 'no reply'})`)
    d.notify(c.assignedTo, 'N-L02', `Learning help: call ${personName(en)} about ${t.title}, step ${i + 1}. Due ${fmt(task.due)}.`, { path: '/tasks', query: { open: task.id } })
    return task
  }
  /** The owner closed the task (services/work.js calls this when a Learning help task changes status). */
  function onTaskChange(task) {
    const en = db().lndEnrolments.find((x) => x.id === task.lnd?.enrolmentId); if (!en || !OPEN_STATUSES.includes(en.status)) return
    const t = trackById(en.trackId); const owner = nameOf(task.assignedTo)
    if (task.lnd.reason === 'session11') { // 1-1 Session: held = step done; refused = the enrolment pauses
      const i = currentIndex(en); if (i < 0 || en.steps[i]?.taskId !== task.id) return
      if (task.status === 'Completed') completeStep(en, i, `1-1 session held by ${owner}`)
      else if (task.status === 'Rejected') { en.status = 'Paused'; en.pausedReason = '1-1 session task rejected'; actLog(en, '1-1 session task rejected: enrolment paused') }
      else return
      d.notify(t.owner, 'N-L10', `${owner} marked the 1-1 session task for ${personName(en)} as ${task.status}.${task.remark ? ` Remark: "${task.remark}"` : ''}`, { path: '/lnd/enrolments', query: { enrolment: en.id } })
      return
    }
    if (task.status === 'Completed') {
      en.status = 'Active'; const i = currentIndex(en); if (i >= 0) { const s = en.steps[i]; normStep(s, stepDef(en, i)); s.reminders = 0; if (s.status === 'Awaiting reply') s.status = 'Sent'; if (OPEN_STEP.includes(s.status) && (s.status === 'Awaiting score' || cfgOf(stepDef(en, i)).remOn)) s.remindAt = now() } // the open step's reminder goes again at the next allowed time
      actLog(en, 'escalation task completed: enrolment resumed')
    } else if (task.status === 'Rejected') { en.status = 'Paused'; en.pausedReason = 'Help task rejected'; actLog(en, 'escalation task rejected: enrolment paused') }
    else return
    d.notify(t.owner, 'N-L10', `${owner} marked the learning help task for ${personName(en)} as ${task.status}. Remark: "${task.remark}"`, { path: '/lnd/enrolments', query: { enrolment: en.id } })
  }
  /** An expired task keeps the enrolment Waiting for help and tells the owner's TL (once). */
  function taskWatch() {
    for (const task of db().tasks) {
      if (!task.lnd || task.status !== 'Expired' || task.expiryNotified) continue
      task.expiryNotified = true
      const tl = db().userById(task.assignedTo)?.reportsTo
      const en = db().lndEnrolments.find((x) => x.id === task.lnd.enrolmentId)
      d.notify(tl, 'N-L02', `A learning help task for ${en ? personName(en) : 'a BA'} has expired: ${task.title}.`, { path: '/tasks', query: { open: task.id } })
    }
  }

  // ================================================================ product update subscriptions (B2B_08 §11)
  const subsOf = (clientId) => db().lndSubscriptions.filter((x) => x.clientId === clientId)
  // a Wrong Number call reached someone else, so it cannot be where this person asked (29 Dec 2026)
  const connectedCalls = (clientId) => db().calls.filter((x) => x.clientId === clientId && x.status === 'Connected' && x.subStatus !== 'Wrong Number').sort((a, b) => b.at - a.at)
  /** Record an opt-in. A user can only do it after a connected call with the person, by choosing the call; no source, no opt-in. */
  function subscribe(clientId, product, { source = 'Call', callId = null, system = false } = {}) {
    const c = d.clientById(clientId); if (!c) fail('Record not found.')
    if (!SUB_SOURCES.includes(source)) fail('Choose the source.')
    if (source !== 'Call' && !system) fail('A user can only record an opt-in from a connected call. Other sources are recorded by the system.')
    if (!isAdmin() && !d.visibleUserIds().includes(c.assignedTo)) fail('Only the owner, seniors and Admin can record an opt-in.')
    if (source === 'Call') { if (!callId || !connectedCalls(clientId).some((x) => x.id === callId)) fail('Choose the connected call in which the person asked for these updates.') }
    let sub = db().lndSubscriptions.find((x) => x.clientId === clientId && x.product === product)
    if (!sub) { sub = { id: db().nextId('SUB'), clientId, memberKey: primaryOf(c)?.key || null, product, status: 'Unsubscribed', history: [] }; db().lndSubscriptions.push(sub) }
    if (sub.status === 'Subscribed') fail('Already subscribed to this product.')
    sub.status = 'Subscribed'; sub.history.push({ at: now(), status: 'Subscribed', source, callId, by: meId() })
    db().addActivity(c.id, 'learning', `recorded an opt-in for ${product} product updates (${source})`)
    return sub
  }
  function unsubscribe(clientId, product, { source = 'Call', callId = null } = {}) {
    const sub = db().lndSubscriptions.find((x) => x.clientId === clientId && x.product === product && x.status === 'Subscribed'); if (!sub) fail('Not subscribed.')
    const c = d.clientById(clientId)
    if (!isAdmin() && !d.visibleUserIds().includes(c.assignedTo)) fail('Only the owner, seniors and Admin can record an opt-out.')
    if (source === 'Call' && (!callId || !connectedCalls(clientId).some((x) => x.id === callId))) fail('Choose the connected call.')
    sub.status = 'Unsubscribed'; sub.history.push({ at: now(), status: 'Unsubscribed', source, callId, by: meId() })
    db().addActivity(c.id, 'learning', `recorded an opt-out for ${product} product updates (${source})`)
  }
  /** Who gets a product update: Subscribed, record on this server, a ticked WhatsApp number, no opt-out. Skipped ones carry the reason. */
  function audienceFor(product) {
    const ok = []; const skipped = []
    for (const sub of db().lndSubscriptions.filter((x) => x.product === product && x.status === 'Subscribed')) {
      const c = d.clientById(sub.clientId); const m = primaryOf(c)
      const away = d.eligible(c)
      if (away) skipped.push({ sub, reason: 'Not on this server' })
      else if (m?.waOptOut) skipped.push({ sub, reason: 'Opted out' })
      else if (!tickedNumbers(c).length) skipped.push({ sub, reason: 'No channel' })
      else ok.push(sub)
    }
    return { ok, skipped }
  }
  // ================================================================ reading helpers for lists and the record
  /** Latest enrolment per client: an open one first, else the most recent (for the BA list's Learning column). */
  function latestByClient() {
    const map = new Map()
    for (const en of db().lndEnrolments) {
      const cur = map.get(en.clientId)
      const better = !cur || (OPEN_STATUSES.includes(en.status) && !OPEN_STATUSES.includes(cur.status)) || (OPEN_STATUSES.includes(en.status) === OPEN_STATUSES.includes(cur.status) && en.enrolledAt > cur.enrolledAt)
      if (better) map.set(en.clientId, en)
    }
    return map
  }
  /** The BA list's "Learning" cell: track progress when there is an enrolment (else null; the caller shows onboarding progress). */
  function learningCell(en) {
    if (!en) return null
    const t = trackById(en.trackId); const p = progressOf(en); const i = currentIndex(en)
    const text = en.status === 'Completed' ? `${t?.title || 'Track'} · completed` : OPEN_STATUSES.includes(en.status) ? `${t?.title || 'Track'} · step ${Math.min(i + 1, p.total)} of ${p.total} · ${en.status === 'Active' && i >= 0 ? en.steps[i].status : en.status}` : `${t?.title || 'Track'} · ${en.status}`
    return { text, pct: p.pct, done: p.done, total: p.total, status: en.status }
  }
  /** Numbers for a track page (B2B_08 §9.3), computed from the enrolments. */
  function trackReport(t, version = null) {
    const list = db().lndEnrolments.filter((x) => x.trackId === t.id && (!version || x.trackVersion === version))
    const byStatus = {}; for (const en of list) byStatus[en.status] = (byStatus[en.status] || 0) + 1
    const steps = stepsOf(t, version || t.version || 0)
    const funnel = steps.map((s, i) => {
      const rows = list.map((en) => en.steps.find((x) => x.stepId === s.id)).filter(Boolean)
      const reached = rows.filter((x) => x.status !== 'Not sent').length; const completed = rows.filter((x) => x.status === 'Completed').length
      const days = rows.filter((x) => x.sentAt && x.completedAt).map((x) => (x.completedAt - x.sentAt) / DAY).sort((a, b) => a - b)
      const attempts = rows.flatMap((x) => x.attempts || [])
      return { n: i + 1, title: s.title, kind: s.kind, reached, completed, medianDays: days.length ? Math.round(days[Math.floor(days.length / 2)] * 10) / 10 : null, attempts: attempts.length, passRate: attempts.length ? Math.round((attempts.filter((a) => a.passed).length / attempts.length) * 100) : null, avgScore: attempts.length ? Math.round(attempts.reduce((n, a) => n + a.score, 0) / attempts.length) : null }
    })
    const tasks = db().tasks.filter((x) => x.lnd && list.some((en) => en.id === x.lnd.enrolmentId))
    return { total: list.length, byStatus, funnel, escalations: { open: tasks.filter((x) => ['To-Do', 'In Progress'].includes(x.status)).length, completed: tasks.filter((x) => x.status === 'Completed').length, rejected: tasks.filter((x) => x.status === 'Rejected').length } }
  }
  /** Can an L&D user open this record read-only because the person is enrolled on a track they run (OQ-04 default)? */
  function lndMayOpen(c) {
    const u = me(); if (!c || !isLndRole(u?.role) || d.eligible(c)) return false // never Pool, Junk, queue or the other server (X04)
    return db().lndEnrolments.some((en) => en.clientId === c.id && runsEnrolment(u, en))
  }
  const runsEnrolment = (u, en) => u.role === 'LNDL' || trackById(en.trackId)?.owner === u.id || en.enrolledBy === u.id
  /** The records an L&D user's lists show, read-only (X04 MODULE_ACCESS "Participants"). Empty for everyone else. */
  function participantIds() {
    const u = me(); if (!isLndRole(u?.role)) return new Set()
    return new Set(db().lndEnrolments.filter((en) => runsEnrolment(u, en) && d.clientById(en.clientId) && !d.eligible(d.clientById(en.clientId))).map((en) => en.clientId))
  }
  /** L&D may run onboarding items (ranBy 'L&D') on a record they can open (B2B_08 §1.2, B2B_07). */
  const canRunOnboarding = (c) => isLnd() && lndMayOpen(c)

  return {
    db, site: d.site,
    // permissions
    canManage, canPublishTracks, canPauseTrack, canSeeProduct, canSeeAllEnrolments, canEnrolOn, canManageEnrolment, isLnd, isLead, isAdmin,
    // content (Document Repository + Quiz)
    itemById, stepChoices, contentJobs,
    // tracks
    meetChoices, meetInfo, sampleStory, cfgOf, quickOf, linkOf,
    trackById, stepsOf, editable, saveTrack, addStep, updateStep, removeStep, moveStep, publishCheck, publishTrack, newVersion, discardDraft, pauseTrack, resumeTrack, archiveTrack, copyTrack, trackWarnings, trackReport,
    // enrolments
    enrol, enrolBlock, candidates, tickedNumbers, enrolmentsOfClient, visibleEnrolments, stepDef, personName, receiveReply, nextStepAt, promptAt, previewStep, recordScore, recordAttendance, skipStep, pauseEnrolment, resumeEnrolment, endEnrolment, optOut, recordWaOptIn, completeEnrolment,
    runJobs, reconcile, tickEnrolment, onTaskChange, openTaskOf, latestByClient, learningCell, lndMayOpen, participantIds, canRunOnboarding, canSimulate, settings: st,
    // subscriptions
    subsOf, connectedCalls, subscribe, unsubscribe, audienceFor,
    // pure re-exports for the pages
    progressOf, currentIndex, stepDone,
  }
}
