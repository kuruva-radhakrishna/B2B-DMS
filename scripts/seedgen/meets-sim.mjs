// 1-Many meets inside the replay (shared by both generators). Uses the REAL meetings.js rules of the website
// (addToBulkMeet, callMeetOptions, applyCallMeetOutcome, registerPeople, sendMeetingLink, pullMeet); the meeting service is the
// in-process fake (fake-meet-client.mjs), written out afterwards as meet-sim's seed.
//   Admin creates the planned meets (shared.mjs MEET_PLAN) three weeks ahead.
//   An RM adds a record to an upcoming meet after a good call 5-14 days before it (the record's Bulk Meet event).
//   In the 5 days before the meet those records are called with the outcome "Bulk meet" and a response (B2B_07 §9.2):
//   Will attend -> registered with the person's own email + invite template; Call back later -> a follow-up at a valid time;
//   Not interested -> leaves the meet's queue; Already registered -> nothing.
//   When the meet ends, each registration gets join sessions and the site computes attendance (pullMeet).
import fs from 'node:fs'
import path from 'node:path'
import { MEET_PLAN, meetStart, holidayName } from './shared.mjs'
import { sessionDates } from '../../packages/core-ui/src/meet/recurrence.js'
import { makeMeetingFiles } from '../../packages/core-ui/src/meet/files.js'

const HOUR = 3600000

const MIN = 60000; const DAY = 86400000
const RESPONSES = { attend: 'Will attend', callback: 'Call back later', notInterested: 'Not interested in this meet', already: 'Already registered' }
const COMMENTS = {
  [RESPONSES.attend]: ['Confirmed for the session; registering with their email now.', 'Will join with a colleague; sending the invite.', 'Keen to attend; asked for the link on WhatsApp.'],
  [RESPONSES.callback]: ['Busy now; asked to be called back about the session.', 'Will check the calendar and confirm; call back.', 'Travelling this week; call back before the session.'],
  [RESPONSES.notInterested]: ['Not interested in this session.', 'Cannot attend evening sessions.', 'Already attended a similar webinar elsewhere.'],
  [RESPONSES.already]: ['Already registered; reminded about the time.', 'Has the link already; will join.'],
}

