// One-time data fixes for data already on the server (they also run safely on every start: each step only
// acts on old-format entries, so running it again changes nothing).
//  1. Record journey: every record shows where it came from (Pool), then Pool -> Prospect -> Lead (-> Investor).
//     Older data had a single "Moved to Lead" / "Moved to Prospect" / "Moved to Investor Family" entry.
//  2. Wording: no "handover" in anything a user reads (activity, notifications).
import { reactive, toRaw } from 'vue'
import { useDb } from '@/stores/db'
import { workEmail } from '@mh/core-ui/meet/settings.js'
import { normaliseEventType } from '@mh/core-ui/meet/rules.js'
import { EMAIL_TEMPLATES } from '@/data/masters'

const HOUR = 3600000, DAY = 24 * HOUR
const POOL_ENTRY = /^(Added to the Pool|imported it into the Pool)/
const NOT_FROM_POOL = /^(Prospect created|Created from group removal)/

const WORDING = [
  [/^(\d+) member\(s\) converted to Investor and handed over to Investor DMS \([^)]*\)\. Family moved to Investor Family\.( \[wording TBD\])?$/, 'registered the record ($1 member(s)) as a BA.'],
  [/^converted (\d+) member\(s\) to Investor\. Family moved to Investor Family\.$/, 'registered the record ($1 member(s)) as a BA.'], // B2B: no family concept (P2a)
  [/^Investor DMS accepted handover \S+?\.( \[wording TBD\])?$/, 'Conversion confirmed by Investor DMS.'],
  [/^Investor DMS rejected handover \S+?( \(([^)]*)\))?\.( \[wording TBD\])?$/, (m, a, code) => `Conversion not accepted by Investor DMS${code ? ` (${code})` : ''}.`],
  [/^Admin retried handover \S+?\.( \[wording TBD\])?$/, 'Admin retried the conversion.'],
  [/^Admin reverted handover \S+?\. Record returned to (.+?)\.( \[wording TBD\])?$/, 'Admin reverted the conversion. Record returned to $1.'],
  [/^Moved from Prospect to Lead$/, 'moved it from Prospect to Lead'],
  [/^Moved from Lead to Prospect$/, 'moved it from Lead to Prospect'],
  [/^Moved to Prospect$/, 'moved it from Pool to Prospect'],
]

