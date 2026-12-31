// Meeting Activity on a record (pure rules shared by both websites; code only, no data): one row for every meeting the
// person was invited to, registered for or held 1-1. Attendance is read the same way as the Meetings dashboard and views:
// bulk meets by funnel.js attendanceOf (Full / Partial / Brief come from settings.meetings), 1-1s from the meeting
// service's answer, in-person meetings count as held once their time has passed unless cancelled.
import { attendanceOf } from '../meet/funnel.js'
import { meetingKind, ONBOARDING_TYPES } from '../meet/rules.js'
import { clientJoinedOf } from '../meet/attendance.js'
import { liveStateOf } from '../meet/live.js'

const MIN = 60000
const EVENT_KINDS = { one_now: '1-1 video meeting', one_later: '1-1 video meeting', in_person: 'In-person meeting', legacy: 'Video conference' }

/** status key -> what is shown. 'held' and 'unknown' only appear where the system has no attendance to read. */
export const STATUS = {
  upcoming: { text: 'Upcoming', tone: 'blue' },
  live: { text: 'In meeting now', tone: 'live' },
  progress: { text: 'Meet in progress', tone: 'amber' },
  attended: { text: 'Attended', tone: 'green' },
  missed: { text: 'Missed / No-show', tone: 'red' },
  cancelled: { text: 'Cancelled', tone: 'gray' },
  unknown: { text: 'Not known yet', tone: 'amber' },
  held: { text: 'Done · not tracked', tone: 'gray' },
  done: { text: 'Done', tone: 'gray' }, // 31 Dec 2026: over, and nobody said the client didn't join
}
/** The statuses of a meeting that has taken place for this person: the attendance rate is worked out over these. */
const COUNTED = new Set(['attended', 'missed', 'unknown', 'live'])

function bulkRow(inv, meet, { liveData, now }) {
  const att = attendanceOf(inv)
  const a = inv.attendance || {}
  const planned = meet?.duration || null
  let status = 'upcoming'; let minutes = null; let total = a.length || planned; let join = a.joinedAt || null; let leave = a.leftAt || null
  if (inv.state === 'cancelled' || !meet || meet.status === 'cancelled') status = 'cancelled'
  else if (att.attended === true) { status = 'attended'; minutes = att.minutes ?? null }
  else if (att.attended === false) { status = 'missed'; minutes = 0 }
  else if (meet.status === 'ended') status = 'unknown'
  else if (meet.status === 'live') {
    const sessions = liveData?.[meet.meetId]?.byReg?.[inv.registrationId] || []
    const st = liveStateOf(sessions, now)
    status = st.state === 'not_joined' ? 'progress' : st.open || st.state === 'in' ? 'live' : 'progress'
    if (st.state !== 'not_joined') { minutes = st.minutesIn; join = Math.min(...sessions.map((x) => x.join)) }
  }
  return { status, minutes, total, join, leave, level: status === 'attended' ? att.level || null : null }
}

function eventRow(e, now) {
  const kind = meetingKind(e)
  const planned = e.end && e.start ? Math.round((e.end - e.start) / MIN) : null
  const att = e.meeting?.attendance
  const r = { status: 'upcoming', minutes: null, total: att?.length || planned, join: null, leave: null, level: null, verify: '' }
  const joined = clientJoinedOf(e); const c = att?.client
  if (e.cancelled) r.status = 'cancelled'
  else if (joined === true) { r.status = 'attended'; r.minutes = c?.joined === true ? c.minutes ?? null : null }
  else if (joined === false) { r.status = 'missed'; r.minutes = 0 }
  else if (e.end <= now || att) r.status = kind === 'legacy' && !att ? 'held' : 'done' // over: Done unless the client didn't join (31 Dec 2026)
  else if (e.start <= now) r.status = 'progress'
  // how the client was recognised in Google Meet (31 Dec 2026)
  if (c && !e.cancelled) r.verify = c.joined === false ? '' : c.match === 'email' ? 'Verified match (email)' : c.match === 'phone' ? 'Verified match (phone)' : c.match === 'remembered' ? 'Known from an earlier meeting' : c.joined === true ? 'Confirmed by the RM' : 'Unverified guest'
  const ss = c?.sessions || []
  if (ss.length && c?.joined !== false) { r.join = ss[0].join; r.leave = ss[ss.length - 1].leave; r.sessions = ss.length }
  return r
}

/**
 * @param {{ client, events, invites, meets, userName: (id) => string, isAdmin: boolean, readonly: boolean,
 *           since?: number, liveData?: object, now?: number }} o   since: fresh view (POOL-016), 0 for Admin
 */
