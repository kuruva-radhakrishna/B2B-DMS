// Attendance and recording rules shared by both websites (docs/MEETINGS_V3_REPORT.md; code only, no data).

const MIN = 60000

/**
 * One person's attendance from their sessions (§6.1). Minutes are all sessions added up (overlaps counted once) and
 * capped at the actual meeting length; the share is of the actual length (actual start to actual end).
 * Levels: DECISION-MEET-V1-04 (default, confirm). Late / left early: DECISION-MEET-V1-05 (default, confirm).
 */
export function attendanceFromSessions(sessions, actualStart, actualEnd, s) {
  const length = Math.max(1, actualEnd - actualStart)
  const spans = (sessions || []).map((x) => [Math.max(actualStart, x.join), Math.min(actualEnd, x.leave)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0])
  let ms = 0; let cur = null
  for (const [a, b] of spans) { if (!cur || a > cur[1]) { if (cur) ms += cur[1] - cur[0]; cur = [a, b] } else cur[1] = Math.max(cur[1], b) }
  if (cur) ms += cur[1] - cur[0]
  const minutes = Math.min(Math.round(ms / MIN), Math.round(length / MIN))
  const attended = minutes >= 1 // "Yes = joined for at least 1 minute"
  const share = Math.min(1, ms / length)
  const joinedAt = attended ? Math.min(...sessions.map((x) => x.join)) : null
  const leftAt = attended ? Math.max(...sessions.map((x) => x.leave)) : null
  return {
    source: 'tracked', attended, minutes: attended ? minutes : 0, share: attended ? Math.round(share * 1000) / 1000 : 0,
    level: attended ? levelOf(share, s) : null,
    joinedAt, leftAt,
    // each stay in the meet, clipped to its start and end: the attendance bar after the meet (30 Dec 2026)
    sessions: spans.map(([join, leave]) => ({ join, leave })),
    late: attended && joinedAt - actualStart > s.lateMinutes * MIN,
    leftEarly: attended && actualEnd - leftAt > s.lateMinutes * MIN,
    rejoins: Math.max(0, (sessions || []).length - 1),
    length: Math.round(length / MIN),
  }
}
export const levelOf = (share, s) => (share * 100 >= s.fullPct ? 'Full' : share * 100 >= s.partialPct ? 'Partial' : 'Brief')

/** "Sunita K" for "Sunita Kumar": how people often type their name when joining (§6.3 suggestions). */
const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
/**
 * Possible matches for a common-link person among the people who joined without registering (§6.3): the same first name,
 * and the last name or its initial when they typed one. Best first. Never applied on its own - the IS accepts it.
 */
export function suggestionsFor(person, unregistered, actualStart, actualEnd, s) {
  const [first, ...rest] = norm(person).split(' '); const last = rest.join(' ')
  if (!first) return []
  return (unregistered || []).map((u) => {
    const [uf, ...ur] = norm(u.displayName).split(' '); const ul = ur.join(' ')
    if (uf !== first) return null
    const score = !ul ? 1 : last && (last === ul || last.startsWith(ul) || ul.startsWith(last[0])) ? 2 : 0
    if (!score) return null
    return { displayName: u.displayName, score, ...attendanceFromSessions(u.sessions, actualStart, actualEnd, s) }
  }).filter(Boolean).sort((a, b) => b.score - a.score || b.minutes - a.minutes)
}

/**
 * Is this outside person likely the client (product owner, 31 Dec 2026)? Google Meet often gives no email for someone outside
 * the company, only the name they show (or a masked number when they dial in). 'remembered': a name / email the RM confirmed
 * for this BA before · 'phone': the visible end of the number matches one of the BA's · 'name': the first name matches.
 * Only a hint: never applied on its own, except 'remembered'.
 */
const digitsOf = (v) => String(v || '').replace(/\D/g, '')
export function guestHint(p, { clientName = '', clientPhones = [], aliases = [] } = {}) {
  const name = norm(p.displayName); const email = String(p.email || '').toLowerCase()
  if (aliases.some((a) => (a.email && email && a.email.toLowerCase() === email) || (a.name && name && norm(a.name) === name))) return 'remembered'
  const tail = digitsOf(p.phone || (/\d{3,}/.test(p.displayName || '') ? p.displayName : '')).slice(-3)
  if (tail.length === 3 && clientPhones.some((m) => digitsOf(m).endsWith(tail))) return 'phone'
  const first = norm(clientName).split(' ')[0]
  if (first && name.split(' ')[0] === first) return 'name'
  return null
}
export const GUEST_HINT_TEXT = { name: 'name matches the client', phone: "number matches the client's", remembered: 'confirmed before' }
/** The outside people of a 1-1 (older attendance kept only the one shown as the client). */
export const guestsOf = (att) => att?.guests || (att?.client?.match === 'name' && att.client.displayName ? [{ key: 'g0', displayName: att.client.displayName, minutes: att.client.minutes, rejoins: att.client.rejoins, hint: null }] : [])

