// Reminders chosen on events (N-04, 31 Dec 2026): the "Notifications" rows of an event, sent once each to the person who
// made the event and to its attendees. Shared CODE, both websites; no data here.
// - A 1-1 meeting already has its own reminder 15 minutes before (services/meetings.js meetingReminders), so a chosen
//   reminder of 15 minutes or less is not sent a second time for it.
// - A bulk meet has its own messages (its schedule), so the event of a bulk meet sends nothing here.
// - What was sent is kept on the event (e.reminded), for its present start: a moved event reminds again.
import { meetDate, meetTime } from './rules.js'

const MIN = 60000
const UNIT = { minutes: 1, hours: 60, days: 1440, weeks: 10080 }
const ONE_TO_ONE_OWN = 15

/** How long before the event, in minutes, each chosen reminder once. An event without rows (older data) keeps "reminders".
 *  A row of type "Email" is shown on the website as well: employees get no email yet (the email service is not connected). */
export function reminderMinutes(e) {
  const list = Array.isArray(e?.notifications) ? e.notifications.map((n) => (Number(n.before) || 0) * (UNIT[n.interval] || 1)) : (e?.reminders || []).map(Number)
  return [...new Set(list.filter((m) => m > 0))]
}
const sentOf = (e) => (e.reminded?.start === e.start ? e.reminded.before || [] : [])

/** The chosen reminders whose time has come and that were not sent yet; [] when there is nothing to send. */
export function dueReminders(e, now) {
  if (!e || e.cancelled || e.type === 'Bulk Meet' || e.meeting?.kind === 'one_now') return []
  // an all-day event reminds until its day is over; any other event until it starts
  const until = e.allDay ? new Date(e.start).setHours(24, 0, 0, 0) : e.start
  if (!e.start || now >= until) return []
  const sent = sentOf(e)
  return reminderMinutes(e).filter((m) => {
    if (sent.includes(m)) return false
    if (e.meeting?.kind === 'one_later' && m <= ONE_TO_ONE_OWN) return false
    const at = e.start - m * MIN
    return at <= now && at >= (e.createdAt || 0) // made later than its own reminder time: nothing to remind of
  })
}

/** "Discuss registration (Riya Shah) starts at 3:30 PM." The clock time, not "in 10 minutes": it is right whenever it is read. */
export function reminderText(e, now) {
  const title = String(e.title || e.type || 'Event').trim(); const name = (e.clientNames || [])[0]
  const what = name && !title.includes(name) ? `${title} (${name})` : title
  const today = new Date(e.start).toDateString() === new Date(now).toDateString()
  if (e.allDay) return today ? `${what} is today.` : `${what} is on ${meetDate(e.start)}.`
  return today ? `${what} starts at ${meetTime(e.start)}.` : `${what} is on ${meetDate(e.start)} at ${meetTime(e.start)}.`
}

/**
 * One pass over the events (jobs.js runs it every half minute). Several reminders due together (nobody had the website
 * open) are sent as one. `send(userIds, text, event)` writes the notification.
 */
export function runEventReminders({ events, users, now, send }) {
  const active = new Set(users.filter((u) => u.active !== false).map((u) => u.id))
  let n = 0
  for (const e of events) {
    const due = dueReminders(e, now); if (!due.length) continue
    e.reminded = { start: e.start, before: [...sentOf(e), ...due] }
    const to = [...new Set([e.createdBy, ...(e.attendees || [])])].filter((id) => active.has(id))
    if (to.length) { send(to, reminderText(e, now), e); n++ }
  }
  return n
}