export function makeMeets({ S, MT, C, FAKE, setTime, r, pick, int, chance, weighted, siteKey, start: WINDOW_START, days }) {
  const plan = MEET_PLAN[siteKey]
  const audience = siteKey === 'prospect' ? 'unregistered' : 'registered'
  const meets = []
  const stats = { interest: 0, meetCalls: 0, registered: 0, linksSent: 0, attended: 0, ended: 0 }
  const digits = (n) => Array.from({ length: n }, () => int(0, 9)).join('')

  function setup() {
    S.meetCache = S.meetCache || []; S.meetInvites = S.meetInvites || []; S.meetJobsDone = S.meetJobsDone || []
    FAKE.meetDb().seq = siteKey === 'investor' ? 500000 : 1000 // ids stay unique when the two websites' parts are merged into one meet-sim seed
    // a recurring meet (product owner 28 Dec 2026) is one meet per date, all sharing seriesId; a daily series starts where no
    // session falls on a Sunday or holiday
    const rows = plan.flatMap((p) => {
      if (!p.recurrence) return [{ p, key: p.key, start: meetStart(WINDOW_START, p), series: {}, created: meetStart(WINDOW_START, p) }]
      let first = meetStart(WINDOW_START, p); let dates = sessionDates(first, p.recurrence)
      while (p.recurrence.freq === 'daily' && dates.some((x) => new Date(x).getDay() === 0 || holidayName(x))) { first += DAY; dates = sessionDates(first, p.recurrence) }
      return dates.map((start, i) => ({ p, key: `${p.key}${i + 1}`, start, created: dates[0], series: { seriesId: `SR-${p.key}`, occurrence: i + 1, recurrence: p.recurrence, registration: p.registration } }))
    })
    for (const { p, key, start, created, series } of rows) {
      const num = digits(11)
      const m = FAKE.seedMeet({
        meetId: `BM-${key}`, ...series, meetingNumber: num, passcode: 'MH' + digits(4), type: p.type, meetType: p.meetType || 'General', topic: p.topic, start, duration: p.duration,
        hostedBy: 'Money Honey Financial Services', speakers: p.speakers, agenda: p.agenda, audience, whoCanInvite: { mode: 'all', teams: [], people: [] },
        registrationClosesAt: start, status: 'scheduled', cancelReason: null, allowCommonLink: false,
        messages: { waTemplatePersonal: 'bulk_meet_invite_personal', waTemplateCommon: 'bulk_meet_invite_common', waTemplateLive: 'bulk_meet_live_link', email: { subject: 'You are invited: {topic}', intro: 'You are invited to Money Honey\'s {meet_type} Meet on "{topic}".', agenda: p.agenda } },
        schedule: [], hostStartLink: `https://zoom.example/s/${num}?zak=x`, commonJoinLink: `https://zoom.example/j/${num}`,
        createdBy: 'James Wilson (MHF500001)', createdSite: siteKey, createdAt: created - 21 * DAY, updatedAt: created - 21 * DAY,
        timeNotice: null, cancelNotice: null, timeChangedAt: null, previousStart: null, actualStart: null, actualEnd: null, totalParticipants: null, peakParticipants: null, recordings: [], recordingShared: false,
      })
      meets.push(m)
    }
    refreshCache()
  }
  function refreshCache() { S.meetCache = FAKE.meetDb().meets.filter((m) => m.createdSite === siteKey && m.createdAt <= Date.now()).map(FAKE.meetView) }

  const laterSession = (m) => m.registration === 'all' && m.occurrence > 1
  /** After a good call: add the record to the next meet 5-14 days away (one Bulk Meet event per record and meet). */
  async function maybeAddInterest(c, positive) {
    if (!positive || !chance(0.22)) return
    const now = Date.now()
    const m = meets.find((x) => x.meetType !== 'Portal Training' && !laterSession(x) && x.status === 'scheduled' && x.start - now <= 14 * DAY && x.start - now >= 5 * DAY && x.createdAt <= now)
    if (!m || MT.bulkMeetEventOf(m.meetId, c.id)) return
    refreshCache()
    const res = await MT.addToBulkMeet({ clientId: c.id, meetId: m.meetId })
    if (res.ok) stats.interest++
  }
  /** Records of this RM waiting for a "Bulk meet" call today (no answer yet, or a call-back that is due). */
  function queueFor(rmId, dayStart) {
    const out = []
    for (const m of meets) {
      if (m.meetType === 'Portal Training' || laterSession(m) || m.status !== 'scheduled' || !(dayStart + DAY > m.start - 5 * DAY && dayStart < m.start)) continue
      for (const e of MT.bulkMeetEventsOf(m.meetId)) {
        const c = S.clientById(e.clientId); if (!c || c.assignedTo !== rmId) continue
        const resp = Object.values(e.bulkResponses || {}).sort((a, b) => b.at - a.at)[0]
        if (!resp || (resp.response === RESPONSES.callback && resp.callbackAt < dayStart + DAY)) out.push(c)
      }
    }
    return out
  }
  /** The connected call is about a meet: outcome "Bulk meet" with a response. Returns true when handled. */
  async function meetCall(c, who, end) {
    const opt = MT.callMeetOptions(c, end)
    if (!opt || opt.meet.meetType === 'Portal Training' || opt.meet.status !== 'scheduled' || end >= opt.meet.start) return false
    const e = opt.event; const key = MT.callPersonKey(c, who.name)
    const last = (e.bulkResponses || {})[key]
    if (last && last.response !== RESPONSES.callback) return false // already answered: an ordinary call
    const isReg = MT.personRegisteredFor(c, who.name, opt.meet.meetId)
    let response = isReg ? RESPONSES.already : weighted([[RESPONSES.attend, 52], [RESPONSES.callback, 18], [RESPONSES.notInterested, 22]])
    let callbackAt = null
    if (response === RESPONSES.callback) { const ch = MT.callbackChoices(opt.meet, end); if (ch.length) callbackAt = pick(ch).at; else response = RESPONSES.notInterested }
    const res = C.saveCallLog({ outcome: 'Bulk meet', clientNameSel: who.name, comment: pick(COMMENTS[response]), meetId: opt.meet.meetId, meetResponse: response, meetCallbackAt: callbackAt })
    stats.meetCalls++
    await MT.applyCallMeetOutcome(c, 'Bulk meet', { meetId: opt.meet.meetId, response, memberKey: key, callbackAt, callId: res?.log?.id })
    if (response === RESPONSES.attend) {
      const m = c.members.find((x) => x.key === key)
      const parts = String(m ? `${m.first_name} ${m.last_name}` : who.name).split(' ')
      setTime(end + int(30, 240) * 1000)
      const reg = await MT.registerPeople(c, opt.meet.meetId, [{ key, mode: 'record', firstName: parts[0], lastName: parts.slice(1).join(' ') || parts[0] }])
      const inv = S.meetInvites.find((i) => i.meetId === opt.meet.meetId && i.clientId === c.id && i.memberKey === key && i.state === 'active')
      if (reg.ok && inv) {
        stats.registered++
        const wa = C.waNumbers(c).find((x) => (m?.contacts || []).some((k) => k.mobile === x.mobile)) || C.waNumbers(c)[0]
        // the personal link by WhatsApp, else (no number, not on WhatsApp, failed) by the person's own email, as an RM would (28 Dec 2026)
        let sent = false
        if (wa) { setTime(end + int(240, 900) * 1000); try { MT.sendMeetingLink({ client: c, template: 'bulk_meet_invite_personal', memberKey: key, channel: 'wa', to: wa.mobile, inviteId: inv.id }); sent = true } catch (err) { /* not on WhatsApp etc. */ } }
        const email = !sent && MT.contactsOf(c, key).email
        if (email) { setTime(end + int(900, 1800) * 1000); try { MT.sendMeetingLink({ client: c, template: 'bulk_meet_invite_personal', memberKey: key, channel: 'email', to: email, inviteId: inv.id }); sent = true } catch (err) { /* refused */ } }
        if (sent) stats.linksSent++
      }
    }
    return true
  }
  /** End every meet whose end has passed: join sessions per registration (Zoom's report), then the site's attendance pull. */
  async function closeUpTo(t) {
    for (const m of meets) {
      if (m.status !== 'scheduled' || m.start + m.duration * MIN > t) continue
      m.status = 'ended'; m.actualStart = m.start + int(0, 4) * MIN; m.actualEnd = m.actualStart + (m.duration + int(-3, 8)) * MIN
      const len = m.actualEnd - m.actualStart
      const regs = FAKE.meetDb().registrations.filter((x) => x.meetId === m.meetId && x.status === 'approved')
      // only someone whose personal link reached them can join (28 Dec 2026: no more "attended 62, link sent 44")
      const OK = ['Sent', 'Delivered', 'Read', 'Opened']
      const linkReached = (g) => {
        const inv = S.meetInvites.find((i) => i.meetId === m.meetId && (i.registrationId === g.registrationId || i.registrationId === g.id))
        return !!inv && [...S.wa, ...S.emails].some((x) => (x.meetInviteIds || [x.meetInviteId]).includes(inv.id) && OK.includes(x.status))
      }
      // a session with people whose link arrived never ends with nobody there: the first such person comes (realistic demo data)
      const sure = regs.find((g) => linkReached(g))
      for (const g of regs) {
        if (!linkReached(g) || (g !== sure && !chance(0.8))) { g.sessions = []; continue }
        const late = chance(0.15); const early = chance(0.12)
        const join = m.actualStart + (late ? int(11, 25) : int(-2, 6)) * MIN
        const leave = early ? m.actualStart + Math.round(len * (0.4 + r() * 0.3)) : m.actualEnd - int(0, 4) * MIN
        g.sessions = chance(0.1) ? [{ join, leave: join + Math.round((leave - join) * 0.45) }, { join: join + Math.round((leave - join) * 0.5), leave }] : [{ join, leave }]
        stats.attended++
      }
      m.totalParticipants = regs.filter((g) => g.sessions.length).length; m.peakParticipants = Math.round(m.totalParticipants * 0.9)
      stats.ended++
      refreshCache()
      // every meeting must have a recording (product owner, 28 Dec 2026): Zoom's recording and files, pulled below
      const seconds = Math.round(len / 1000)
      m.recordings = [{ id: `REC-${m.meetId}`, mediaType: 'video', duration: seconds, createdAt: m.actualEnd + 30 * MIN, transcript: true }]
      const people = regs.filter((g) => g.sessions.length).slice(0, 5).map((g) => `${g.firstName} ${g.lastName}`.trim())
      m.files = makeMeetingFiles({ source: 'zoom', topic: m.topic, host: String(m.speakers || 'Host').split(/[,(]/)[0].trim(), people, durationSec: seconds, key: m.meetId })
        .map((f, i) => ({ id: `FILE-${m.meetId}-${i + 1}`, ...f, version: 1, createdAt: m.actualEnd + 45 * MIN, ...(f.mediaType ? { duration: seconds } : {}) }))
      S.meetingRecordings ||= [] // the store every website keeps recordings and meeting files in
      setTime(m.actualEnd + HOUR); const was = S.sessionUserId; S.sessionUserId = 'u_admin'
      await MT.pullMeet(m.meetId)
      S.sessionUserId = was
    }
    refreshCache()
  }
  function writePart(file) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(FAKE.meetDb())) }
  return { setup, refreshCache, maybeAddInterest, queueFor, meetCall, closeUpTo, writePart, stats, meets, RESPONSES }
}
