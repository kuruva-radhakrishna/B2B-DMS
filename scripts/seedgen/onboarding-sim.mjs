// The onboarding of registered BAs in the replay (product owner, 28 Dec 2026): every BA gets the 1-1 Intro and Portal Training
// before the first transaction. The 1-1 Intro comes at the start, within a few days of registration, and is 1-1 only; Portal
// Training follows, as a 1-1 event or at a weekly Portal Training 1-Many (the real add / register / attendance rules run).
// BAs registered before the window carry their ticks over from the previous system; those registered inside it have the
// meeting that did it.
import { holidayName } from './shared.mjs'
import { bulkMessage } from '../../packages/core-ui/src/meet/bulk.js'

const MIN = 60000; const H = 60 * MIN; const DAY = 24 * H

export function makeOnboarding({ S, MT, OB, FAKE, MS, setTime, int, chance, pick, weighted, start: START, now: NOW }) {
  const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const closed = (t) => new Date(t).getDay() === 0 || !!holidayName(sod(t))
  /** An office time `days` days after `t` (moved past Sundays and holidays). */
  const officeAt = (t, days) => { let d = sod(t) + days * DAY; while (closed(d)) d = sod(d + 26 * H); return d + int(10, 16) * H + pick([0, 30]) * MIN }
  const nameOf = (c) => `${c.members[0].first_name} ${c.members[0].last_name}`
  const L_AND_D = S.users.filter((u) => ['LND', 'LNDL'].includes(u.role) && u.active)
  const intros = []; const oneToOne = []; const toRegister = []; const waiting = []
  const reserve = [] // BAs carried in without Portal Training
  const stats = { introEvents: 0, introBooked: 0, portalEvents: 0, portalRegistered: 0, portalFromMeet: 0 }
  const done = (ranBy, at) => ({ state: 'Done', ranBy, at })
  const introBy = () => weighted([['RM', 70], ['L&D', 30]])
  const portalBy = () => weighted([['RM', 40], ['L&D', 60]])

  /** A BA of the opening book (registered before the window). tx: its transaction history. */
  function opening(c, tx, regAt, cls) {
    const first = tx.length ? Math.min(...tx.map((x) => x.date)) : Infinity
    const introAt = officeAt(regAt, int(1, 4))
    const portalAt = Math.min(officeAt(introAt, int(1, 2)), first - int(2, 12) * H)
    const trained = first < Infinity || chance(cls === 'New' ? 0.15 : 0.5)
    c.onboarding = { intro: done(introBy(), introAt), portal: trained ? done(portalBy(), portalAt) : { state: 'Pending' } }
    // still waiting for Portal Training (so never transacted): held in reserve, from which each weekly session is topped up
    // oldest registration first: a New BA leaves its RM after 90 days, so the newer ones are kept for the later sessions
    if (!trained) { reserve.push({ c }); reserve.sort((a, b) => a.c.registeredAt - b.c.registeredAt) }
  }
  /** A BA registered inside the window: the 1-1 Intro is booked at once. */
  function register(c) {
    c.onboarding = { intro: { state: 'Pending' }, portal: { state: 'Pending' } }
    intros.push({ c, at: officeAt(c.registeredAt, int(1, 5)) })
  }

  const open = (c) => c.stage === 'Investor' && !!c.assignedTo
  function event(type, c, userId, at, minutes, createdAt) {
    const e = { id: S.nextId('EV'), clientId: c.id, type, title: `${type} with ${nameOf(c)}`, allDay: false, start: at - minutes * MIN, end: at, clientNames: [nameOf(c)], attendees: [userId], description: '', createdBy: userId, createdAt, reminders: [15] }
    S.events.push(e)
    S.activities.push({ id: S.nextId('A'), clientId: c.id, at: createdAt, actor: userId, type: 'event', text: `scheduled the meeting "${e.title}"`, eventId: e.id })
    return e
  }
  const hostFor = (c, ranBy) => (ranBy === 'L&D' ? pick(L_AND_D).id : c.assignedTo)

  /** Portal Training follows the intro: at the weekly 1-Many, or 1-1 (always 1-1 when the person has no email or WhatsApp). */
  function planPortal(c, after, again = false) {
    if (c.onboarding.portal.state === 'Done' || !open(c)) return
    // one registration in a series (product owner 28 Dec 2026): someone who missed their session gets it 1-1
    if (!again && chance(0.65)) toRegister.push({ c, at: officeAt(after, int(0, 1)) })
    else oneToOne.push({ c, at: officeAt(after, int(1, 8)), ranBy: portalBy() })
  }
  // the sessions of the weekly series (product owner 28 Dec 2026)
  const sessionsOpen = (at) => MS.meets.filter((m) => m.meetType === 'Portal Training' && m.status === 'scheduled' && m.createdAt <= at && m.start > at + 4 * H).sort((a, b) => a.start - b.start)
  const registeredOn = (m) => FAKE.meetDb().registrations.filter((g) => g.meetId === m.meetId && g.status === 'approved').length
  const reachable = (c) => { const who = c.members.find((m) => m.key === 'p') || c.members[0]; return (who.contacts || []).some((k) => k.is_whatsapp) && !!(who.emails || []).length }
  async function registerForMeet(c, at, chosen = null) {
    // the next session with room; now and then the person picks the date after it
    const open = sessionsOpen(at).filter((m) => registeredOn(m) < 12)
    const meet = chosen || (open.length > 1 && chance(0.12) ? open[1] : open[0])
    if (!meet) return
    const who = c.members.find((m) => m.key === 'p') || c.members[0]
    const wa = (who.contacts || []).find((k) => k.is_whatsapp)
    if (!wa || !(who.emails || []).length) { oneToOne.push({ c, at: officeAt(at, int(1, 4)), ranBy: portalBy() }); return }
    setTime(at); S.sessionUserId = c.assignedTo; MS.refreshCache()
    const added = await MT.addToBulkMeet({ clientId: c.id, meetId: meet.meetId })
    if (!added.ok && added.code !== 'ALREADY_ADDED') return
    await MT.registerPeople(c, meet.meetId, [{ key: who.key, mode: 'record', firstName: who.first_name, lastName: who.last_name || who.first_name }])
    const inv = S.meetInvites.find((i) => i.meetId === meet.meetId && i.clientId === c.id && i.memberKey === who.key && i.state === 'active')
    if (!inv) return
    // the person's link goes out by itself from the company number
    S.wa.push({ id: S.nextId('WA'), clientId: c.id, stage: c.stage, mobile: wa.mobile, at: at + 2 * MIN, direction: 'Sent', type: 'Template', template: 'bulk_meet_invite_personal', body: bulkMessage('bulk_meet_invite_personal', meet, { link: inv.joinLink, now: at }).wa, status: 'Delivered', sentBy: 'system', auto: true, meetInviteId: inv.id })
    waiting.push({ c, meetId: meet.meetId }); stats.portalRegistered++
  }

  /** A session about to run (or still to come) with hardly anyone: BAs waiting for Portal Training are put on it. */
  async function fill(meet, at, target) {
    for (const list of [toRegister, reserve, oneToOne]) {
      for (const x of [...list]) {
        if (registeredOn(meet) >= target) return
        if (!open(x.c) || x.c.onboarding.portal.state === 'Done' || !reachable(x.c)) continue
        if (!(x.c.onboarding.intro.at < at)) continue // the 1-1 Intro comes first
        list.splice(list.indexOf(x), 1)
        await registerForMeet(x.c, at, meet)
      }
    }
  }
  const topUp = async (ds, cap) => { const next = sessionsOpen(Math.min(ds + 10 * H, cap)).find((m) => m.start <= ds + 3 * DAY); if (next) await fill(next, Math.min(ds + 10 * H, cap), int(3, 5)) }
  /** At the moment of generation: the coming sessions have a few registered. */
  async function fillUpcoming() { for (const m of sessionsOpen(NOW - 2 * H)) await fill(m, NOW - 2 * H, int(3, 5)) }

  /** The day's onboarding, up to `cap`: 1-1 meetings that took place, and registrations for the next 1-Many. */
  async function day(ds, cap) {
    const due = (list, until = cap) => { const out = list.filter((x) => x.at <= until); for (const x of out) list.splice(list.indexOf(x), 1); return out }
    for (const x of due(intros)) {
      if (!open(x.c)) continue
      const ranBy = introBy()
      const e = event('1-1 Intro', x.c, hostFor(x.c, ranBy), x.at, 30, Math.min(x.c.registeredAt + H, x.at - 30 * MIN))
      x.c.onboarding.intro = done(ranBy, e.end); stats.introEvents++
      planPortal(x.c, e.end)
    }
    for (const x of due(oneToOne)) {
      if (!open(x.c) || x.c.onboarding.portal.state === 'Done') continue
      const e = event('Portal Training', x.c, hostFor(x.c, x.ranBy), x.at, 45, x.at - DAY)
      x.c.onboarding.portal = done(x.ranBy, e.end); stats.portalEvents++
    }
    // 1-Many registrations day by day, so the rest stay queued and can top up a thin session
    for (const x of due(toRegister, Math.min(ds + DAY - MIN, cap))) if (open(x.c) && x.c.onboarding.portal.state !== 'Done') await registerForMeet(x.c, Math.max(x.at, ds + 10 * H) <= cap ? Math.max(x.at, ds + 10 * H) : x.at)
    await topUp(ds, cap)
  }
  /** After the day's ended meets have their attendance: the site's own completion rule, and another try for those absent. */
  function afterMeets(t) {
    const before = waiting.filter((w) => w.c.onboarding.portal.state !== 'Done')
    setTime(t); S.sessionUserId = null; OB.syncOnboarding()
    for (const w of before) if (w.c.onboarding.portal.state === 'Done') stats.portalFromMeet++
    for (const w of [...waiting]) {
      const m = MS.meets.find((x) => x.meetId === w.meetId)
      if (m.status !== 'ended') continue
      waiting.splice(waiting.indexOf(w), 1)
      planPortal(w.c, m.actualEnd, true)
    }
  }
  /** What is still to come at the moment of generation: most open 1-1 Intros are already booked (a real upcoming meeting). */
  function finish() {
    const db = FAKE.meetDb()
    let n = 0
    for (const x of intros) {
      const c = x.c
      if (!open(c) || !chance(0.75)) continue
      const at = x.at > NOW + 2 * H ? x.at : officeAt(NOW, int(1, 3))
      const ranBy = introBy(); const hostId = hostFor(c, ranBy); const user = S.users.find((u) => u.id === hostId) // pick the host once
      const e = event('1-1 Intro', c, user.id, at, 30, Math.min(c.registeredAt + H, NOW - MIN))
      const who = c.members[0]; const providerId = `O2O-SEED-INTRO-${++n}`; const meetLink = `https://meet.example/int-${1000 + n}-rec`
      e.meeting = { kind: 'one_later', providerId, meetLink, clientMemberKey: who.key, memberKeys: [who.key], sendClientInvite: false, duration: 30 }
      db.oneToOnes.push({ providerId, site: 'investor', title: e.title, start: e.start, duration: 30, organiser: user.email, internalAttendeeEmails: [], clientEmail: who.emails?.[0]?.email || null, sendClientInvite: false, meetLink, status: 'scheduled', createdAt: e.createdAt, actualStart: null, actualEnd: null, participants: [], recordings: [], calendarInvites: [user.email], coHosts: [user.email] })
      stats.introBooked++
    }
  }
  return { opening, register, day, afterMeets, fillUpcoming, finish, stats }
}