export function meetingRows({ client, events, invites, meets, userName, isAdmin = false, readonly = false, since = 0, liveData = {}, recordingOf = () => null, now = Date.now() }) {
  const mine = events.filter((e) => e.clientId === client.id)
  const byEvent = new Map(mine.map((e) => [e.id, e]))
  const byMeet = new Map(meets.map((m) => [m.meetId, m]))
  const many = (client.members || []).length > 1
  // a card on the record's Events tab (a read-only record can only be taken to the card, not into it)
  const eventTo = (e) => ({ path: `/record/${client.id}`, query: { tab: 'events', ...(readonly ? { focus: e.id } : { event: e.id }) } })

  const rows = []
  for (const inv of invites) {
    if (inv.clientId !== client.id || inv.state === 'failed' || (inv.invitedAt || 0) < since) continue
    const meet = byMeet.get(inv.meetId)
    const e = byEvent.get(inv.eventId) || mine.find((x) => x.bulkMeetId === inv.meetId && !x.cancelled)
    // the Events tab does not show a cancelled meet; Admin still has the meet's own page (Events → Bulk Meet, product owner, 28 Dec 2026)
    const to = e && meet?.status !== 'cancelled' && (e.createdAt || 0) >= since ? eventTo(e)
      : !meet ? null : isAdmin || meet.status !== 'cancelled' ? { path: `/events/bulk/${meet.meetId}` } : null
    rows.push({
      key: inv.id, group: 'many', meetType: meet?.type || 'Meet', mode: 'Zoom', name: meet?.topic || e?.title || 'Meet no longer available', type: `${meet?.type ? `${meet.type} meet` : 'Meet'} · 1-Many`,
      person: many ? inv.personName : '', at: meet?.actualStart || meet?.start || inv.invitedAt, invitedBy: userName(inv.invitedBy), to,
      note: inv.state === 'cancelled' ? inv.cancelReason || '' : meet?.status === 'cancelled' ? meet.cancelReason || '' : '',
      ...bulkRow(inv, meet, { liveData, now }),
      recording: inv.state === 'cancelled' || !meet ? null : recordingOf({ meetId: inv.meetId }), // 28 Dec 2026: every meeting must have one
    })
  }
  for (const e of mine) {
    const kind = meetingKind(e)
    if (!EVENT_KINDS[kind] || e.bulkMeetId || (e.createdAt || 0) < since) continue
    rows.push({
      key: e.id, group: 'one', meetType: ONBOARDING_TYPES.includes(e.type) ? e.type : kind === 'in_person' ? 'Meeting' : 'Video meeting', mode: kind === 'in_person' ? 'In person' : kind === 'legacy' ? 'Video' : 'Google Meet', name: e.title || EVENT_KINDS[kind], type: ONBOARDING_TYPES.includes(e.type) ? e.type : EVENT_KINDS[kind], person: many ? (e.clientNames || []).join(', ') : '',
      at: e.start, invitedBy: userName(e.createdBy), to: eventTo(e), note: e.cancelled ? e.closedReason || e.cancelReason || '' : '',
      ...eventRow(e, now),
      recording: recordingOf({ event: e }),
    })
  }
  for (const r of rows) r.pct = r.total && r.minutes != null ? Math.min(100, Math.round((r.minutes / r.total) * 100)) : null
  return rows.sort((a, b) => b.at - a.at)
}

/** Whether a record has any meeting to show (29 Dec 2026: the Meeting Activity tab appears only for BAs who registered for
 *  a 1-many meet or had a 1-1 meeting). Same filters as meetingRows. */
export function hasMeetingActivity({ client, events, invites, since = 0 }) {
  if (invites.some((i) => i.clientId === client.id && i.state !== 'failed' && (i.invitedAt || 0) >= since)) return true
  return events.some((e) => e.clientId === client.id && EVENT_KINDS[meetingKind(e)] && !e.bulkMeetId && (e.createdAt || 0) >= since)
}

export function meetingFigures(rows) {
  const invited = rows.filter((r) => r.status !== 'cancelled')
  const counted = invited.filter((r) => COUNTED.has(r.status))
  const attended = invited.filter((r) => r.status === 'attended' || r.status === 'live')
  const minutes = attended.reduce((t, r) => t + (r.minutes || 0), 0)
  return {
    invited: invited.length,
    attended: attended.length,
    past: counted.length,
    rate: counted.length ? Math.round((attended.length / counted.length) * 100) : null,
    time: minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`,
  }
}