/**
 * A 1-1 meeting's attendance (§6.4): internal users are matched by their Google account (email); the client by email when
 * signed in. Everyone else is a guest (31 Dec 2026: all of them, with their minutes): a name / email confirmed for this BA
 * before counts as the client; otherwise the likeliest guest is shown and the RM confirms with one click.
 * `companyEmails`: every company account, so a colleague who was not invited is never taken for a guest.
 */
// product owner, 31 Dec 2026: any of the BA's emails, or a dial-in number matching the BA's mobile, IS the client (no question);
// only a name match is confirmed by the RM. `clientEmails`: all the BA's emails (clientEmail kept for older callers).
export function oneToOneAttendance(res, { internalEmails, clientEmail, clientEmails = [], s, companyEmails = [], clientName = '', clientPhones = [], aliases = [] }) {
  const start = res.actualStart; const end = res.actualEnd
  const minutesOf = (p) => attendanceFromSessions(p.sessions, start, end, s).minutes
  const rejoinsOf = (p) => attendanceFromSessions(p.sessions, start, end, s).rejoins // "Attended 41 min · rejoined once" (V4 §4.4)
  // each time someone was in the call (31 Dec 2026): minutes are these added up, never last leave minus first join
  const sessionsOf = (p) => attendanceFromSessions(p.sessions, start, end, s).sessions
  const byEmail = new Map(res.participants.filter((p) => p.email).map((p) => [p.email.toLowerCase(), p]))
  const internal = Object.fromEntries(Object.entries(internalEmails).map(([uid, email]) => [uid, byEmail.has(String(email).toLowerCase()) ? minutesOf(byEmail.get(String(email).toLowerCase())) : 0]))
  const internalSessions = Object.fromEntries(Object.entries(internalEmails).filter(([, email]) => byEmail.has(String(email).toLowerCase())).map(([uid, email]) => [uid, sessionsOf(byEmail.get(String(email).toLowerCase()))]))
  const known = new Set([...Object.values(internalEmails), ...companyEmails].map((e) => String(e).toLowerCase()))
  const cEmails = new Set([clientEmail, ...clientEmails].filter(Boolean).map((e) => String(e).toLowerCase()))
  const byClientEmail = res.participants.find((p) => p.email && cEmails.has(p.email.toLowerCase()))
  const guests = res.participants.filter((p) => !(p.email && (known.has(p.email.toLowerCase()) || cEmails.has(p.email.toLowerCase()))))
    .map((p, i) => ({ key: `g${i}`, displayName: p.displayName || p.email || p.phone || 'Guest', email: p.email || null, phone: p.phone || null, minutes: minutesOf(p), rejoins: rejoinsOf(p), sessions: sessionsOf(p),
      anonymous: !p.email && !p.phone, // joined without signing in to Google: a name only
      hint: guestHint(p, { clientName, clientPhones, aliases }) }))
  let client = { joined: false, minutes: 0, match: null }
  const sure = guests.find((g) => g.hint === 'remembered') || guests.find((g) => g.hint === 'phone')
  const likely = guests.find((g) => g.hint === 'name') || guests[0]
  if (byClientEmail) client = { joined: true, minutes: minutesOf(byClientEmail), rejoins: rejoinsOf(byClientEmail), sessions: sessionsOf(byClientEmail), match: 'email' }
  else if (sure) client = { joined: true, minutes: sure.minutes, rejoins: sure.rejoins, sessions: sure.sessions, match: sure.hint, displayName: sure.displayName, guestKey: sure.key }
  else if (likely) client = { joined: null, minutes: likely.minutes, rejoins: likely.rejoins, sessions: likely.sessions, match: 'name', displayName: likely.displayName, guestKey: likely.key } // a name only: the RM confirms
  return { actualStart: start, actualEnd: end, length: Math.round((end - start) / MIN), internal, internalSessions, client, guests }
}

/** DECISION-MEET-V1-11 (default, confirm): closing a 1-1 / in-person meeting. Since 28 Dec 2026 closing needs its recording (recording.js). */
export const OUTCOMES = ['Held', "Client didn't join", 'Rescheduled', 'Cancelled']
/** The outcome a 1-1 is pre-filled with from its attendance (§7). */
/** Did the client come? Google Meet's answer when it has one (the client's email was there, or the RM confirmed a guest);
 *  otherwise what the RM marked. A meeting that is over counts as Done until someone says the client didn't join
 *  (product owner, 31 Dec 2026). null = nobody said. */
export const clientJoinedOf = (e) => { const g = e?.meeting?.attendance?.client?.joined; return g === true || g === false ? g : typeof e?.meeting?.clientJoined === 'boolean' ? e.meeting.clientJoined : null }
/** Held · Client didn't join · null (nobody said). */
export const outcomeOf = (e) => { const j = clientJoinedOf(e); return j === true ? 'Held' : j === false ? "Client didn't join" : null }
export const suggestedOutcome = (att) => (!att?.client ? null : att.client.joined === true ? 'Held' : att.client.joined === false ? "Client didn't join" : null)

/** §8.2: the files a recording may be, and how to tell audio from video. DECISION-MEET-V1-08 limits come from settings. */
export const RECORDING_ACCEPT = '.m4a,.mp3,.aac,.wav,.ogg,.amr,.3gp,.webm,.mp4,.mov,audio/*,video/*'