export function migrateData() {
  const db = useDb()
  let changed = 0
  // Data tab (docs/DATA_TAB.md, 29 Dec 2026): the fixed children (B2B: up to six) become rows of the Children table (name, DOB, blood
  // group; empty ones skipped); General Information's renamed options keep their rows. Safe to run again: old keys are gone after.
  for (const c of db.clients || []) for (const m of c.members || []) {
    const x = m.extra; if (!x) continue
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const keys = ['name', 'dob', 'blood_group'].map((f) => `child${n}_${f}`)
      if (!keys.some((k) => k in x)) continue
      const [name, dob, blood] = keys.map((k) => x[k] || '')
      if (name || dob || blood) {
        if (!Array.isArray(x.children)) x.children = []
        x.children.push({ id: `child-${m.key}-${n}`, child_name: name, child_dob: dob, child_blood_group: blood })
      }
      for (const k of keys) delete x[k]
      changed++
    }
    for (const r of x.general_info || []) {
      const to = { 'WiFi / Internet Account No.': 'Internet Account No.', 'Set Top Box Subscriber ID': 'DTH Subscriber ID', 'Set Top Box / DTH Subscriber ID': 'DTH Subscriber ID', 'Mobile Bill (Postpaid number / account)': 'Mobile Bill (Postpaid)' }[r.service_type]
      if (to) { r.service_type = to; changed++ }
    }
  }
  changed += stripWordingMarker(db)
  // 31 Dec 2026: exception names say RM and client
  const EXC = { 'Two IS on one BA': 'Two RMs on one BA', 'Two IS on one family': 'Two RMs on one BA', 'Matches an existing family': 'Matches an existing client' }
  for (const e of db.exceptions || []) if (EXC[e.type]) { e.type = EXC[e.type]; changed++ }
  for (const c of db.clients) if (EXC[c.callBlocked?.reason]) { c.callBlocked.reason = EXC[c.callBlocked.reason]; changed++ }
  // product owner 28 Dec 2026: 1-1 Intro and Portal Training are event types; older tagged video events take the type
  for (const e of db.events) if (normaliseEventType(e)) changed++
  // quiz notifications that reached Admin by mistake (21 Nov 2026): Admin is never notified of quizzes
  { const admins = new Set(db.users.filter((x) => x.role === 'Admin').map((x) => x.id)); const before = db.notifications.length; db.notifications = db.notifications.filter((n) => !(n.code === 'QUIZ' && admins.has(n.to))); changed += before - db.notifications.length }
  // new switch 'WhatsApp: Send Documents' (17 Nov 2026): on for advisors, off for Admin (as the other messaging switches)
  for (const u of db.users) if (u.switches && u.switches.wa_document === undefined) { u.switches.wa_document = u.role !== 'Admin'; changed++ }
  // Bulk meets (docs/MEETINGS_V3_REPORT.md): monthly_meet becomes bulk_meet_invite_personal / _common, plus the other bulk meet
  // templates; messages already sent with monthly_meet are renamed by the person's link type
  if (db.emailTemplates?.some((x) => x.name === 'monthly_meet')) { db.emailTemplates = db.emailTemplates.filter((x) => x.name !== 'monthly_meet'); changed++ }
  for (const m of [...db.wa, ...db.emails]) if (m.template === 'monthly_meet') {
    const inv = (db.meetInvites || []).find((i) => i.id === m.meetInviteId)
    m.template = inv?.linkType === 'common' ? 'bulk_meet_invite_common' : 'bulk_meet_invite_personal'; changed++
  }
  // Recording uploads (docs/MEETINGS_V3_REPORT.md, DECISION-MEET-20): 5 GB per file, no length limit
  if (db.settings?.meetings) { const m = db.settings.meetings; if (m.uploadMaxGb === 2) { m.uploadMaxGb = 5; changed++ } if ('uploadMaxHours' in m) { delete m.uploadMaxHours; changed++ } }
  // Bulk Meet events (docs/MEETINGS_V3_REPORT.md): every interest becomes the group's Bulk Meet event for that meet. Sources: V1
  // "Monthly meet" events, V2 interest ticks (on any event or from the right panel), and registrations without a tick.
  // Registrations, links, messages and attendance stay as they are and point at the new event. Safe to run again.
  {
    const meets = new Map((db.meetCache || []).map((m) => [m.meetId, m]))
    const wants = new Map()
    const want = (meetId, clientId, by, at, from) => { if (!meetId || !clientId) return; const k = `${meetId}|${clientId}`; if (!wants.has(k)) wants.set(k, { meetId, clientId, by, at, from }) }
    // a V1 "Monthly meet" event (raw, or already turned into a Call Follow-up by the V2 step) IS the group's Bulk Meet event;
    // a second one for the same group and meet is closed as merged, so the meet shows once on the calendar
    for (const e of db.events) {
      if (e.meeting?.kind === 'monthly') { e.v1Meeting = e.meeting; delete e.meeting; changed++ }
      const mid = e.v1Meeting?.kind === 'monthly' ? e.v1Meeting.meetId : null
      if (!mid || e.cancelled || e.type === 'Bulk Meet' || !e.clientId) continue
      const other = db.events.find((x) => x !== e && x.type === 'Bulk Meet' && x.bulkMeetId === mid && x.clientId === e.clientId && !x.cancelled)
      if (other) Object.assign(e, { cancelled: true, closedReason: 'Merged into the Bulk Meet event', closedAt: Date.now() })
      else {
        const m = meets.get(mid)
        Object.assign(e, { type: 'Bulk Meet', bulkMeetId: mid, ...(m ? { title: m.topic, start: m.start, end: m.start + m.duration * 60000 } : {}), notifications: [], reminders: [] })
        delete e.bulkMeetIds
      }
      changed++
    }
    for (const x of db.$state?.meetInterests || db.meetInterests || []) if (!x.removedAt) want(x.meetId, x.clientId, x.markedBy, x.markedAt, x.eventId) // read the saved state itself
    for (const e of db.events) {
      if (!('bulkMeetIds' in e)) continue
      if (!e.cancelled) for (const mid of e.bulkMeetIds || []) want(mid, e.clientId, e.createdBy, e.createdAt || e.start, e.id)
      delete e.bulkMeetIds; changed++ // the old event is again just what it was (a Call Follow-up stays a plain follow-up)
    }
    for (const i of db.meetInvites || []) if (i.state !== 'cancelled') want(i.meetId, i.clientId, i.invitedBy, i.invitedAt, i.eventId)
    // a card closed with its meet stays the one card of that client (2 Jan 2027: a second, live one was made at the next start)
    const cardsOf = (meetId, clientId) => db.events.filter((x) => x.type === 'Bulk Meet' && x.bulkMeetId === meetId && x.clientId === clientId)
    for (const w of wants.values()) {
      const cards = cardsOf(w.meetId, w.clientId); const closed = cards.find((x) => x.cancelled)
      let e = cards.find((x) => !x.cancelled)
      if (closed && meets.get(w.meetId)?.status === 'cancelled') {
        if (e) { Object.assign(e, { cancelled: true, closedReason: 'Merged into the Bulk Meet event', closedAt: Date.now() }); changed++ }
        e = closed
      }
      if (!e) {
        const m = meets.get(w.meetId); const start = m?.start ?? db.events.find((x) => x.id === w.from)?.start ?? w.at
        e = { id: db.nextId('EV'), type: 'Bulk Meet', bulkMeetId: w.meetId, title: m?.topic || 'Bulk meet', allDay: false, start, end: start + (m?.duration || 60) * 60000,
          clientId: w.clientId, clientNames: [], attendees: [w.by].filter(Boolean), createdBy: w.by || null, createdAt: w.at || start, description: 'Added from an earlier interest tick', notifications: [], reminders: [] }
        db.events.push(e); changed++
      }
      for (const i of db.meetInvites || []) if (i.meetId === w.meetId && i.clientId === w.clientId && i.eventId !== e.id) { i.eventId = e.id; changed++ }
    }
    if (db.$state && 'meetInterests' in db.$state) { delete db.$state.meetInterests; changed++ }
  }
  // Meetings (3 Dec 2026): the meeting email templates, once
  for (const t of EMAIL_TEMPLATES.filter((x) => x.meeting)) if (db.emailTemplates && !db.emailTemplates.some((x) => x.name === t.name)) { db.emailTemplates.push({ id: db.nextId('ET'), ...t, enabled: true }); changed++ }
  // product owner 28 Dec 2026: the registration-link email template, added once (an Admin's later delete stays)
  if (db.emailTemplates && !(db.templatesAdded || []).includes('ba_registration_link')) {
    const t = EMAIL_TEMPLATES.find((x) => x.name === 'ba_registration_link')
    if (t && !db.emailTemplates.some((x) => x.name === t.name)) db.emailTemplates.push({ id: db.nextId('ET'), ...t, enabled: true })
    db.templatesAdded = [...(db.templatesAdded || []), 'ba_registration_link']; changed++
  }
  // Meetings (3 Dec 2026): two new switches and a work email for every user (docs/MEETINGS_V3_REPORT.md, DECISION-MEET-V1-25)
  for (const u of db.users) {
    if (u.switches && u.switches.create_meeting_link === undefined) { u.switches.create_meeting_link = true; changed++ }
    // Bulk meets (docs/MEETINGS_V3_REPORT.md): creating a meet is fixed to Admin in Prospect DMS; the switch is gone
    if (u.switches && 'create_monthly_meet' in u.switches) { delete u.switches.create_monthly_meet; changed++ }
    if (!u.email) { u.email = workEmail(u.name); changed++ }
  }
  const byClient = new Map()
  for (const a of db.activities) { if (!byClient.has(a.clientId)) byClient.set(a.clientId, []); byClient.get(a.clientId).push(a) }
  const add = (c, at, actor, text) => { db.activities.push({ id: db.nextId('A'), clientId: c.id, at, actor, type: 'stage', text }); changed++ }

  // Data tab: the risk appetite is called High (2 Jan 2027)
  for (const c of db.clients) for (const m of c.members || []) if (m.extra?.risk_appetite === 'High (Aggressive)') { m.extra.risk_appetite = 'High'; changed++ }

  // wording (activity + notifications)
  for (const a of db.activities) {
    for (const [re, to] of WORDING) if (re.test(a.text || '')) { a.text = a.text.replace(re, to); changed++; break }
  }
  for (const n of db.notifications || []) {
    const m = /^Handover \S+ failed( \([^)]*\))?\./.exec(n.text || '')
    if (m) { n.text = n.text.replace(m[0], `Conversion to Investor failed${m[1] || ''}.`); changed++ }
  }

  // messages of investors converted before memberKey existed: numbers no member holds any more belong to an investor;
  // the seeded chats are the family primary's, so they go to the primary when the primary is an investor
  const holder = new Map()
  for (const c of db.clients) for (const mem of c.members) for (const x of mem.contacts || []) holder.set(`${c.id}|${String(x.mobile).replace(/\D/g, '').slice(-10)}`, mem.key)
  for (const w of db.wa) {
    if (w.memberKey) continue
    const c = db.clientById(w.clientId); const p = c?.members[0]
    if (!p?.investor || holder.has(`${w.clientId}|${String(w.mobile).replace(/\D/g, '').slice(-10)}`)) continue
    w.memberKey = p.key; changed++
  }

  // 3. B2B: no family concept (P2a): a stored 'Investor Family' / 'Unassigned Family' becomes the read-only 'Registered' marker
  //    (registeredAt from convertedAt, registeredBy from assignedTo; every member reduced to a dataRemoved stub). Safe to run again.
  for (const c of db.clients.filter((x) => x.stage === 'Investor Family' || x.stage === 'Unassigned Family')) {
    const was = c.stage
    c.registeredAt = c.registeredAt || c.convertedAt || Date.now()
    c.registeredBy = c.registeredBy || c.assignedTo || (was === 'Unassigned Family' ? c.prevOwner : null) || c.familyAdvisor || null
    c.registeredFromStage = c.registeredFromStage || c.convertedFromStage || 'Lead'
    c.registeredHandoverId = c.registeredHandoverId || c.members.map((m) => m.investor?.handoverId).find(Boolean) || null
    c.assignedTo = c.registeredBy; c.stage = 'Registered'
    for (const m of c.members) {
      const keep = { key: m.key, first_name: m.first_name, middle_name: m.middle_name || '', last_name: m.last_name, relationship: m.key === 'p' ? 'Primary' : '', clientId: m.clientId, investor: { status: 'Accepted', convertedAt: c.registeredAt, ...(m.investor || {}), dataRemoved: true } }
      for (const k of Object.keys(m)) delete m[k]
      Object.assign(m, keep, { contacts: [], emails: [], addresses: [], product: [], extra: {} })
    }
    c.callLockBy = null; c.callBlocked = null; c.ownershipPending = null; c.batchOf = null
    for (const e of db.events.filter((x) => x.clientId === c.id && !x.cancelled && x.start > Date.now())) { e.cancelled = true; e.closedReason = 'Closed – client registered'; e.closedAt = Date.now() }
    changed++
  }
  // a junked Investor Family can no longer go back to a family: it may be restored to the Pool like any other record
  for (const c of db.clients) if (c.stage === 'Junk' && c.movedFrom === 'Investor Family') { c.movedFrom = 'Lead'; changed++ }

  for (const c of db.clients) {
    const acts = byClient.get(c.id) || []
    if (acts.some((a) => NOT_FROM_POOL.test(a.text || ''))) continue // created directly, never in the Pool
    const took = c.takeoverDate || null
    const firstCallAfter = (t) => Math.min(...db.calls.filter((x) => x.clientId === c.id && x.at > t).map((x) => x.at), Date.now())

    // 1a. the Pool entry
    if (c.importDate && !acts.some((a) => POOL_ENTRY.test(a.text || ''))) {
      const firstStep = Math.min(...acts.map((a) => a.at), took || Infinity)
      const at = c.importDate < firstStep ? c.importDate : firstStep - 3 * DAY
      c.importDate = at
      add(c, at, null, `Added to the Pool (${c.source || 'Import'} import)`)
    }

    // 1b. an old single "Moved to Lead" / "Moved to Investor Family" becomes Pool -> Prospect -> Lead (-> Investor)
    for (const a of acts) {
      if (a.text !== 'Moved to Lead' && a.text !== 'Moved to Investor Family') continue
      const toFamily = a.text === 'Moved to Investor Family'
      const start = a.at
      a.text = 'moved it from Pool to Prospect'; changed++
      const end = toFamily && c.convertedAt ? Math.min(c.convertedAt, firstCallAfter(start)) : firstCallAfter(start)
      const leadAt = start + Math.max(HOUR, Math.floor((end - start) / 2))
      add(c, leadAt, a.actor, 'moved it from Prospect to Lead')
      if (toFamily && !acts.some((x) => /converted .*to Investor/.test(x.text || ''))) add(c, c.convertedAt && c.convertedAt > leadAt ? c.convertedAt : leadAt + DAY, a.actor, 'registered the record as a BA.')
    }
  }
  // seeded investor families had no Client ID / platform family, so the conversion wizard could not tell a member who
  // registered in a different platform family (separate investor group) from one joining the existing group
  const SEEDED = { 'HND-20250512-0001': ['BA60901', 'PF-20901'], 'HND-20260315-0002': ['BA60902', 'PF-20902'], 'HND-20241104-0003': ['BA60903', 'PF-20903'] }
  for (const c of db.clients) for (const m of c.members || []) {
    const known = m.investor && !m.investor.cid && SEEDED[m.investor.handoverId]
    if (!known) continue
    m.investor.cid = known[0]; m.investor.platformFamilyId = known[1]
    if (!c.platformFamilyId) c.platformFamilyId = known[1]
    changed++
  }
  return changed
}

// Old saved texts (activities, notifications, exceptions...) may still end with the '[wording TBD]' marker, which is
// no longer shown anywhere (product owner, 16 Nov 2026): remove it from every saved string.
function stripWordingMarker(db) {
  const RE = / ?\[wording\b[^\]]*(?:\]|$)/g // also a marker cut short at the end of a text
  let n = 0
  // read the plain data (fast with thousands of records); change a text through its reactive object so it is saved
  const walk = (o) => {
    for (const k of Object.keys(o)) {
      const v = o[k]
      if (typeof v === 'string') { if (v.includes('[wording')) { reactive(o)[k] = v.replace(RE, ''); n++ } } else if (v && typeof v === 'object') walk(v)
    }
  }
  walk(toRaw(db.$state))
  return n
}
